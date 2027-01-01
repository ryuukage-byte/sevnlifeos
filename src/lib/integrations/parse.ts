/** Pembaca berkas: murni, tidak menyentuh basis data. Teks masuk, Plan keluar. */
import { fromTimeInput, iso, monthOf } from '../dates'
import type { Currency, DomainId } from '../types'
import { incoming, type Incoming, type Plan } from './engine'

type Raw = Record<string, unknown>
const str = (x: unknown) => (typeof x === 'string' ? x.trim() : typeof x === 'number' ? String(x) : '')
const num = (x: unknown) => { const n = typeof x === 'number' ? x : typeof x === 'string' && x.trim() ? Number(x) : NaN; return Number.isFinite(n) ? n : null }
const rows = (x: unknown): Raw[] => (Array.isArray(x) ? x.filter((r): r is Raw => !!r && typeof r === 'object') : [])
const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s))
const isCur = (x: unknown): x is Currency => x === 'JPY' || x === 'IDR' || x === 'USD'
const stamp = (x: unknown, fallback: string) => { const s = str(x); return s && !Number.isNaN(Date.parse(s)) ? new Date(s).toISOString() : fallback }

export function parseJson(text: string): Raw | unknown[] {
  try { const d: unknown = JSON.parse(text); if (d && typeof d === 'object') return d as Raw } catch { /* di bawah */ }
  throw new Error('Berkas ini tidak bisa dibaca. Pastikan isinya JSON dan unduhannya selesai.')
}
function expectApp(d: Raw | unknown[], app: string) {
  const got = Array.isArray(d) ? '' : str(d._app)
  if (got === app) return
  const hint = { SevnTracker: 'Ini cadangan SevnTracker. Masukkan di bagian SevnTracker.', SevnLifeOS: 'Ini cadangan SevnLife OS lama. Masukkan di bagian data lama.', sevnlifeos: 'Ini cadangan Life OS yang sekarang. Pulihkan dari Pengaturan.' }[got]
  throw new Error(hint ?? `Ini bukan cadangan ${app === 'SevnLifeOS' ? 'SevnLife OS lama' : app}.`)
}

// ---------- SevnTracker ----------
const OUT: Record<string, string> = { Konsumsi: 'Makan', Transport: 'Transport', Belanja: 'Belanja', Tagihan: 'Tagihan', Kesehatan: 'Kesehatan', Hiburan: 'Hiburan', Lainnya: 'Lainnya' }
const IN: Record<string, string> = { Gaji: 'Gaji', Jualan: 'Usaha', Lainnya: 'Lainnya' }
const round = (n: number, c: Currency) => (c === 'USD' ? Math.round(n * 100) / 100 : Math.round(n))
/**
 * Di SevnTracker `amount` selalu rupiah; angka aslinya ada di origAmount + origCurrency.
 * Catatan lama tidak punya angka asli. Dihitung balik dengan kurs di berkas seperti yang dilakukan SevnTracker sendiri,
 * tetapi ditandai perkiraan karena kurs saat itu bisa berbeda.
 * `accountFor` = rekening Life OS untuk transaksi tanpa kantong, per mata uang.
 */
