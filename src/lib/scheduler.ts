/**
 * PENJADWAL. `planDay` murni: masukan jelas, keluaran blok, tanpa basis data dan tanpa jam.
 * `stitchDay` membacakan data, memanggil `planDay`, lalu menulis selisihnya saja.
 *
 * Urutan: yang sudah tetap, shift dan perjalanan, agenda, tidur, salat, baru rutinitas dan tugas.
 * Waktu = menit sejak 00.00 tanggal yang disusun; nilai di atas 1440 berarti keesokan harinya.
 */
import type { BlockKind, CalendarEvent, DomainId, Routine, ScheduleBlock, ShiftType, Task, UserSettings, WorkShift } from './types'
import { add, all, between, db, getSettings, patch, table } from './db'
import { addDays, DAY, dur, hm, nowMin, range, shortDate, today, weekday } from './dates'
import { prayersFor, type Prayer } from './prayer'

export interface StitchResult { added: number; unplaced: string[]; warnings: string[] }

/** Shift yang benar-benar dijalani pada suatu tanggal. Libur = null. */
export interface DayShift { id: string | null; label: string; start_min: number; end_min: number; commute_min: number; is_demo: boolean }
export interface Draft { kind: BlockKind; title: string; domain: DomainId; start_min: number; end_min: number; source_id: string | null; is_demo: boolean }
export interface Unplaced { source_id: string; title: string; reason: string }
export interface PlanInput {
  date: string
  /** Menit sekarang bila `date` hari ini; null untuk hari mendatang. */
  now: number | null
  shift: DayShift | null; prevShift: DayShift | null; nextShift: DayShift | null
  settings: Pick<UserSettings, 'sleep_target_min' | 'default_bedtime_min' | 'prayer_duration_min'>
  events: CalendarEvent[]; nextEvents: CalendarEvent[]
  prayers: Prayer[]; nextPrayers: Prayer[]
  routines: Routine[]; tasks: Task[]
  /** Blok hidup di tanggal ini, kemarin, dan besok. */
  existing: ScheduleBlock[]; prevBlocks: ScheduleBlock[]; nextBlocks: ScheduleBlock[]
  /** Blok tanggal ini yang dihapus pengguna (bukan yang diganti penjadwal). */
  deleted: ScheduleBlock[]
  /** Menit tugas di tanggal LAIN: sudah dijalani, dan sudah direncanakan ke depan. */
  taskMinutes: Record<string, { done: number; planned: number }>
}
export interface DayPlan { drafts: Draft[]; replaceable: ScheduleBlock[]; unplaced: Unplaced[]; warnings: string[] }

export const BUFFER = 10
export const CAP_SHIFT_DAY = 120
export const CAP_DAY_OFF = 300
const PREP = 45 // bangun sampai berangkat
const REST = 30 // setelah sampai rumah / bangun
const TIRED = 90 // setelah shift, tanpa kerja berat
const CALM = 60 // sebelum tidur, tanpa kerja berat
const MIN_SLEEP = 180
const MIN_CHUNK = 25
const MAX_CHUNK = 120
const FRIDAY_MIN = 45
const DAWN = 300
export const NIGHT_SLEEP = 'Tidur', DAY_SLEEP = 'Tidur setelah shift malam'
/** Penanda pada blok yang dihapus penjadwal sendiri, supaya tidak dikira dihapus pengguna. */
const REPLACED = 'diganti penjadwal'

interface Span { s: number; e: number; kind: BlockKind | 'rest'; title: string }
const hit = (s: number, e: number, b: Span, pad = 0) => s < b.e + pad && e > b.s - pad
/** Shift yang selesai setelah pukul 03.00 dihitung shift malam: tidurnya pindah ke pagi. */
export const isNight = (s: DayShift | null) => !!s && s.end_min > DAY + 180
const INFRA: BlockKind[] = ['sleep', 'prayer', 'shift', 'commute']

