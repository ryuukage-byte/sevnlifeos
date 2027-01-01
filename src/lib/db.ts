import Dexie, { type Table } from 'dexie'
import type * as T from './types'

/** Nama tabel lokal → skema.tabel di Postgres. */
export const TABLES = {
  settings: 'core.user_settings',
  goals: 'planning.life_goals', milestones: 'planning.milestones', projects: 'planning.projects',
  tasks: 'planning.tasks', routines: 'planning.routines', shift_types: 'planning.shift_types',
  work_shifts: 'planning.work_shifts', events: 'planning.calendar_events', blocks: 'planning.schedules',
  entries: 'journal.daily_entries', attachments: 'journal.journal_attachments', insights: 'journal.journal_insights',
  feedback: 'journal.writing_feedback', journals: 'journal.daily_journals', shares: 'journal.sharing_permissions',
  learning: 'learning.learning_sessions', habits: 'tracking.habits', habit_logs: 'tracking.habit_logs',
  health: 'health.health_logs',
  accounts: 'finance.accounts', transactions: 'finance.transactions', transaction_items: 'finance.transaction_items',
  budgets: 'finance.budgets', savings: 'finance.savings_goals', receipts: 'finance.receipts',
  reviews: 'analytics.reviews',
  apps: 'integration.connected_apps', id_maps: 'integration.external_id_mappings',
  int_events: 'integration.integration_events', audit: 'integration.audit_logs',
} as const
export type TableName = keyof typeof TABLES

export interface Rows {
  settings: T.UserSettings; goals: T.LifeGoal; milestones: T.Milestone; projects: T.Project; tasks: T.Task
  routines: T.Routine; shift_types: T.ShiftType; work_shifts: T.WorkShift; events: T.CalendarEvent; blocks: T.ScheduleBlock
  entries: T.DailyEntry; attachments: T.JournalAttachment; insights: T.JournalInsight; feedback: T.WritingFeedback
  journals: T.DailyJournal; shares: T.SharingPermission; learning: T.LearningSession; habits: T.Habit; habit_logs: T.HabitLog
  health: T.HealthLog; accounts: T.Account; transactions: T.Transaction; transaction_items: T.TransactionItem
  budgets: T.Budget; savings: T.SavingsGoal; receipts: T.Receipt; reviews: T.Review
  apps: T.ConnectedApp; id_maps: T.ExternalIdMapping; int_events: T.IntegrationEvent; audit: T.AuditLog
}
/** Antrean perubahan lokal yang belum terkirim ke Supabase. */
export interface OutboxItem { key: string; table: TableName; row_id: string; queued_at: string; tries: number; error: string }

class LifeDB extends Dexie {
  outbox!: Table<OutboxItem, string>
  meta!: Table<{ key: string; value: unknown }, string>
  constructor() {
    super('sevlife')
    this.version(1).stores({
      settings: 'id', goals: 'id,domain,status', milestones: 'id,goal_id,target_date', projects: 'id,goal_id,status',
      tasks: 'id,project_id,goal_id,milestone_id,status,due_date', routines: 'id', shift_types: 'id,code',
      work_shifts: 'id,date', events: 'id,date', blocks: 'id,date,source_id,status',
      entries: 'id,date,status', attachments: 'id,entry_id', insights: 'id,entry_id,date,verification', feedback: 'id,entry_id',
      journals: 'id,date', shares: 'id,journal_id', learning: 'id,date', habits: 'id', habit_logs: 'id,habit_id,date',
      health: 'id,date,kind', accounts: 'id', transactions: 'id,date,dedupe_key,receipt_id', transaction_items: 'id,transaction_id',
      budgets: 'id,month', savings: 'id', receipts: 'id,date', reviews: 'id,start_date', apps: 'id,app',
      id_maps: 'id,[app+entity+external_id]', int_events: 'id,event_id,app', audit: 'id,created_at',
      outbox: 'key,queued_at', meta: 'key',
    })
  }
}
export const db = new LifeDB()
export const table = <K extends TableName>(k: K) => db.table(k) as Table<Rows[K], string>

export const uid = () => crypto.randomUUID()
const now = () => new Date().toISOString()
type New<R> = Omit<R, keyof T.Base> & Partial<T.Base>

async function queue(k: TableName, id: string) {
  await db.outbox.put({ key: `${k}:${id}`, table: k, row_id: id, queued_at: now(), tries: 0, error: '' })
}
/** Sisipkan baris baru. Mengembalikan baris lengkap. */
export async function add<K extends TableName>(k: K, row: New<Rows[K]>): Promise<Rows[K]> {
  const t = now()
  const full = { id: uid(), created_at: t, updated_at: t, deleted_at: null, is_demo: false, ...row } as Rows[K]
  await db.transaction('rw', [db.table(k), db.outbox], async () => { await table(k).put(full); await queue(k, full.id) })
  return full
}
export async function patch<K extends TableName>(k: K, id: string, changes: Partial<Rows[K]>) {
  await db.transaction('rw', [db.table(k), db.outbox], async () => {
    // Jam perangkat bisa mundur: updated_at harus selalu maju supaya suntingan tidak kalah oleh versi lama.
    const prev = Date.parse((await db.table(k).get(id))?.updated_at ?? '') || 0
    await db.table(k).update(id, { ...changes, updated_at: new Date(Math.max(Date.now(), prev + 1)).toISOString() }); await queue(k, id)
  })
}
/** Hapus lunak: baris tetap ada supaya penghapusan ikut tersinkron. */
export const remove = (k: TableName, id: string) => patch(k, id, { deleted_at: now() } as never)
export const restore = (k: TableName, id: string) => patch(k, id, { deleted_at: null } as never)

/** Semua baris hidup. Pakai di dalam useLiveQuery. */
export const all = <K extends TableName>(k: K) => table(k).filter((r) => !(r as T.Base).deleted_at).toArray()
/** Baris hidup dengan `date` di rentang inklusif. Hanya tabel yang punya index date. */
export const between = <K extends 'work_shifts' | 'events' | 'blocks' | 'entries' | 'insights' | 'journals' | 'learning' | 'habit_logs' | 'health' | 'transactions' | 'receipts'>(k: K, from: string, to: string) =>
  table(k).where('date').between(from, to, true, true).filter((r) => !(r as T.Base).deleted_at).toArray()
export const audit = (action: string, entity: string, entity_id: string, detail = '') => add('audit', { action, entity, entity_id, detail })

export const DEFAULT_SETTINGS: T.UserSettings = {
  id: 'me', created_at: '1970-01-01T00:00:00.000Z', updated_at: '1970-01-01T00:00:00.000Z', deleted_at: null, is_demo: false,
  display_name: '', city: 'Shizuoka', latitude: 34.9756, longitude: 138.3828, timezone: 'Asia/Tokyo',
  prayer_method: 'MuslimWorldLeague', asr_madhab: 'shafi', prayer_enabled: true, prayer_duration_min: 15, friday_prayer: true,
  sleep_target_min: 420, default_bedtime_min: 1380, base_currency: 'JPY', theme: 'auto', ai_enabled: false, onboarded: false,
}
export const getSettings = async (): Promise<T.UserSettings> => ({ ...DEFAULT_SETTINGS, ...(await table('settings').get('me')) })
export async function saveSettings(changes: Partial<T.UserSettings>) {
  await add('settings', { ...(await getSettings()), ...changes, id: 'me', updated_at: now() })
}
