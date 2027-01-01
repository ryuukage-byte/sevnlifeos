import type { Currency, DailyEntry, DailyJournal, JournalInsight, ScheduleBlock, WritingFeedback } from '../types'
import { money } from '../domains'
import { dur, hm } from '../dates'
import { unanswered } from '../blocks'
import { extractLocal } from './extract'
import { cap, sentences } from './text'

export interface DayData { date: string; entries: DailyEntry[]; feedback: WritingFeedback[]; insights: JournalInsight[]; blocks: ScheduleBlock[]; /** saat dibaca; rencana yang belum lewat tidak ditanyakan */ asOf?: { today: string; min: number } }
export type Story = Pick<DailyJournal, 'narrative' | 'key_events' | 'reflections' | 'open_questions'>

const byTime = <R extends { at_min: number; created_at: string }>(a: R, b: R) => a.at_min - b.at_min || a.created_at.localeCompare(b.created_at)
/** Tulisan yang dipakai untuk cerita: hasil coretan yang kamu setujui, atau aslinya. */
export const finalText = (e: DailyEntry, feedback: WritingFeedback[]) => (feedback.find((f) => f.entry_id === e.id)?.corrected_text || e.original_text).trim()
const list = (a: string[]) => (a.length < 2 ? a.join('') : a.length === 2 ? a.join(' dan ') : `${a.slice(0, -1).join(', ')}, dan ${a[a.length - 1]}`)
const isLived = (b: ScheduleBlock) => b.status === 'done' || b.status === 'unplanned'
export const factLine = (i: JournalInsight) => {
  const x = [i.amount !== null && i.currency ? money(i.amount, i.currency as Currency) : '', i.duration_min ? dur(i.duration_min) : ''].filter(Boolean)
  return x.length ? `${i.title}, ${x.join(', ')}` : i.title
}

/** Penyusun lokal: hanya menyambung tulisanmu menurut jam, ditambah kegiatan yang memang tercelup di kain. Tidak ada isi baru. */
export function compileLocal(d: DayData): Story {
  const entries = [...d.entries].filter((e) => finalText(e, d.feedback)).sort(byTime)
  const parts = entries.map((e, i) => {
    const t = finalText(e, d.feedback)
    return i === 0 ? t : `Pukul ${hm(e.at_min)} aku menulis lagi. ${t}`
  })
  const said = parts.join(' ').toLowerCase()
  const lived = d.blocks.filter((b) => isLived(b) && !['sleep', 'prayer', 'commute'].includes(b.kind)).sort((a, b) => a.start_min - b.start_min)
  const extra = [...new Set(lived.map((b) => b.title))].filter((t) => !said.includes(t.toLowerCase()))
  if (parts.length && extra.length) parts.push(`Di kain hari itu juga tercatat ${list(extra.map((t) => t.charAt(0).toLowerCase() + t.slice(1)))}.`)

  const alive = d.insights.filter((i) => d.entries.some((e) => e.id === i.entry_id))
  const ok = alive.filter((i) => i.verification === 'verified')
  const rejected = new Set(alive.filter((i) => i.verification === 'rejected').map((i) => i.evidence))
  const key_events = [...new Set([...lived.filter((b) => b.kind === 'unplanned' || b.status === 'unplanned' || b.kind === 'event').map((b) => b.title), ...ok.filter((i) => i.kind !== 'reflection').map(factLine)])].slice(0, 12)
  const reflections = [...new Set([...alive.filter((i) => i.kind === 'reflection' && i.verification !== 'rejected').map((i) => i.evidence)])].filter((r) => !rejected.has(r)).slice(0, 8).map(cap)
  return { narrative: parts.join('\n\n'), key_events, reflections, open_questions: openQuestions(d) }
}
/** Yang belum terjawab: bacaan yang ragu dan rencana tanpa kabar. */
export function openQuestions(d: DayData): string[] {
  const fromText = d.entries.flatMap((e) => questionsFor(e, d.insights).map((q) => q.text))
  const past = d.asOf ? unanswered(d.blocks, d.asOf.today, d.asOf.min) : d.blocks.filter((b) => b.status === 'planned')
  const plans = past.filter((b) => b.kind !== 'commute').sort((a, b) => a.start_min - b.start_min).map((b) => `${b.title} pukul ${hm(b.start_min)}: dijalani atau tidak?`)
  return [...fromText, ...plans].slice(0, 8)
}
/** Pertanyaan untuk satu catatan. Hilang setelah dijawab (ada hasil baca dengan bukti yang sama, diterima ataupun ditolak). */
export const questionsFor = (e: DailyEntry, insights: JournalInsight[]) =>
  extractLocal(e.original_text).questions.filter((q) => !insights.some((i) => i.entry_id === e.id && q.options.some((o) => o.draft.kind === i.kind) && i.evidence === q.evidence))

/** Teks untuk AI: seperlunya saja. Tanpa id, tanpa lampiran. */
export function compileInput(d: DayData): string {
  const e = [...d.entries].sort(byTime).map((x) => `[${hm(x.at_min)}] ${finalText(x, d.feedback)}`)
  const f = d.insights.filter((i) => i.verification === 'verified').map((i) => `- ${factLine(i)}`)
  const b = d.blocks.filter(isLived).sort((x, y) => x.start_min - y.start_min).map((x) => `- ${hm(x.start_min)} ${x.title}`)
  return [`Tanggal: ${d.date}`, 'Catatan:', ...e, ...(f.length ? ['Sudah disahkan:', ...f] : []), ...(b.length ? ['Dijalani:', ...b] : [])].join('\n').slice(0, 20000)
}
/** Pembuka cerita untuk buku kain: kalimat pertama, disambung berikutnya bila terlalu pendek. */
export const firstLine = (t: string) => { const s = sentences(t.trim()), T = t.trim(); let n = 0; while (n < s.length - 1 && s[n].end < 40) n++; return s.length ? T.slice(0, s[n].end).replace(/\s+/g, ' ') : '' }