/** Blok buatan penjadwal: belum dijawab, tidak dikunci, dan asalnya jelas. */
const isOwn = (b: ScheduleBlock) => b.status === 'planned' && !b.locked && (INFRA.includes(b.kind) || ((b.kind === 'task' || b.kind === 'routine' || b.kind === 'event') && !!b.source_id))
const occupies = (b: ScheduleBlock) => b.status !== 'missed' && b.status !== 'moved'
const sameThing = (b: ScheduleBlock, d: { kind: BlockKind; title: string; source_id: string | null }) =>
  b.kind === d.kind && (INFRA.includes(d.kind) ? b.title === d.title : b.source_id ? b.source_id === d.source_id : b.title === d.title)

/** Shift menurut roster, dikoreksi oleh apa yang terjadi di kain (sakit, dipindah, jamnya diubah). */
function actualShift(roster: DayShift | null, blocks: ScheduleBlock[], deleted: ScheduleBlock[] = []): DayShift | null {
  const fixed = blocks.filter((b) => b.kind === 'shift' && !isOwn(b))
  const live = fixed.find(occupies)
  if (live) return { id: roster?.id ?? null, label: live.title, start_min: live.start_min, end_min: live.end_min, commute_min: roster?.commute_min ?? 0, is_demo: live.is_demo }
  if (fixed.length || (roster && deleted.some((b) => b.kind === 'shift' && b.title === roster.label))) return null
  return roster
}

/** Cari tempat tidur sedekat mungkin dengan waktu yang disukai; dipendekkan hanya bila tidak ada jalan lain. */
function placeSleep(pref: number, want: number, from: number, until: number, busy: Span[]): Span | null {
  for (let len = want; len >= MIN_SLEEP; len -= 15)
    for (let off = 0; off <= 600; off += 5)
      for (const s of off ? [pref - off, pref + off] : [pref])
        if (s >= from && s + len <= until && !busy.some((b) => hit(s, s + len, b))) return { s, e: s + len, kind: 'sleep', title: '' }
  return null
}
/** Menit salat yang seluruh waktunya jatuh di dalam tidur, jadi tidurnya perlu diperpanjang segitu. */
const swallowed = (sl: Span, prayers: Prayer[], len: number, shift = 0) =>
  prayers.filter((p) => sl.s - (p.at_min + shift) < len && p.end_min + shift - sl.e < len && p.at_min + shift < sl.e && p.end_min + shift > sl.s).length * len

interface NightCtx { shift: DayShift | null; nextShift: DayShift | null; settings: PlanInput['settings']; busy: Span[]; nextPrayers: Prayer[] }
function nightSleep({ shift, nextShift, settings: st, busy, nextPrayers }: NightCtx): { span: Span | null; net: number } | null {
  if (isNight(shift)) return null
  const bed = st.default_bedtime_min < 720 ? st.default_bedtime_min + DAY : st.default_bedtime_min
  const from = Math.max(DAY - 420, shift ? shift.end_min + shift.commute_min + REST : 0)
  const until = nextShift ? Math.min(DAY + 840, DAY + nextShift.start_min - nextShift.commute_min - PREP) : DAY + 840
  const subuh = nextPrayers.slice(0, 1)
  let sl = placeSleep(bed, st.sleep_target_min, from, until, busy)
  const extra = sl ? swallowed(sl, subuh, st.prayer_duration_min, DAY) : 0
  if (sl && extra) sl = placeSleep(bed, st.sleep_target_min + extra, from, until, busy)
  return { span: sl, net: sl ? sl.e - sl.s - swallowed(sl, subuh, st.prayer_duration_min, DAY) : 0 }
}

