/**
 * RENCANA MUNDUR, kapasitas hari, kemajuan tujuan, dan pembaca roster.
 * Semua fungsi di sini murni: tidak menyentuh basis data dan tidak memakai jam.
 */
import type { CalendarEvent, LifeGoal, Milestone, Project, Routine, ShiftType, Task, UserSettings, WorkShift } from './types'
import { addDays, DAY, diffDays, iso, monthEnd, parse, range, weekday } from './dates'
import { CAP_DAY_OFF, CAP_SHIFT_DAY, isNight, shiftOn } from './scheduler'

// ---------- kapasitas ----------
/** Makan, mandi, salat, beres-beres, istirahat. */
const LIFE_MIN = 240
/** Dari waktu luang yang tersisa, hanya separuh yang realistis dipakai bekerja fokus. */
const SHARE = 0.5
export interface CapacityInput {
  from: string; to: string
  roster: WorkShift[]; shiftTypes: ShiftType[]; routines: Routine[]; events: CalendarEvent[]
  settings: Pick<UserSettings, 'sleep_target_min'>
  /** Tugas lain yang sudah punya batas waktu; menitnya disisihkan merata di rentangnya. */
  otherTasks?: Task[]
}
export interface Capacity { minutes: Record<string, number>; /** Tanggal tanpa jadwal kerja; dihitung seperti hari kerja. */ unknown: string[] }
/** Menit kerja fokus yang masuk akal per hari, diturunkan dari roster. */
export function dayCapacity(c: CapacityInput): Capacity {
  const minutes: Record<string, number> = {}, unknown: string[] = []
  const known = new Set(c.roster.map((r) => r.date))
  for (const d of range(c.from, c.to)) {
    const s = shiftOn(d, c.roster, c.shiftTypes), p = shiftOn(addDays(d, -1), c.roster, c.shiftTypes)
    let cap: number
    if (!known.has(d)) { unknown.push(d); cap = 90 }
    else {
      const work = s ? Math.min(s.end_min, DAY) - s.start_min + s.commute_min * 2 : 0
      const tail = p && p.end_min > DAY ? p.end_min - DAY + p.commute_min : 0
      const free = DAY - c.settings.sleep_target_min - work - tail - LIFE_MIN - (isNight(p) ? 60 : 0)
      cap = Math.min(free * SHARE, s || isNight(p) ? CAP_SHIFT_DAY : CAP_DAY_OFF)
    }
    const off = known.has(d) && !s && !isNight(p)
    for (const r of c.routines) if (r.active && r.energy !== 'low' && (!r.weekdays.length || r.weekdays.includes(weekday(d))) && (!r.only_days_off || off)) cap -= r.duration_min
    for (const e of c.events) if (e.date === d) cap -= (e.end_min - e.start_min) * SHARE
    minutes[d] = Math.max(0, Math.floor(cap / 5) * 5)
  }
  for (const t of c.otherTasks ?? []) {
    if (t.status !== 'open' || !t.due_date || t.due_date < c.from) continue
    const days = range(t.earliest_date && t.earliest_date > c.from ? t.earliest_date : c.from, t.due_date)
    for (const d of days) if (d in minutes) minutes[d] = Math.max(0, minutes[d] - t.duration_min / days.length)
  }
  return { minutes, unknown }
}

// ---------- rencana mundur ----------
export interface BackwardInput {
  from: string; target_date: string
  milestones: Milestone[]; projects: Project[]
  /** Tugas terbuka milik tujuan ini. */
  tasks: Task[]
  /** Menit yang sudah dijalani per tugas. */
  done?: Record<string, number>
  capacity: Record<string, number>
}
export interface PlannedRange { task: Task; minutes: number; earliest_date: string; due_date: string; deadline: string; deadline_from: string; /** Menit yang tidak kebagian hari. */ lacking: number }
export interface BackwardPlan {
  verdict: 'fits' | 'tight' | 'over' | 'past' | 'empty'
  ranges: PlannedRange[]
  needed: number; available: number; shortfall: number
  /** Bagian waktu luang yang dipakai, 0 sampai 1. */
  load: number
  /** Perkiraan target baru bila tidak muat. */
  suggested_target: string | null
}
/**
 * Dari batas waktu, mundur ke hari ini. Dicari porsi harian terkecil yang masih muat,
 * supaya kerjanya tersebar dan tidak menumpuk di minggu terakhir.
 */
