/**
 * KONTRAK DATA. Nama field = nama kolom di Postgres (snake_case), jadi sinkronisasi
 * cukup upsert generik. Jangan ubah tanpa mengubah migrasi di supabase/migrations.
 *
 * Waktu: `date` = tanggal lokal 'YYYY-MM-DD'. `*_min` = menit sejak 00:00 tanggal itu.
 * Blok yang melewati tengah malam memakai end_min > 1440 (shift malam 17:00–09:00 = 1020–1980).
 */
export type DomainId = 'deen' | 'health' | 'knowledge' | 'career' | 'creation' | 'finance' | 'social'

/** Dari mana isi catatan berasal. */
export type Origin = 'user' | 'imported' | 'ai' | 'estimate'
/** Sudah disahkan pengguna atau belum. Analitik hanya menghitung 'verified' sebagai fakta. */
export type Verification = 'verified' | 'pending' | 'rejected'

export interface Base {
  id: string
  created_at: string
  updated_at: string
  deleted_at: string | null
  /** Data contoh; bisa dihapus sekaligus dari Pengaturan. */
  is_demo: boolean
}
export interface Provenance { origin: Origin; verification: Verification }

// ---------- planning ----------
export type GoalStatus = 'active' | 'paused' | 'done' | 'dropped'
export interface LifeGoal extends Base {
  title: string; description: string; domain: DomainId
  start_date: string; target_date: string
  success_criteria: string; measurement_method: string
  /** Opsional, untuk tujuan terukur. */
  target_value: number | null; current_value: number | null; unit: string
  status: GoalStatus
}
export interface Milestone extends Base {
  goal_id: string; title: string; target_date: string
  done_at: string | null; sort: number
}
export interface Project extends Base {
  goal_id: string | null; milestone_id: string | null
  title: string; domain: DomainId; start_date: string; target_date: string
  status: GoalStatus
}
export type TaskStatus = 'open' | 'done' | 'dropped'
export interface Task extends Base {
  project_id: string | null; milestone_id: string | null; goal_id: string | null
  title: string; domain: DomainId
  /** Perkiraan lama pengerjaan. */
  duration_min: number
  priority: 1 | 2 | 3 // 1 = terpenting
  energy: 'low' | 'medium' | 'high'
  /** Rentang hari pengerjaan, hasil backward planning. */
  earliest_date: string | null; due_date: string | null
  status: TaskStatus; done_at: string | null
}
export interface Routine extends Base {
  title: string; domain: DomainId
  duration_min: number
  /** 0 = Minggu … 6 = Sabtu. Kosong = setiap hari. */
  weekdays: number[]
  /** Waktu yang disukai; null = biarkan penjadwal memilih. */
  preferred_start_min: number | null
  energy: 'low' | 'medium' | 'high'
  only_days_off: boolean
  active: boolean
}
export interface ShiftType extends Base {
  code: string; label: string
  start_min: number; end_min: number
  commute_min: number
  /** Hari libur: start=end=0. */
  is_off: boolean
}
export interface WorkShift extends Base { date: string; shift_type_id: string; note: string }
export interface CalendarEvent extends Base {
  title: string; domain: DomainId; date: string; start_min: number; end_min: number; location: string; note: string
}
export type BlockKind = 'sleep' | 'prayer' | 'shift' | 'commute' | 'event' | 'routine' | 'task' | 'unplanned'
/** planned = jahitan; done = tercelup; missed = polos; moved = dilipat; unplanned = tambalan. */
export type BlockStatus = 'planned' | 'done' | 'missed' | 'moved' | 'unplanned'
export interface ScheduleBlock extends Base {
  date: string; start_min: number; end_min: number
  title: string; domain: DomainId; kind: BlockKind; status: BlockStatus
  source_id: string | null
  /** Diatur manual oleh pengguna: penjadwal tidak boleh memindahkannya. */
  locked: boolean
  moved_to_date: string | null
  note: string
}