export function planDay(i: PlanInput): DayPlan {
  const drafts: Draft[] = [], unplaced: Unplaced[] = [], warnings: string[] = []
  const st = i.settings, now = i.now ?? -Infinity
  const shift = actualShift(i.shift, i.existing, i.deleted), prev = actualShift(i.prevShift, i.prevBlocks), next = actualShift(i.nextShift, i.nextBlocks)
  const demoDay = !!(i.shift ?? i.prevShift)?.is_demo

  // Yang sudah mulai hari ini tidak ditarik lagi: pengguna yang menjawab. Shift ikut roster selama belum selesai.
  const replaceable = i.existing.filter((b) => isOwn(b) && ((b.kind === 'shift' || b.kind === 'commute') ? b.end_min > now : b.start_min >= now))
  const fixed = i.existing.filter((b) => !replaceable.includes(b))
  const known = [...fixed, ...i.deleted]
  const has = (d: { kind: BlockKind; title: string; source_id: string | null }) => known.some((b) => sameThing(b, d))
  const busy: Span[] = [
    ...fixed.filter(occupies).map((b) => ({ s: b.start_min, e: b.end_min, kind: b.kind, title: b.title })),
    ...i.prevBlocks.filter((b) => occupies(b) && b.end_min > DAY && b.kind !== 'shift').map((b) => ({ s: b.start_min - DAY, e: b.end_min - DAY, kind: b.kind, title: b.title })),
  ]
  const clash = (d: { title: string }, s: number, e: number) => {
    for (const b of busy) if (b.kind !== 'sleep' && b.kind !== 'prayer' && hit(s, e, b)) warnings.push(`${d.title} bertabrakan dengan ${b.title} pukul ${hm(Math.max(s, b.s))}.`)
  }
  /** Simpan draf dan tempati waktunya. */
  const put = (d: Omit<Draft, 'is_demo'> & { is_demo?: boolean }) => { drafts.push({ is_demo: demoDay, ...d }); busy.push({ s: d.start_min, e: d.end_min, kind: d.kind, title: d.title }) }

  // ---------- shift & perjalanan ----------
  if (shift) {
    if (!fixed.some((b) => b.kind === 'shift' && occupies(b)) && shift.end_min > now) {
      clash({ title: shift.label }, shift.start_min, shift.end_min)
      put({ kind: 'shift', title: shift.label, domain: 'career', start_min: shift.start_min, end_min: shift.end_min, source_id: shift.id, is_demo: shift.is_demo })
    }
    const go = { kind: 'commute' as const, title: 'Berangkat kerja', domain: 'career' as const, source_id: null, start_min: Math.max(0, shift.start_min - shift.commute_min), end_min: shift.start_min }
    const back = { ...go, title: 'Pulang kerja', start_min: shift.end_min, end_min: shift.end_min + shift.commute_min }
    for (const c of isNight(shift) ? [go] : [go, back]) if (c.end_min > c.start_min && c.end_min > now && !has(c)) { clash(c, c.start_min, c.end_min); put(c) }
  }
  const tail = prev && prev.end_min > DAY ? prev.end_min - DAY : 0
  if (prev && tail) {
    busy.push({ s: 0, e: tail, kind: 'shift', title: prev.label })
    const c = { kind: 'commute' as const, title: 'Pulang dari shift malam', domain: 'career' as const, source_id: null, start_min: tail, end_min: tail + prev.commute_min }
    if (isNight(prev) && prev.commute_min && c.end_min > now && !has(c)) { clash(c, c.start_min, c.end_min); put(c) }
  }

  // ---------- agenda ----------
  for (const ev of [...i.events].sort((a, b) => a.start_min - b.start_min)) {
    const d = { kind: 'event' as const, title: ev.title, domain: ev.domain, start_min: ev.start_min, end_min: ev.end_min, source_id: ev.id, is_demo: ev.is_demo }
    if (has(d) || ev.end_min <= now) continue
    clash(d, d.start_min, d.end_min); put(d)
  }

  // ---------- tidur ----------
  const nextBusy: Span[] = [
    ...i.nextEvents.map((e) => ({ s: e.start_min + DAY - REST, e: e.end_min + DAY, kind: 'event' as const, title: e.title })),
    ...i.nextBlocks.filter((b) => occupies(b) && !isOwn(b) && b.kind !== 'prayer').map((b) => ({ s: b.start_min + DAY, e: b.end_min + DAY, kind: b.kind, title: b.title })),
  ]
  const noPrayer = () => busy.filter((b) => b.kind !== 'prayer')
  const short = (title: string, net: number) => { if (net < st.sleep_target_min - 5) warnings.push(net ? `${title} hanya muat ${dur(net)}, kurang ${dur(st.sleep_target_min - net)} dari targetmu.` : `Tidak ada ruang untuk ${title.toLowerCase()}.`) }
  // Tidur semalam yang belum tercatat tetap dijaga, supaya tidak ada tugas pukul tiga pagi.
  if (!isNight(prev) && !i.prevBlocks.some((b) => b.kind === 'sleep' && occupies(b) && b.end_min > DAY)) {
    const v = nightSleep({ shift: prev, nextShift: shift, settings: st, nextPrayers: i.prayers, busy: fixed.filter(occupies).filter((b) => b.kind !== 'prayer').map((b) => ({ s: b.start_min + DAY, e: b.end_min + DAY, kind: b.kind, title: b.title })) })
    if (v?.span) busy.push({ s: v.span.s - DAY, e: v.span.e - DAY, kind: 'sleep', title: NIGHT_SLEEP })
  }
  let recovering: Span | null = null
  if (isNight(prev) && prev) {
    const d = { kind: 'sleep' as const, title: DAY_SLEEP, domain: 'health' as const, source_id: null }
    const home = tail + prev.commute_min
    const old = fixed.find((b) => b.kind === 'sleep' && occupies(b) && b.start_min >= tail - 60 && b.start_min < 960)
    if (old) recovering = { s: tail, e: old.end_min, kind: 'rest', title: '' }
    else if (!has(d)) {
      const from = Math.max(home + 20, i.now === null ? 0 : Math.ceil(now / 5) * 5), until = shift ? shift.start_min - shift.commute_min - PREP : 1200
      let sl = placeSleep(from, st.sleep_target_min, from, until, noPrayer())
      const extra = sl ? swallowed(sl, i.prayers, st.prayer_duration_min) : 0
      if (extra) sl = placeSleep(from, st.sleep_target_min + extra, from, until, noPrayer())
      if (sl) { put({ ...d, start_min: sl.s, end_min: sl.e }); recovering = { s: tail, e: sl.e, kind: 'rest', title: '' } }
      if (sl || i.now === null) short(d.title, sl ? sl.e - sl.s - swallowed(sl, i.prayers, st.prayer_duration_min) : 0)
    }
  }
  let bed = DAY
  const oldNight = fixed.find((b) => b.kind === 'sleep' && occupies(b) && b.end_min > DAY)
  if (oldNight) bed = oldNight.start_min
  else {
    const d = { kind: 'sleep' as const, title: NIGHT_SLEEP, domain: 'health' as const, source_id: null }
    if (!has(d)) {
      const from = i.now === null ? [] : [{ s: -DAY, e: now, kind: 'rest' as const, title: '' }]
      const r = nightSleep({ shift, nextShift: next, settings: st, busy: [...noPrayer(), ...nextBusy, ...from], nextPrayers: i.nextPrayers })
      if (r?.span) { bed = r.span.s; put({ ...d, start_min: r.span.s, end_min: r.span.e }) }
      if (r) short(d.title, r.net)
    }
  }

  // ---------- salat ----------
  for (const p of i.prayers) {
    const d = { kind: 'prayer' as const, title: p.name, domain: 'deen' as const, source_id: null }
    if (has(d)) continue
    const friday = p.name === 'Jumat', len = friday ? FRIDAY_MIN : st.prayer_duration_min
    const from = Math.max(p.at_min, now), last = (friday ? Math.min(p.at_min + 30 + len, p.end_min) : p.end_min) - len
    if (from > last) continue
    const starts: number[] = []; for (let s = from; s <= last; s += 5) starts.push(s)
    if (starts[starts.length - 1] !== last) starts.push(last)
    const over = (s: number) => busy.filter((b) => hit(s, s + len, b))
    const only = (...ok: string[]) => (s: number) => over(s).every((b) => ok.includes(b.kind))
    let s = starts.find(only())
    if (s === undefined) {
      s = starts.find(only('shift'))
      if (friday && s !== undefined) warnings.push(`Jumat pukul ${hm(s)} jatuh di jam ${over(s)[0].title}. Minta izin dulu, atau ganti dengan Zuhur di tempat kerja.`)
    }
    if (s === undefined) {
      // Di tengah tidur: Zuhur di ujung waktunya, Asar di awal, jadi cukup bangun sekali.
      const inSleep = starts.filter(only('sleep', 'shift'))
      s = p.name === 'Asar' || friday ? inSleep[0] : inSleep[inSleep.length - 1]
      if (s !== undefined) warnings.push(friday ? `Jumat pukul ${hm(s)} jatuh di waktu tidurmu setelah shift malam. Pasang alarm kalau mau berangkat.` : `${p.name} jatuh di tengah tidur, bangun sebentar pukul ${hm(s)}.`)
    }
    if (s === undefined) { s = starts[0]; warnings.push(`${p.name} pukul ${hm(s)} bertumpuk dengan ${over(s)[0].title}.`) }
    put({ ...d, start_min: s, end_min: s + len })
  }

  // ---------- rutinitas & tugas ----------
  const shiftDay = !!shift || isNight(prev)
  const cap = shiftDay ? CAP_SHIFT_DAY : CAP_DAY_OFF
  const energyOf = (b: ScheduleBlock) => (b.kind === 'task' ? i.tasks : i.routines).find((x) => x.id === b.source_id)?.energy
  let used = fixed.filter((b) => (b.kind === 'task' || b.kind === 'routine') && occupies(b) && energyOf(b) !== 'low').reduce((n, b) => n + b.end_min - b.start_min, 0)
  const soft: Span[] = []
  const zone = (s: number, e: number) => soft.push({ s, e, kind: 'rest', title: '' })
  for (const b of busy) if (b.kind === 'sleep' && b.e < DAY) zone(b.e, b.e + REST)
  if (shift) { zone(shift.start_min - shift.commute_min - REST, shift.start_min); if (!isNight(shift)) zone(shift.end_min, shift.end_min + shift.commute_min + REST) }
  if (recovering) busy.push(recovering) // pulang shift malam langsung istirahat
  const floor = Math.max(DAWN, i.now === null ? 0 : Math.ceil((now + 1) / 5) * 5), ceil = Math.min(bed - BUFFER, DAY)
  const free = (s: number, len: number, energy: Task['energy'], strict = true) => {
    const e = s + len
    if (s < floor || e > ceil) return false
    if (busy.some((b) => hit(s, e, b, b.kind === 'prayer' || b.kind === 'rest' ? 0 : BUFFER))) return false
    if (strict && soft.some((b) => hit(s, e, b))) return false
    if (energy !== 'high') return true
    if (shift && !isNight(shift) && s < shift.end_min + TIRED && e > shift.end_min) return false
    if (tail && s < tail + TIRED) return false
    return !busy.some((b) => b.kind === 'sleep' && b.s > s && e > b.s - CALM)
  }
  const earliest = (len: number, energy: Task['energy']) => { for (let s = Math.ceil(floor / 5) * 5; s + len <= ceil; s += 5) if (free(s, len, energy)) return s; return undefined }
  const nearest = (pref: number, len: number, energy: Task['energy']) => {
    if (free(pref, len, energy, false)) return pref
    for (let off = 5; off < DAY; off += 5) for (const s of [pref + off, pref - off]) if (free(s, len, energy)) return s
    return undefined
  }
  const room = (energy: Task['energy']) => (energy === 'low' ? Infinity : cap - used)
  const noRoom = `jatah kerja fokus ${shiftDay ? 'di hari kerja' : 'hari ini'} sudah penuh (${dur(cap)})`
  const noGap = (len: number) => `tidak ada celah kosong ${dur(len)}`

  const routine = (r: Routine) => {
    const d = { kind: 'routine' as const, title: r.title, domain: r.domain, source_id: r.id, is_demo: r.is_demo }
    if (has(d)) return
    if (r.duration_min > room(r.energy)) { unplaced.push({ source_id: r.id, title: r.title, reason: noRoom }); return }
    const s = r.preferred_start_min === null ? earliest(r.duration_min, r.energy) : nearest(r.preferred_start_min, r.duration_min, r.energy)
    if (s === undefined) { unplaced.push({ source_id: r.id, title: r.title, reason: noGap(r.duration_min) }); return }
    put({ ...d, start_min: s, end_min: s + r.duration_min })
    if (r.energy !== 'low') used += r.duration_min
  }
  const task = (t: Task) => {
    const d = { kind: 'task' as const, title: t.title, domain: t.domain, source_id: t.id, is_demo: t.is_demo }
    if (has(d)) return
    const m = i.taskMinutes[t.id] ?? { done: 0, planned: 0 }
    if (m.done >= t.duration_min && !m.planned) { warnings.push(`${t.title} sudah memakai waktu yang diperkirakan. Tandai selesai, atau tambah lamanya.`); return }
    let left = t.duration_min - m.done - m.planned
    if (left <= 0) return
    const urgent = !!t.due_date && t.due_date <= i.date, whole = left
    let reason = ''
    while (left > 0) {
      const most = Math.min(left, MAX_CHUNK, room(t.energy))
      let got = 0
      // Tugas sampai satu jam dikerjakan sekali duduk; yang lebih panjang boleh dipecah.
      for (let len = most; len >= Math.min(left, MIN_CHUNK) && !got; len -= 5) {
        if (len < left && (left <= 60 || left - len < MIN_CHUNK)) continue
        const s = earliest(len, t.energy)
        if (s !== undefined) { put({ ...d, start_min: s, end_min: s + len }); got = len }
      }
      if (!got) { reason = room(t.energy) < Math.min(left, left <= 60 ? left : MIN_CHUNK) ? noRoom : noGap(Math.min(left, left <= 60 ? left : MIN_CHUNK)); break }
      left -= got; if (t.energy !== 'low') used += got
      if (!urgent) break
    }
    if (left === whole) unplaced.push({ source_id: t.id, title: t.title, reason })
    else if (left > 0 && urgent) unplaced.push({ source_id: t.id, title: t.title, reason: `baru muat ${dur(whole - left)}, kurang ${dur(left)}` })
    else if (left > 0) warnings.push(`${t.title} dicicil, sisa ${dur(left)} menunggu hari lain.`)
  }
  const wd = weekday(i.date)
  const routines = i.routines.filter((r) => r.active && (!r.weekdays.length || r.weekdays.includes(wd)) && (!r.only_days_off || !shiftDay))
  const rank = (t: Task) => (!t.due_date ? 2 : t.due_date <= i.date ? 0 : t.due_date <= addDays(i.date, 3) ? 1 : 2)
  const tasks = i.tasks.filter((t) => t.status === 'open' && (!t.earliest_date || t.earliest_date <= i.date))
    .sort((a, b) => rank(a) - rank(b) || a.priority - b.priority || (a.due_date ?? '9').localeCompare(b.due_date ?? '9') || a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))
  const byId = (a: Routine, b: Routine) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id)
  routines.filter((r) => r.preferred_start_min !== null).sort((a, b) => a.preferred_start_min! - b.preferred_start_min! || byId(a, b)).forEach(routine)
  tasks.filter((t) => rank(t) === 0).forEach(task)
  routines.filter((r) => r.preferred_start_min === null).sort(byId).forEach(routine)
  tasks.filter((t) => rank(t) > 0).forEach(task)

  return { drafts: drafts.sort((a, b) => a.start_min - b.start_min), replaceable, unplaced, warnings: [...new Set(warnings)] }
}