export function parseSevnTracker(d: Raw | unknown[], accountFor: Partial<Record<Currency, string>> = {}): Plan {
  expectApp(d, 'SevnTracker')
  const f = d as Raw, at = stamp(f._exportedAt, new Date(0).toISOString()), shown = isCur(f.currency) ? f.currency : 'IDR', rates = (f.rates ?? {}) as Raw
  const rate = (c: Currency) => (c === 'IDR' ? 1 : num(rates[c]) || null)
  const convert = (idr: number, c: Currency) => { const r = rate(c); return r ? round(idr / r, c) : null }
  const events: Incoming[] = [], notes: string[] = []
  let invalid = 0, guessed = 0, exchanged = 0
  const wallets = new Map<string, Currency>()
  for (const w of rows(f.wallets)) {
    const id = str(w.id), name = str(w.name)
    if (!id || !name || !isCur(w.currency)) { invalid++; continue }
    wallets.set(id, w.currency); events.push(incoming('account', id, at, { v: 1, name, currency: w.currency, opening_balance: num(w.initialBalance) ?? 0 }))
  }
  for (const t of rows(f.transactions)) {
    const id = str(t.id), date = str(t.date).slice(0, 10), idr = num(t.amount), kind = t.type === 'income' || t.type === 'transfer' ? t.type : 'expense'
    const exact = isCur(t.origCurrency) && num(t.origAmount) !== null, currency: Currency = isCur(t.origCurrency) ? t.origCurrency : shown
    const estimate = !exact && currency !== 'IDR', amount = exact ? num(t.origAmount)! : idr === null ? null : convert(idr, currency)
    if (!id || !isDay(date) || !amount || amount <= 0) { invalid++; continue }
    const cat = str(t.category), map = kind === 'income' ? IN : OUT, category = kind === 'transfer' ? 'Pindah' : map[cat] ?? 'Lainnya'
    const note = [str(t.note), str(t.tags) && `Tag: ${str(t.tags)}`, kind !== 'transfer' && !map[cat] && cat && `Kategori di SevnTracker: ${cat}`].filter(Boolean).join('. ')
    const from = wallets.has(str(t.walletId)) ? str(t.walletId) : null, to = kind === 'transfer' && wallets.has(str(t.toWalletId)) ? str(t.toWalletId) : null
    const toCur = to ? wallets.get(to)! : currency, got = toCur !== currency ? convert(idr ?? amount * (rate(currency) ?? 0), toCur) : null
    if (estimate) guessed++
    if (got) exchanged++
    events.push(incoming('transaction', id, stamp(t.createdAt, `${date}T00:00:00.000Z`),
      { v: 1, date, kind, amount, currency, category, merchant: str(t.name), note, account: from, to_account: to, received: got ? { amount: got, currency: toCur, estimate: true } : null, estimate, account_id: from ? null : accountFor[currency] ?? null },
      [kind, date, str(t.name), t.amount, t.origAmount ?? null, t.origCurrency ?? null, cat, str(t.note), str(t.tags), str(t.walletId), str(t.toWalletId)]))
  }
  const monthly = num(((f.budgets ?? {}) as Raw).monthly), cap = monthly ? convert(monthly, shown) : null
  if (cap) events.push(incoming('budget', `monthly:${monthOf(iso(new Date(at)))}`, at, { v: 1, month: monthOf(iso(new Date(at))), category: 'Semua', amount: cap, currency: shown }))
  if (guessed) notes.push(`${guessed} transaksi lama tidak menyimpan nominal aslinya, hanya rupiah. Nominal ${shown}-nya dihitung dari kurs di berkas, ditandai perkiraan, dan menunggu kamu periksa.`)
  if (exchanged) notes.push(`${exchanged} pindah antar mata uang: jumlah yang diterima dihitung dari kurs dan menunggu kamu periksa.`)
  if (!wallets.size && events.length) notes.push('Berkas ini tidak memuat kantong, jadi saldonya tidak ikut terbaca.')
  if (num(((f.budgets ?? {}) as Raw).daily)) notes.push('Anggaran harian tidak dipindahkan karena Life OS menganggarkan per bulan.')
  return { app: 'sevntracker', events, notes, invalid }
}