// ---------- journal ----------
export interface DailyEntry extends Base {
  date: string; at_min: number
  /** Teks asli. TIDAK PERNAH diubah setelah disimpan. */
  original_text: string
  input_kind: 'text' | 'voice' | 'image' | 'receipt'
  tags: string[]
  status: 'saved' | 'processed' | 'failed'
}
export interface JournalAttachment extends Base {
  entry_id: string; name: string; mime: string; size: number
  /** Lokal: blob di IndexedDB. Awan: path di bucket privat. */
  blob: Blob | null; storage_path: string | null
}
export type InsightKind = 'experience' | 'work' | 'nutrition' | 'activity' | 'learning' | 'finance' | 'social' | 'spiritual' | 'reflection' | 'sleep'
/** Catatan terstruktur yang diekstrak dari cerita; menunggu pengesahan. */
export interface JournalInsight extends Base, Provenance {
  entry_id: string; date: string; kind: InsightKind
  title: string
  /** Kutipan persis dari teks asli yang menjadi dasar. */
  evidence: string
  amount: number | null; currency: string | null; duration_min: number | null; quantity: string | null
  /** id baris yang dibuat setelah disahkan (transaksi / health_log / learning_session). */
  linked_id: string | null
}
export interface WritingFeedback extends Base {
  entry_id: string
  original_text: string; corrected_text: string
  notes: { from: string; to: string; why: string }[]
  engine: 'local' | 'ai'
}
export interface DailyJournal extends Base {
  date: string; narrative: string
  key_events: string[]; reflections: string[]; open_questions: string[]
  engine: 'local' | 'ai'; edited: boolean
  approved_at: string | null
}
export interface SharingPermission extends Base {
  journal_id: string; token: string; snapshot_text: string
  expires_at: string | null; revoked_at: string | null
}

// ---------- learning / tracking / health ----------
export interface LearningSession extends Base, Provenance {
  date: string; subject: string; duration_min: number; items: number | null; source_app: AppId
}
export interface Habit extends Base { title: string; domain: DomainId; weekdays: number[]; active: boolean }
export interface HabitLog extends Base { habit_id: string; date: string }
export interface HealthLog extends Base, Provenance {
  date: string; kind: 'sleep' | 'workout' | 'meal' | 'weight'
  title: string; duration_min: number | null; value: number | null; unit: string
}

// ---------- finance ----------
export type Currency = 'JPY' | 'IDR' | 'USD'
export interface Account extends Base { name: string; currency: Currency; opening_balance: number }
export interface Transaction extends Base, Provenance {
  date: string; kind: 'income' | 'expense' | 'transfer'
  amount: number; currency: Currency
  category: string; merchant: string; note: string
  account_id: string | null; to_account_id: string | null
  receipt_id: string | null; source_app: AppId
  /** Kunci anti-duplikat: lihat lib/dedupe.ts */
  dedupe_key: string
}
export interface TransactionItem extends Base {
  transaction_id: string; name: string; amount: number | null; qty: number
  /** Nama barang dari struk, dari pengguna, atau tebakan. */
  name_source: 'receipt' | 'user' | 'ai'
}
export interface Budget extends Base { month: string; category: string; amount: number; currency: Currency } // month 'YYYY-MM'
export interface SavingsGoal extends Base { title: string; target_amount: number; saved_amount: number; currency: Currency; target_date: string | null; goal_id: string | null }
export interface Receipt extends Base, Provenance {
  date: string; merchant: string; total: number | null; currency: Currency; raw_text: string
  blob: Blob | null; storage_path: string | null
  /** true bila struk hanya memuat total: nama barang tidak boleh disimpulkan. */
  total_only: boolean
}

// ---------- analytics ----------
export interface Review extends Base {
  period: 'week' | 'month' | 'quarter'; start_date: string; end_date: string
  summary: string; wins: string; lessons: string; next_focus: string
}

// ---------- integration ----------
export type AppId = 'lifeos' | 'journal' | 'sevnquest' | 'sevntracker' | 'sevnlifeos'
export interface ConnectedApp extends Base { app: AppId; status: 'connected' | 'disconnected' | 'error'; last_sync_at: string | null; config: Record<string, unknown> }
export interface ExternalIdMapping extends Base { app: AppId; entity: string; external_id: string; internal_id: string }
export interface IntegrationEvent extends Base {
  event_id: string // idempotency key, unik per app
  app: AppId; entity: string; entity_id: string; event_type: string; event_at: string
  status: 'received' | 'applied' | 'skipped' | 'failed'; retry_count: number; error: string; payload: unknown
}
export interface AuditLog extends Base { action: string; entity: string; entity_id: string; detail: string }

// ---------- settings (satu baris, id='me') ----------
export interface UserSettings extends Base {
  display_name: string
  city: string; latitude: number; longitude: number; timezone: string
  prayer_method: 'MuslimWorldLeague' | 'Singapore' | 'UmmAlQura' | 'Egyptian' | 'Karachi' | 'NorthAmerica'
  asr_madhab: 'shafi' | 'hanafi'
  prayer_enabled: boolean; prayer_duration_min: number; friday_prayer: boolean
  sleep_target_min: number; default_bedtime_min: number // 1380 = 23:00
  base_currency: Currency
  theme: 'auto' | 'light' | 'dark'
  ai_enabled: boolean
  onboarded: boolean
}