/** Selisih antara yang sudah ada dan yang diinginkan. Menyusun ulang tanpa perubahan = tidak menulis apa pun. */
export function reconcile(own: ScheduleBlock[], drafts: Draft[]) {
  const rest = [...own], create: Draft[] = [], update: { id: string; changes: Partial<ScheduleBlock> }[] = []
  for (const d of drafts) {
    const at = rest.findIndex((b) => (d.kind === 'shift' ? b.kind === 'shift' : sameThing(b, d)))
    if (at < 0) { create.push(d); continue }
    const [b] = rest.splice(at, 1)
    if (b.start_min !== d.start_min || b.end_min !== d.end_min || b.title !== d.title || b.domain !== d.domain || b.source_id !== d.source_id)
      update.push({ id: b.id, changes: { start_min: d.start_min, end_min: d.end_min, title: d.title, domain: d.domain, source_id: d.source_id } })
  }
  return { create, update, drop: rest.map((b) => b.id) }
}

// ---------- pembungkus basis data ----------
export function shiftOn(date: string, roster: WorkShift[], types: ShiftType[]): DayShift | null {
  const w = roster.find((x) => x.date === date), t = w && types.find((x) => x.id === w.shift_type_id)
  return !w || !t || t.is_off ? null : { id: w.id, label: t.label, start_min: t.start_min, end_min: t.end_min, commute_min: t.commute_min, is_demo: w.is_demo }
}
async function gather(date: string): Promise<PlanInput> {
  const p = addDays(date, -1), n = addDays(date, 1), t0 = today()
  const [settings, roster, types, events, nextEvents, routines, allTasks, near, tomb] = await Promise.all([
    getSettings(), between('work_shifts', p, n), all('shift_types'), between('events', date, date), between('events', n, n), all('routines'), all('tasks'), between('blocks', p, n),
    table('blocks').where('date').equals(date).filter((b) => !!b.deleted_at && b.note !== REPLACED).toArray(),
  ])
  const open = allTasks.filter((t) => t.status === 'open')
  const mine = await table('blocks').where('source_id').anyOf(open.map((t) => t.id)).filter((b) => !b.deleted_at && b.date !== date).toArray()
  const taskMinutes: PlanInput['taskMinutes'] = {}
  for (const b of mine) {
    const m = (taskMinutes[b.source_id!] ??= { done: 0, planned: 0 }), len = b.end_min - b.start_min
    if (b.status === 'done') m.done += len
    else if (b.status === 'planned' && b.date >= t0) m.planned += len
  }
  return {
    date, now: date === t0 ? nowMin() : null, settings,
    shift: shiftOn(date, roster, types), prevShift: shiftOn(p, roster, types), nextShift: shiftOn(n, roster, types),
    events, nextEvents, prayers: prayersFor(date, settings), nextPrayers: prayersFor(n, settings), routines, tasks: open,
    existing: near.filter((b) => b.date === date), prevBlocks: near.filter((b) => b.date === p), nextBlocks: near.filter((b) => b.date === n), deleted: tomb, taskMinutes,
  }
}