// ---------- SevnLife OS lama ----------
export const OLD_KEYS = { activities: 'sevn_activities', tasks: 'sevn_tasks', projects: 'sevn_projects', habits: 'sevn_habits', timelog: 'sevn_timelog', journal: 'sevn_journal' } as const
/** Kumpulkan data lama dari localStorage di alamat yang sama. null bila tidak ada. */
export function readOldStorage(s: Pick<Storage, 'getItem'>): Raw | null {
  const out: Raw = { _app: 'SevnLifeOS' }; let n = 0
  for (const [k, key] of Object.entries(OLD_KEYS)) { try { const v: unknown = JSON.parse(s.getItem(key) ?? '[]'); out[k] = v; n += rows(v).length } catch { out[k] = [] } }
  return n ? out : null
}
const TAG: Record<string, DomainId> = { Productivity: 'career', Kesehatan: 'health', 'Belanja/Konsumtif': 'finance', 'Refreshing/Gaming': 'social', 'Housework&Errands': 'social', Ibadah: 'deen', 'Belajar/Kerja': 'knowledge', Olahraga: 'health', 'Makan/Camilan': 'health', Istirahat: 'health', Lainnya: 'social' }
const time = (x: unknown) => (/^\d{1,2}:\d{2}$/.test(str(x)) ? fromTimeInput(str(x)) : null)
export function parseOldLife(d: Raw | unknown[]): Plan {
  expectApp(d, 'SevnLifeOS')
  const f = d as Raw, events: Incoming[] = [], notes: string[] = [], dom = (t: unknown, own?: DomainId): DomainId => TAG[str(t)] ?? own ?? 'career'
  let invalid = 0, unsure = 0, weekly = 0
  const day = (x: unknown) => { const s = str(x).slice(0, 10); return isDay(s) ? s : null }, at = (x: unknown, date?: string | null) => stamp(x, `${date ?? '1970-01-01'}T00:00:00.000Z`)
  const projects = new Map<string, DomainId>(), habits = new Set<string>()
  for (const p of rows(f.projects)) {
    const id = str(p.id), title = str(p.title), start = day(p.startDate) ?? day(p.createdAt)
    if (!id || !title || !start) { invalid++; continue }
    projects.set(id, dom(p.tag)); events.push(incoming('project', id, at(p.createdAt, start), { v: 1, title, domain: dom(p.tag), start_date: start, target_date: day(p.targetCompletionDate) ?? start }))
  }
  for (const t of rows(f.tasks)) {
    const id = str(t.id), title = str(t.title), project = projects.has(str(t.projectId)) ? str(t.projectId) : null
    if (!id || !title) { invalid++; continue }
    const mins = num(t.estimatedMinutes)
    events.push(incoming('task', id, at(t.createdAt, day(t.date)), { v: 1, title, domain: dom(t.tag, project ? projects.get(project) : undefined), project, duration_min: mins && mins > 0 ? mins : 30, priority: t.priority === 'high' ? 1 : t.priority === 'low' ? 3 : 2, earliest_date: day(t.scheduleStart), due_date: day(t.scheduleEnd) ?? day(t.date), done: t.isDone === true }))
  }
  for (const h of rows(f.habits)) {
    const id = str(h.id), title = str(h.title)
    if (!id || !title) { invalid++; continue }
    if (h.frequency === 'weekly') weekly++
    habits.add(id)
    const wd = h.frequency === 'days' && Array.isArray(h.daysOfWeek) ? h.daysOfWeek.filter((n): n is number => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= 6) : []
    events.push(incoming('habit', id, at(h.createdAt), { v: 1, title, domain: dom(h.tag, projects.get(str(h.projectId))), weekdays: wd }))
    for (const [date, done] of Object.entries((h.completions ?? {}) as Raw)) if (done && isDay(date)) events.push(incoming('habit_log', `${id}:${date}`, at(null, date), { v: 1, habit: id, date }))
  }
  for (const a of rows(f.activities)) {
    const id = str(a.id), title = str(a.title), date = day(a.date), s = time(a.timeStart), e = time(a.timeEnd)
    if (!id || !title || !date || s === null || e === null || s === e) { invalid++; continue }
    const subs = rows(a.subTasks), done = subs.length > 0 && subs.every((x) => x.isDone === true), cat = str(a.category)
    if (!done) unsure++
    events.push(incoming('activity', id, at(null, date), { v: 1, date, start_min: s, end_min: e < s ? e + 1440 : e, title, domain: dom(cat, 'social'), done, health: cat === 'Olahraga' ? { kind: 'workout', kcal: num(a.caloriesBurned) || null } : cat === 'Makan/Camilan' ? { kind: 'meal', kcal: num(a.caloriesConsumed) || null } : null }))
  }
  const diary = new Map<string, { texts: string[]; at: string }>()
  for (const j of rows(f.journal)) {
    const date = day(j.date), text = str(j.text); if (!date || !text) { invalid++; continue }
    const o = diary.get(date) ?? { texts: [], at: at(j.createdAt, date) }; o.texts.push(text); diary.set(date, o)
  }
  for (const [date, o] of diary) events.push(incoming('journal', date, o.at, { v: 1, date, text: o.texts.join('\n\n'), saved_at: o.at }))
  if (unsure) notes.push(`${unsure} kegiatan lama tidak punya tanda sudah dijalani. Masuk sebagai rencana yang belum dijawab, tidak dihitung sebagai dijalani.`)
  if (events.some((e) => (e.payload as { health?: unknown }).health)) notes.push('Kalori di aplikasi lama adalah perkiraan. Masuk sebagai catatan kesehatan yang menunggu pengesahan.')
  if (weekly) notes.push(`${weekly} kebiasaan dengan target beberapa kali seminggu menjadi kebiasaan harian. Atur harinya di Rencana.`)
  const logs = rows(f.timelog).length
  if (logs) notes.push(`${logs} baris catatan waktu tidak dipindahkan karena tidak menyimpan jam mulainya. Berkas aslinya jangan dihapus.`)
  if (events.length) notes.push('Ranah ditebak dari label lama. Kamu bisa mengubahnya di Rencana.')
  return { app: 'sevnlifeos', events, notes, invalid }
}

