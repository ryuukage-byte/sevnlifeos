import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import type { HealthLog, LearningSession } from '@/lib/types'
import { all, patch } from '@/lib/db'
import { ofEntries } from '@/lib/journal/store'
import { dur, shortDate } from '@/lib/dates'
import { Btn, Hanko, OriginText, Scrap, Section, useToast } from '@/ui'

/** Catatan belajar dan kesehatan yang belum disahkan. Uang dan jurnal punya tempat periksanya sendiri. */
export function Waiting() {
  const d = useLiveQuery(async () => {
    const wait = <R extends { verification: string; date: string }>(r: R[]) => r.filter((x) => x.verification === 'pending').sort((a, b) => b.date.localeCompare(a.date))
    return { learning: wait(await all('learning')), health: wait(await all('health')), money: wait(await all('transactions')).length, insights: wait(ofEntries(await all('insights'), await all('entries'))).length }
  })
  if (!d) return null
  const n = d.learning.length + d.health.length
  return <>
    <p className="mb-6 max-w-[60ch]">{n + d.money + d.insights ? 'Catatan di bawah belum kamu sahkan, jadi belum masuk hitungan mana pun.' : 'Tidak ada yang menunggu. Semua catatan sudah kamu sahkan.'}</p>
    {d.learning.length > 0 && <Section title="Belajar"><ul>{d.learning.map((l) => <LearnRow key={l.id} l={l} />)}</ul></Section>}
    {d.health.length > 0 && <Section title="Kesehatan"><ul>{d.health.map((h) => <HealthRow key={h.id} h={h} />)}</ul></Section>}
    {d.money > 0 && <p className="border-b border-line py-3"><Link to="/uang" className="font-bold underline decoration-2 underline-offset-4">{d.money} transaksi di Uang</Link></p>}
    {d.insights > 0 && <p className="border-b border-line py-3"><Link to="/jurnal" className="font-bold underline decoration-2 underline-offset-4">{d.insights} hasil baca di Jurnal</Link></p>}
  </>
}
function LearnRow({ l }: { l: LearningSession }) {
  const toast = useToast(), [min, setMin] = useState(l.duration_min ? String(l.duration_min) : '')
  const typed = Number(min), own = typed > 0 && typed !== l.duration_min
  const decide = async (verification: 'verified' | 'rejected') => {
    await patch('learning', l.id, { verification, ...(verification === 'verified' && own ? { duration_min: typed, origin: 'user' } : {}) })
    toast(verification === 'verified' ? `${l.subject} disahkan` : 'Ditolak', () => void patch('learning', l.id, { verification: 'pending', duration_min: l.duration_min, origin: l.origin }))
  }
  return <li className="border-b border-line py-2"><div className="flex items-center gap-3"><Scrap d="knowledge" /><span className="min-w-0 flex-1"><span className="block font-medium">{l.subject}, {shortDate(l.date)}</span><span className="text-[13px] text-ink2">{l.items ? `${l.items} aktivitas. ` : ''}</span><OriginText o={l.origin} v={l.verification} /></span><Hanko v="pending" onClick={() => void decide('verified')} /></div>
    <div className="ml-9 flex flex-wrap items-center gap-x-5"><label className="flex items-center gap-2 text-[15px]">Lamanya <input inputMode="numeric" value={min} onChange={(e) => setMin(e.target.value.replace(/\D/g, '').slice(0, 4))} placeholder="?" className="min-h-11 w-14 border-b-2 border-line bg-transparent text-center text-base focus:border-ink focus:outline-none" /> menit</label><Btn tone="text" onClick={() => void decide('rejected')}>Tolak</Btn></div>
    {!l.duration_min && !own && <p className="ml-9 text-[13px] text-ink2">Durasinya tidak tercatat. Kalau dibiarkan kosong, harinya dihitung tanpa menit.</p>}</li>
}
function HealthRow({ h }: { h: HealthLog }) {
  const toast = useToast()
  const decide = async (verification: 'verified' | 'rejected') => { await patch('health', h.id, { verification }); toast(verification === 'verified' ? `${h.title} disahkan` : 'Ditolak', () => void patch('health', h.id, { verification: 'pending' })) }
  return <li className="flex items-center gap-3 border-b border-line py-2"><Scrap d="health" /><span className="min-w-0 flex-1"><span className="block font-medium">{h.title}, {shortDate(h.date)}</span><span className="text-[13px] text-ink2">{[h.duration_min ? dur(h.duration_min) : '', h.value ? `${h.value} ${h.unit}` : ''].filter(Boolean).join(', ')}{h.duration_min || h.value ? '. ' : ''}</span><OriginText o={h.origin} v={h.verification} /></span><Btn tone="text" onClick={() => void decide('rejected')}>Tolak</Btn><Hanko v="pending" onClick={() => void decide('verified')} /></li>
}