let line: Promise<unknown> = Promise.resolve()
/** Satu per satu, supaya dua ketukan beruntun tidak menggandakan blok. */
const queued = <R,>(job: () => Promise<R>): Promise<R> => { const p = line.then(job, job); line = p.catch(() => {}); return p }

async function stitchOne(date: string) {
  if (date < today()) return { added: 0, unplaced: [] as Unplaced[], warnings: ['Hari ini sudah lewat, jadi tidak disusun ulang.'], placed: [] as string[] }
  const plan = planDay(await gather(date)), diff = reconcile(plan.replaceable, plan.drafts)
  await db.transaction('rw', [db.table('blocks'), db.outbox], async () => {
    for (const id of diff.drop) await patch('blocks', id, { deleted_at: new Date().toISOString(), note: REPLACED })
    for (const u of diff.update) await patch('blocks', u.id, u.changes)
    for (const d of diff.create) await add('blocks', { ...d, date, status: 'planned', locked: false, moved_to_date: null, note: '' })
  })
  return { added: diff.create.length, unplaced: plan.unplaced, warnings: plan.warnings, placed: plan.drafts.flatMap((d) => d.source_id ?? []) }
}
const say = (u: Unplaced) => `${u.title}: ${u.reason}`

export const stitchDay = (date: string): Promise<StitchResult> => queued(async () => { const r = await stitchOne(date); return { added: r.added, unplaced: r.unplaced.map(say), warnings: r.warnings } })

