import { add, audit, db, patch, table } from '../db'
import { supabase } from '../supabase'
import { syncNow } from '../sync'
import type { DailyJournal, JournalInsight, SharingPermission } from '../types'
import { extractLocal } from './extract'
import { sentences, words } from './text'

const R: [string, RegExp][] = [
  ['nama orang', /\p{L}+(?:[- ]san|-sama|[- ]sensei)(?!\p{L})|[\p{Script=Han}\p{Script=Katakana}ー]+(?:さん|様|先生)|(?<!\p{L})(?:Pak|Bu|Mbak|Mas|Kak|Nenek|Kakek)\s+\p{Lu}\p{L}+/u],
  ['orang yang dirawat', /(?<!\p{L})(?:penghuni|pasien|lansia|lansianya|residen)(?:nya)?(?!\p{L})|利用者|入居者|患者/iu],
  ['kesehatan orang lain', /demensia|diagnos|penyakit|stroke|meninggal|wafat|jatuh dari|popok|inkontinensia|認知症|転倒|亡くな/iu],
  ['tempat kerja', /(?<!\p{L})(?:PT|CV|perusahaan|kantor|panti|rumah sakit|atasan|rekan kerja)(?!\p{L})|株式会社|有限会社|施設|病院|Co\.,?\s*Ltd/iu],
  ['kontak atau alamat', /[\w.+-]+@[\w-]+\.\w+|(?:\+?\d[\d -]{8,}\d)|〒\s*\d{3}|(?<!\p{L})(?:Jl\.|Jalan)\s+\p{Lu}/u],
  ['uang', /(?:Rp|¥|￥)\s*\d|\d\s*(?:yen|円|rupiah|ribu|juta)/iu],
]
/** Apa saja di teks ini yang sebaiknya dipikir ulang sebelum dibagikan. */
export const sensitive = (text: string): { label: string; found: string }[] => R.flatMap(([label, re]) => { const m = text.match(re); return m ? [{ label, found: m[0].trim() }] : [] })

/** Cerita siap bagi: kalimat dari catatan kerja dikeluarkan dulu. Pengguna bisa mengembalikannya satu per satu. */
export interface Piece { text: string; gap: string; out: boolean }
export function snapshot(narrative: string, insights: JournalInsight[]): Piece[] {
  const work = insights.filter((i) => i.kind === 'work' && i.verification !== 'rejected').map((i) => words(i.evidence).filter((w) => w.length > 3))
  const spans = sentences(narrative)
  return spans.map((s, i) => {
    const text = narrative.slice(s.start, s.end), own = new Set(words(text))
    const echoes = work.some((ev) => ev.length >= 2 && ev.filter((w) => own.has(w)).length / ev.length >= 0.5)
    const labels = sensitive(text).map((x) => x.label)
    const out = echoes || labels.some((l) => l === 'orang yang dirawat' || l === 'tempat kerja' || l === 'kesehatan orang lain') || extractLocal(text).insights.some((d) => d.kind === 'work')
    return { text, gap: narrative.slice(s.end, spans[i + 1]?.start ?? s.end), out }
  })
}
export const join = (p: Piece[]) => p.filter((x) => !x.out).map((x) => x.text + (x.gap || ' ')).join('').trim()

/** 32 bita acak dari kripto peramban = 43 huruf. Tidak bisa ditebak. */
export function token() {
  const b = crypto.getRandomValues(new Uint8Array(32))
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
export const shareUrl = (t: string) => `${location.origin}/bagikan/${t}`
/** Benar hanya bila perubahan sudah sampai di server. */
async function delivered(ids: string[]) {
  await syncNow().catch(() => undefined)
  return (await db.outbox.bulkGet(ids)).every((x) => !x)
}
export async function createShare(j: DailyJournal, text: string, days: number): Promise<{ share: SharingPermission; live: boolean }> {
  if (!supabase) throw new Error('Tautan butuh Supabase.')
  if (!j.approved_at) throw new Error('Sahkan ceritanya dulu.')
  if (j.is_demo) throw new Error('Data contoh tidak dikirim ke server, jadi tidak bisa dibuatkan tautan.')
  const share = await add('shares', { journal_id: j.id, token: token(), snapshot_text: text, expires_at: new Date(Date.now() + days * 864e5).toISOString(), revoked_at: null })
  await audit('share', 'journal', j.id, `Tautan berlaku ${days} hari`)
  return { share, live: await delivered([`journals:${j.id}`, `shares:${share.id}`]) }
}
export async function revokeShare(s: SharingPermission): Promise<boolean> {
  await patch('shares', s.id, { revoked_at: new Date().toISOString() })
  await audit('revoke', 'journal', s.journal_id, 'Tautan dicabut')
  return delivered([`shares:${s.id}`])
}
export const sharesOf = async (journalId: string) => (await table('shares').where('journal_id').equals(journalId).toArray()).filter((s) => !s.deleted_at).sort((a, b) => b.created_at.localeCompare(a.created_at))
/** Dibagikan tanpa tautan (salin, unduh, lembar bagikan HP). */
export const logShare = (j: DailyJournal, how: string) => audit('share', 'journal', j.id, how)