export function backwardPlan(i: BackwardInput): BackwardPlan {
  const base = { ranges: [], needed: 0, available: 0, shortfall: 0, load: 0, suggested_target: null }
  const open = i.tasks.filter((t) => t.status === 'open').map((t) => ({ task: t, minutes: Math.max(0, t.duration_min - (i.done?.[t.id] ?? 0)) })).filter((x) => x.minutes > 0)
  const needed = open.reduce((n, x) => n + x.minutes, 0)
  if (!open.length) return { ...base, verdict: 'empty' }
  if (i.target_date < i.from) return { ...base, verdict: 'past', needed, shortfall: needed }

  const items = open.map((x) => {
    const pr = i.projects.find((p) => p.id === x.task.project_id), ms = i.milestones.find((m) => m.id === (x.task.milestone_id ?? pr?.milestone_id))
    // Batas yang sudah lewat tidak bisa dipakai lagi; kembali ke batas tujuan.
    const limits = [{ d: i.target_date, by: 'tujuan' }, ...(pr?.target_date ? [{ d: pr.target_date, by: pr.title }] : []), ...(ms ? [{ d: ms.target_date, by: ms.title }] : [])].filter((l) => l.d >= i.from)
    const l = limits.reduce((a, b) => (b.d < a.d ? b : a))
    return { ...x, deadline: l.d, deadline_from: l.by }
  }).sort((a, b) => a.deadline.localeCompare(b.deadline) || a.task.priority - b.task.priority || a.task.created_at.localeCompare(b.task.created_at) || a.task.id.localeCompare(b.task.id))

  const days = range(i.from, i.target_date), cap = (d: string) => i.capacity[d] ?? 0
  const available = days.reduce((n, d) => n + cap(d), 0)
  const fill = (u: number) => {
    const left: Record<string, number> = {}; for (const d of days) left[d] = cap(d) * u
    let lack = 0
    const out = [...items].reverse().map((x): PlannedRange => {
      let need = x.minutes, first = x.deadline, last = ''
      for (let d = x.deadline; d >= i.from && need > 0.5; d = addDays(d, -1)) {
        const take = Math.min(left[d] ?? 0, need)
        if (take <= 0.01) continue
        left[d] -= take; need -= take; first = d; last ||= d
      }
      const lacking = need > 0.5 ? Math.round(need) : 0
      lack += lacking
      return { task: x.task, minutes: x.minutes, deadline: x.deadline, deadline_from: x.deadline_from, lacking, earliest_date: first, due_date: last || x.deadline }
    }).reverse()
    return { out, lack }
  }
  /** Tidak muat: dahulukan batas terdekat, supaya yang kurang adalah pekerjaan yang paling akhir. */
  const forward = () => {
    const left: Record<string, number> = {}; for (const d of days) left[d] = cap(d)
    let lack = 0
    const out = items.map((x): PlannedRange => {
      let need = x.minutes, first = '', last = ''
      for (let d = i.from; d <= x.deadline && need > 0.5; d = addDays(d, 1)) {
        const take = Math.min(left[d] ?? 0, need)
        if (take <= 0.01) continue
        left[d] -= take; need -= take; first ||= d; last = d
      }
      const lacking = need > 0.5 ? Math.round(need) : 0
      lack += lacking
      return { task: x.task, minutes: x.minutes, deadline: x.deadline, deadline_from: x.deadline_from, lacking, earliest_date: first || i.from, due_date: lacking ? x.deadline : last }
    })
    return { out, lack }
  }
  let u = 1, best = fill(1)
  if (best.lack) best = forward()
  if (!best.lack) for (let p = 5; p < 100; p += 5) { const r = fill(p / 100); if (!r.lack) { u = p / 100; best = r; break } }
  const daily = available / days.length || 60
  return {
    verdict: best.lack ? 'over' : u > 0.85 ? 'tight' : 'fits', ranges: best.out, needed, available: Math.floor(available), shortfall: best.lack, load: u,
    // Bila totalnya cukup, yang sempit adalah tonggaknya; memundurkan tujuan tidak menolong.
    suggested_target: best.lack && needed > available ? addDays(i.target_date, Math.ceil(best.lack / (daily * 0.85))) : null,
  }
}

// ---------- kemajuan tujuan ----------
export interface GoalProgress { ratio: number; text: string }
/** Kemajuan hanya dari angka yang ditulis pengguna atau pekerjaan yang ditandai selesai. null = belum ada yang bisa dihitung. */
export function goalProgress(g: LifeGoal, milestones: Milestone[], tasks: Task[]): GoalProgress | null {
  const clamp = (n: number) => Math.min(1, Math.max(0, n)), n = (x: number) => x.toLocaleString('id-ID')
  if (g.target_value && g.current_value !== null) return { ratio: clamp(g.current_value / g.target_value), text: `${n(g.current_value)} dari ${n(g.target_value)} ${g.unit}`.trim() }
  const ts = tasks.filter((t) => t.status !== 'dropped')
  const total = milestones.length + ts.length
  if (!total) return null
  const done = milestones.filter((m) => m.done_at).length + ts.filter((t) => t.status === 'done').length
  return { ratio: done / total, text: `${done} dari ${total} tonggak dan tugas selesai` }
}
/** Posisi sebuah tanggal di antara dua tanggal, 0 sampai 1. */
export const positionOf = (d: string, from: string, to: string) => Math.min(1, Math.max(0, diffDays(from, d) / Math.max(1, diffDays(from, to))))
/** Semua tugas di bawah sebuah tujuan, lewat proyek, tonggak, atau langsung. */
export function goalTasks(goal_id: string, milestones: Milestone[], projects: Project[], tasks: Task[]) {
  const ms = new Set(milestones.filter((m) => m.goal_id === goal_id).map((m) => m.id))
  const ps = new Set(projects.filter((p) => p.goal_id === goal_id || (p.milestone_id && ms.has(p.milestone_id))).map((p) => p.id))
  return tasks.filter((t) => t.goal_id === goal_id || (t.project_id && ps.has(t.project_id)) || (t.milestone_id && ms.has(t.milestone_id)))
}