/** Susun tujuh hari mulai `from`. Tugas yang tidak muat di satu hari dicoba lagi di hari berikutnya. */
export const stitchWeek = (from: string): Promise<StitchResult> => queued(async () => {
  let added = 0
  const warnings: string[] = [], routines: string[] = [], waiting = new Map<string, Unplaced>()
  const ids = new Set((await all('tasks')).map((t) => t.id))
  for (const d of range(from, addDays(from, 6)).filter((x) => x >= today())) {
    const r = await stitchOne(d)
    added += r.added; warnings.push(...r.warnings.map((w) => `${shortDate(d)}: ${w}`))
    for (const id of r.placed) waiting.delete(id)
    for (const u of r.unplaced) if (ids.has(u.source_id)) waiting.set(u.source_id, u); else routines.push(`${shortDate(d)}, ${say(u)}`)
  }
  return { added, unplaced: [...[...waiting.values()].map(say), ...routines], warnings }
})

// ---------- penjadwalan ulang: usulan, bukan keputusan ----------
export interface Proposal { task: Task; why: string; date: string | null; start_min: number; end_min: number }
/** Tugas terlewat atau lewat batas yang belum punya waktu baru. Tidak menulis apa pun. */
export async function proposeReschedule(days = 7): Promise<Proposal[]> {
  const t0 = today(), open = (await all('tasks')).filter((t) => t.status === 'open')
  const mine = await table('blocks').where('source_id').anyOf(open.map((t) => t.id)).filter((b) => !b.deleted_at).toArray()
  const late = open.flatMap((task) => {
    const bs = mine.filter((b) => b.source_id === task.id)
    if (bs.some((b) => b.status === 'planned' && b.date >= t0)) return []
    const last = bs.filter((b) => b.status === 'missed' || b.status === 'done').sort((a, b) => b.date.localeCompare(a.date) || b.start_min - a.start_min)[0]
    const overdue = !!task.due_date && task.due_date < t0
    if (last?.status !== 'missed' && !overdue) return []
    const why = last?.status === 'missed' ? `Terlewat ${shortDate(last.date)}${overdue ? `, batasnya ${shortDate(task.due_date!)} sudah lewat` : ''}` : `Batasnya ${shortDate(task.due_date!)} sudah lewat`
    return [{ task, why }]
  }).sort((a, b) => a.task.priority - b.task.priority || (a.task.due_date ?? '9').localeCompare(b.task.due_date ?? '9'))
  if (!late.length) return []
  const inputs = await Promise.all(range(t0, addDays(t0, days - 1)).map(gather))
  const taken: ScheduleBlock[] = []
  return late.map(({ task, why }) => {
    for (const i of inputs) {
      // Semua yang ada dianggap terkunci: usulan mengisi celah, tidak menggeser apa pun.
      const len = Math.min(MAX_CHUNK, Math.max(MIN_CHUNK, task.duration_min - (i.taskMinutes[task.id]?.done ?? 0)))
      const existing = [...i.existing.map((b) => ({ ...b, locked: true })), ...taken.filter((b) => b.date === i.date)]
      const r = planDay({ ...i, existing, routines: [], tasks: [{ ...task, duration_min: len, earliest_date: null, due_date: null }], taskMinutes: {} })
      const d = r.drafts.find((x) => x.source_id === task.id)
      if (!d || d.end_min - d.start_min < Math.min(len, 60)) continue
      taken.push({ ...d, id: `usul-${task.id}`, date: i.date, status: 'planned', locked: true, moved_to_date: null, note: '', created_at: '', updated_at: '', deleted_at: null })
      return { task, why, date: i.date, start_min: d.start_min, end_min: d.end_min }
    }
    return { task, why, date: null, start_min: 0, end_min: 0 }
  })
}
/** Pengguna menerima usulan: jadi blok terkunci. Mengembalikan fungsi untuk mengurungkan. */
export async function acceptProposal(p: Proposal) {
  const b = await add('blocks', { date: p.date!, start_min: p.start_min, end_min: p.end_min, title: p.task.title, domain: p.task.domain, kind: 'task', status: 'planned', source_id: p.task.id, locked: true, moved_to_date: null, note: '', is_demo: p.task.is_demo })
  return () => patch('blocks', b.id, { deleted_at: new Date().toISOString(), note: REPLACED })
}
/** Sumbernya dihapus: tarik jahitan yang belum dijalani. Mengembalikan fungsi untuk mengurungkan. */
export async function dropPlanned(source_ids: string[]) {
  const t0 = today(), rows = await table('blocks').where('source_id').anyOf(source_ids).filter((b) => !b.deleted_at && b.status === 'planned' && b.date >= t0).toArray()
  for (const b of rows) await patch('blocks', b.id, { deleted_at: new Date().toISOString(), note: REPLACED })
  return async () => { for (const b of rows) await patch('blocks', b.id, { deleted_at: null, note: b.note }) }
}
