import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import type { Review } from '@/lib/types'
import { add, patch, remove, restore } from '@/lib/db'
import { fullDate } from '@/lib/dates'
import { periodOf, type Period } from '@/lib/analytics'
import { Area, Btn, Section, useToast } from '@/ui'
import { useBusy } from '../money/bits'
import { useFacts, usePeriod, type Facts } from './facts'

const NAME = { week: 'minggu', month: 'bulan', quarter: 'triwulan' } as const
export function Reviews() {
  const { period, nav, today } = usePeriod(), f = useFacts(period, today)
  if (!f) return <>{nav}</>
  const mine = f.reviews.find((r) => r.period === period.kind && r.start_date === period.from), others = f.reviews.filter((r) => r.id !== mine?.id).sort((a, b) => b.start_date.localeCompare(a.start_date))
  return <>
    {nav}
    <Form key={`${period.kind}${period.from}${mine?.id ?? ''}`} p={period} f={f} r={mine} open={period.to >= today} />
    {others.length > 0 && <Section title="Tinjauan lain"><ul>{others.map((r) => <li key={r.id} className="border-b border-line last:border-0"><Link to={`/progres/tinjauan?periode=${NAME[r.period]}&tanggal=${r.start_date}`} className="block py-3"><b>{periodOf(r.period, r.start_date).label}</b><span className="block truncate text-[14px] text-ink2">{r.next_focus || r.wins || r.lessons || r.summary}</span></Link></li>)}</ul></Section>}
  </>
}
function Form({ p, f, r, open }: { p: Period; f: Facts; r?: Review; open: boolean }) {
  const toast = useToast(), [busy, run] = useBusy()
  const [v, setV] = useState({ summary: r?.summary ?? f.summary, wins: r?.wins ?? '', lessons: r?.lessons ?? '', next_focus: r?.next_focus ?? '' }), [dirty, setDirty] = useState(false)
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => { setDirty(true); setV({ ...v, [k]: e.target.value }) }
  useEffect(() => { if (!dirty) return; const h = (e: BeforeUnloadEvent) => e.preventDefault(); addEventListener('beforeunload', h); return () => removeEventListener('beforeunload', h) }, [dirty])
  const prev = f.reviews.filter((x) => x.period === p.kind && x.start_date < p.from && x.next_focus).sort((a, b) => b.start_date.localeCompare(a.start_date))[0]
  return <form className="mb-10" onSubmit={(e) => { e.preventDefault(); void run(async () => {
    if (r) await patch('reviews', r.id, v); else await add('reviews', { period: p.kind, start_date: p.from, end_date: p.to, ...v })
    setDirty(false); toast('Tinjauan disimpan')
  }) }}>
    {open && <p className="mb-5 text-ink2">Periode ini belum selesai. Kamu bisa mulai sekarang dan melengkapinya nanti.</p>}
    {prev && <div className="mb-6 border-l-4 border-ink pl-4"><p className="text-[14px] text-ink2">Fokus yang kamu tulis sebelumnya, {fullDate(prev.start_date)}</p><p className="whitespace-pre-wrap">{prev.next_focus}</p></div>}
    <Area label="Apa yang terjadi" rows={Math.min(14, Math.max(5, v.summary.split('\n').length + 3))} value={v.summary} onChange={set('summary')} hint={r ? undefined : 'Diisi dari data yang sudah disahkan. Ubah sesukamu.'} />
    {r && f.summary && v.summary !== f.summary && <div className="-mt-2 mb-4"><Btn tone="text" onClick={() => { setDirty(true); setV({ ...v, summary: `${v.summary.trim()}\n\n${f.summary}`.trim() }) }}>Tambahkan angka terbaru</Btn></div>}
    <Area label="Yang berjalan baik" value={v.wins} onChange={set('wins')} />
    <Area label="Yang kupelajari" value={v.lessons} onChange={set('lessons')} />
    <Area label={`Fokus ${NAME[p.kind]} berikutnya`} value={v.next_focus} onChange={set('next_focus')} />
    <div className="flex flex-wrap justify-between gap-3"><Btn type="submit" disabled={busy || (!!r && !dirty) || !Object.values(v).some((x) => x.trim())}>{r ? dirty ? 'Simpan perubahan' : 'Tersimpan' : 'Simpan tinjauan'}</Btn>{r && <Btn tone="text" className="text-hanko" onClick={async () => { await remove('reviews', r.id); toast('Tinjauan dihapus', () => void restore('reviews', r.id)) }}>Hapus</Btn>}</div>
  </form>
}