// ---------- impor roster ----------
export interface RosterParse { rows: { date: string; code: string }[]; /** Baris yang tidak terbaca, apa adanya. */ errors: string[] }
const half = (s: string) => s.normalize('NFKC').trim()
/** Baca roster tempelan: "1 A", "2027-01-01,A", {"2027-01-01":"A"}, [{"date":…,"code":…}], atau satu baris kode sebulan penuh. */
export function parseRoster(text: string, month: string): RosterParse {
  const out = new Map<string, string>(), errors: string[] = []
  const last = Number(monthEnd(month).slice(8))
  const dateOf = (raw: string): string | null => {
    const s = half(raw).replace(/[((][^))]*[))]/g, '').trim()
    let m = /^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?$/.exec(s), y = 0, mo = 0, d = 0
    if (m) [y, mo, d] = [+m[1], +m[2], +m[3]]
    else if ((m = /^(\d{1,2})(?:\/|月)(\d{1,2})日?$/.exec(s))) [y, mo, d] = [+month.slice(0, 4), +m[1], +m[2]]
    else if ((m = /^(\d{1,2})日?$/.exec(s))) [y, mo, d] = [+month.slice(0, 4), +month.slice(5), +m[1]]
    else return null
    const r = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`
    return mo >= 1 && mo <= 12 && iso(parse(r)) === r ? r : null
  }
  const put = (rawDate: string, rawCode: unknown, line: string) => {
    const date = dateOf(rawDate), code = typeof rawCode === 'string' || typeof rawCode === 'number' ? half(String(rawCode)) : ''
    if (date && code) out.set(date, code); else errors.push(line)
  }
  const body = text.trim()
  if (!body) return { rows: [], errors }
  if (/^[[{]/.test(body)) {
    try {
      const j: unknown = JSON.parse(body)
      if (Array.isArray(j)) for (const r of j as Record<string, unknown>[]) put(String(r?.date ?? r?.tanggal ?? r?.day ?? ''), r?.code ?? r?.shift ?? r?.kode, JSON.stringify(r))
      else for (const [k, v] of Object.entries(j as Record<string, unknown>)) put(k, v, `"${k}": ${JSON.stringify(v)}`)
    } catch { errors.push('JSON tidak bisa dibaca. Periksa tanda kutip dan komanya.') }
  } else {
    const lines = body.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
    const cells = lines.length === 1 ? half(lines[0]).split(/[\s,;]+/).filter(Boolean) : []
    if (cells.length === last && !cells.every((c) => /^\d+$/.test(c))) cells.forEach((c, k) => out.set(`${month}-${String(k + 1).padStart(2, '0')}`, c))
    else lines.forEach((l, k) => {
      const m = /^"?(\d[\d\-/.年月日]*(?:\s*\([^)]*\))?)"?\s*[,;:\t ]\s*"?([^",;]+?)"?\s*(?:[,;].*)?$/.exec(half(l)) ?? /^(\d{1,2}日(?:\([^)]*\))?)(.+)$/.exec(half(l))
      if (m) put(m[1], m[2], l)
      else if (k > 0 || !/tanggal|date|kode|code|shift|日付/i.test(l)) errors.push(l)
    })
  }
  return { rows: [...out].map(([date, code]) => ({ date, code })).sort((a, b) => a.date.localeCompare(b.date)), errors }
}
const OFF = /^(休|休み|公|公休|有|有休|off|libur|x|-)$/i
/** Cocokkan kode dengan jenis shift. Kode libur yang umum dikenali otomatis. */
export const matchCode = (code: string, types: ShiftType[]) =>
  types.find((t) => half(t.code).toLowerCase() === code.toLowerCase()) ?? types.find((t) => t.label.toLowerCase() === code.toLowerCase()) ?? (OFF.test(code) ? types.find((t) => t.is_off) : undefined)