// ---------- SevnQuest ----------
/** CSV baku: tanda kutip ganda, koma dan baris baru di dalam kutipan. */
export function parseCsv(text: string): Raw[] {
  const out: string[][] = []; let row: string[] = [], cell = '', quoted = false
  const s = text.replace(/^\uFEFF/, '')
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (quoted) { if (c === '"' && s[i + 1] === '"') { cell += '"'; i++ } else if (c === '"') quoted = false; else cell += c }
    else if (c === '"') quoted = true
    else if (c === ',') { row.push(cell); cell = '' }
    else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i++; row.push(cell); cell = ''; if (row.some(Boolean)) out.push(row); row = [] }
    else cell += c
  }
  row.push(cell); if (row.some(Boolean)) out.push(row)
  const [head, ...body] = out
  return head ? body.map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), r[i] ?? '']))) : []
}
export interface QuestFile { kind: 'activity' | 'save'; rows: Raw[]; save: Raw | null; /** pemain di dalam berkas: [user_id, jumlah baris] */ players: [string, number][] }
export function readSevnQuest(text: string): QuestFile {
  const t = text.trim()
  let list: Raw[] | null = null
  if (/^[[{]/.test(t)) {
    const d = parseJson(t)
    if (Array.isArray(d)) list = rows(d)
    else {
      if (d._app) expectApp(d, 'SevnQuest')
      const inner = [d, d.stats, d.playerStats, d.payload, (d.payload as Raw | undefined)?.stats].find((x): x is Raw => !!x && typeof x === 'object' && ('totalStudySeconds' in x || 'studyStats' in x || 'itemMastery' in x))
      if (inner) return { kind: 'save', rows: [], save: inner, players: [] }
      list = rows(d.user_activity ?? d.data)
    }
  } else list = parseCsv(t)
  if (!list.length || !('created_at' in list[0]) || !('activity_type' in list[0])) throw new Error('Isi berkas ini bukan user_activity atau simpanan SevnQuest.')
  const who = new Map<string, number>()
  for (const r of list) who.set(str(r.user_id), (who.get(str(r.user_id)) ?? 0) + 1)
  return { kind: 'activity', rows: list, save: null, players: [...who].sort((a, b) => b[1] - a[1]) }
}
/** '2026-05-01 10:00:00.1+00' (gaya Postgres) → Date. */
const pgDate = (x: unknown) => { const d = new Date(str(x).replace(' ', 'T').replace(/([+-]\d{2})$/, '$1:00')); return Number.isNaN(d.getTime()) ? null : d }
/** `player` wajib bila berkas memuat lebih dari satu pemain: kita tidak pernah mengimpor belajar orang lain. */
export function parseSevnQuest(f: QuestFile, player?: string): Plan {
  const notes: string[] = [], events: Incoming[] = []; let invalid = 0
  const push = (date: string, activities: [string, number][], timer_seconds: number) => { const a = [...activities].sort((x, y) => x[0].localeCompare(y[0])); events.push(incoming('learning_day', date, `${date}T00:00:00.000Z`, { v: 1, date, activities: a, timer_seconds })) }
  if (f.save) {
    const date = str(f.save.lastStudyDate), sec = num(f.save.todayStudySeconds) ?? 0, total = num(f.save.totalStudySeconds)
    if (isDay(date) && sec > 0) push(date, [], Math.round(sec)); else notes.push('Simpanan ini tidak memuat waktu belajar untuk hari terakhirmu.')
    if (total) notes.push(`Total belajar di simpanan: ${Math.round(total / 60)} menit. SevnQuest tidak menyimpan pembagiannya per hari, jadi totalnya hanya ditampilkan, tidak dimasukkan.`)
    return { app: 'sevnquest', events, notes, invalid }
  }
  if (f.players.length > 1 && player === undefined) throw new Error('Berkas ini memuat lebih dari satu pemain. Pilih id kamu dulu.')
  const days = new Map<string, Map<string, number>>(); let untimed = 0
  for (const r of f.rows) {
    if (player !== undefined && str(r.user_id) !== player) continue
    const id = str(r.id), d = pgDate(r.created_at); if (!id || !d) { invalid++; continue }
    const sec = Math.max(0, num(r.duration_seconds) ?? 0), date = iso(d), m = days.get(date) ?? new Map<string, number>()
    if (!sec) untimed++
    m.set(id, sec); days.set(date, m)
  }
  for (const [date, m] of [...days].sort()) push(date, [...m], 0)
  if (untimed) notes.push(`${untimed} aktivitas tidak mencatat durasi. Hari yang durasinya tidak lengkap masuk tanpa menit, sebagai perkiraan yang menunggu kamu isi.`)
  return { app: 'sevnquest', events, notes, invalid }
}
