import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { between, table } from '@/lib/db'
import { addDays, dayName, longDate, monthEnd, monthName, monthOf, today } from '@/lib/dates'
import { INSIGHTS } from '@/lib/domains'
import type { InsightKind, ScheduleBlock } from '@/lib/types'
import { cut, groups, pinked, scrap } from '@/lib/journal/book'
import { firstLine } from '@/lib/journal/compile'
import { loadDraft } from '@/lib/journal/draft'
import { everything, pickJournal } from '@/lib/journal/store'
import { Swatch } from '@/cloth/DayCloth'
import { Btn, Empty, Field, Hanko, Select } from '@/ui'

interface DayItem { date: string; story: boolean; line: string; ok: boolean; hit: boolean }
const norm = (s: string) => s.toLowerCase().normalize('NFKC')
const primary = 'inline-grid min-h-11 place-items-center bg-ink px-5 text-[15px] font-bold text-ground'

/** Shimachō: buku contoh kain. Tiap hari selembar potongan, ditempel di kertas bersama kalimat pertamanya. */
export default function Archive() {
  const t0 = today()
  const [q, setQ] = useState(''), [kind, setKind] = useState<InsightKind | ''>(''), [pages, setPages] = useState(3)
  const data = useLiveQuery(everything)
  const oldest = useLiveQuery(async () => (await table('blocks').orderBy('date').filter((b) => !b.deleted_at).first())?.date ?? '')
  const draft = useMemo(loadDraft, [])
  useEffect(() => { document.title = 'Jurnal | SevnSoul' }, [])

  const filtering = Boolean(q.trim() || kind)
  const stories = useMemo(() => {
    const m = new Map<string, DayItem>()
    if (!data) return m
    const needle = norm(q.trim())
    for (const date of new Set([...data.entries, ...data.journals].map((x) => x.date))) {
      const entries = data.entries.filter((e) => e.date === date).sort((a, b) => a.at_min - b.at_min), j = pickJournal(data.journals.filter((x) => x.date === date)), ins = data.insights.filter((i) => i.date === date && i.verification !== 'rejected')
      const hay = norm([j?.narrative ?? '', ...entries.flatMap((e) => [e.original_text, ...e.tags]), ...ins.map((i) => i.title), longDate(date)].join('\n'))
      m.set(date, { date, story: true, line: firstLine(j?.narrative || entries.find((e) => e.original_text.trim())?.original_text || '') || 'Foto tanpa cerita', ok: Boolean(j?.approved_at), hit: (!needle || hay.includes(needle)) && (!kind || ins.some((i) => i.kind === kind)) })
    }
    return m
  }, [data, q, kind])

  // Halaman = bulan yang berisi kain atau cerita.
  const first = [oldest, ...stories.keys()].filter((d): d is string => Boolean(d) && d! <= t0).sort()[0]
  const months = useMemo(() => { const out: string[] = []; if (first) for (let m = monthOf(t0); m >= monthOf(first); m = monthOf(addDays(`${m}-01`, -1))) out.push(m); return out }, [first, t0])
  const wanted = filtering ? months.filter((m) => [...stories.values()].some((s) => s.hit && monthOf(s.date) === m)) : months
  const shown = wanted.slice(0, pages)
  const from = shown.at(-1)
  const blocks = useLiveQuery(async () => {
    const by = new Map<string, ScheduleBlock[]>()
    if (from) for (const b of await between('blocks', addDays(`${from}-01`, -1), t0)) { const a = by.get(b.date); if (a) a.push(b); else by.set(b.date, [b]) }
    return by
  }, [from, t0])
  if (!data || oldest === undefined || !blocks) return null
  const count = [...stories.values()].filter((s) => s.hit).length

  return (
    <main className="mx-auto w-full max-w-5xl px-4 pb-32 pt-6 md:pb-12">
      <header className="mb-5 flex items-end justify-between gap-4">
        <div><h1>Buku kain</h1><p className="mt-1 text-ink2">{stories.size ? `${stories.size} hari punya cerita.` : 'Belum ada cerita.'}</p></div>
        <Link to="/jurnal/tulis" className={primary}>Tulis</Link>
      </header>
      {draft?.text.trim() && <p className="mb-5 border-l-4 border-ink pl-4">Ada tulisan yang belum disimpan. <Link to="/jurnal/tulis" className="inline-grid min-h-11 place-items-center font-bold underline underline-offset-4">Lanjutkan</Link></p>}
      {stories.size > 0 && <div className="mb-2 grid grid-cols-[minmax(0,1fr)_9.5rem] gap-5 md:max-w-xl">
        <Field label="Cari di cerita" type="search" value={q} onChange={(e) => { setQ(e.target.value); setPages(3) }} placeholder="Kata, orang, tempat" />
        <Select label="Isi cerita" value={kind} onChange={(e) => { setKind(e.target.value as InsightKind | ''); setPages(3) }}><option value="">Semua</option>{(Object.keys(INSIGHTS) as InsightKind[]).map((k) => <option key={k} value={k}>{INSIGHTS[k].label}</option>)}</Select>
      </div>}
      {filtering && <p className="mb-4 flex min-h-11 items-center gap-4" role="status">{count ? `${count} hari cocok.` : 'Tidak ada hari yang cocok.'}<Btn tone="text" onClick={() => { setQ(''); setKind('') }}>Hapus saringan</Btn></p>}
      {!months.length && <Empty action={<Link to="/jurnal/tulis" className={primary}>Tulis cerita pertama</Link>}>Buku contoh kain ini masih kosong. Tulis beberapa kalimat tentang hari ini, lalu potongan kainnya tertempel di halaman pertama.</Empty>}

      {shown.map((m) => {
        const end = monthEnd(m) < t0 ? monthEnd(m) : t0, days: DayItem[] = []
        for (let d = end; d >= `${m}-01`; d = addDays(d, -1)) { const s = stories.get(d); if (s ? s.hit : !filtering && blocks.has(d)) days.push(s ?? { date: d, story: false, line: '', ok: false, hit: true }) }
        if (!days.length) return null
        const sw = (d: string) => ({ blocks: blocks.get(d) ?? [], yesterday: blocks.get(addDays(d, -1)) })
        return (
          <section key={m} aria-label={monthName(m)} className="relative mb-6 bg-paper py-7 pl-11 pr-4 md:pl-16 md:pr-10">
            <Binding />
            <h2 className="mb-6 font-serif text-[1.375rem]">{monthName(m)}</h2>
            <div className="gap-12 md:columns-2 [column-rule:1px_solid_var(--line)]">
              {groups(days).map(({ head: r, tail }) => <div key={(r ?? tail[0]).date} className="mb-8 break-inside-avoid-column">
                {r && <div className="flex items-start gap-4">
                  <Link to={`/jurnal/${r.date}`} tabIndex={-1} aria-hidden className="relative block shrink-0" style={cut(r.date)}>
                    <Cloth size={cut(r.date)} {...sw(r.date)} />
                    {r.ok && <span className="absolute -bottom-4 -right-4"><Hanko v="verified" /></span>}
                  </Link>
                  <div className="min-w-0 flex-1">
                    <Link to={`/jurnal/${r.date}`} className="group block pt-1 font-serif">
                      <span className="block text-[14px] text-ink2">{dayName(r.date)}, {Number(r.date.slice(8))}</span>
                      <span className="mt-1 line-clamp-4 text-[17px] leading-[1.55] decoration-1 underline-offset-4 group-hover:underline">{r.line}</span>
                    </Link>
                    {tail.length > 0 && tail.length < 3 && <Scraps days={tail} sw={sw} className="mt-3" />}
                  </div>
                </div>}
                {(!r || tail.length > 2) && <Scraps days={tail} sw={sw} className={r ? 'mt-7' : ''} />}
              </div>)}
            </div>
          </section>
        )
      })}
      {wanted.length > shown.length && <Btn tone="line" onClick={() => setPages(pages + 3)}>Buka halaman sebelumnya</Btn>}
    </main>
  )
}
type Pair = { blocks: ScheduleBlock[]; yesterday?: ScheduleBlock[] }
const Cloth = ({ size, ...b }: Pair & { size: { width: number; height: number } }) => <span className="block h-full" style={{ clipPath: pinked(size.width, size.height) }}><Swatch {...b} vertical={false} className="h-full" /></span>
/** Hari tanpa cerita tetap punya kain, hanya lebih kecil. */
function Scraps({ days, sw, className }: { days: DayItem[]; sw: (d: string) => Pair; className: string }) {
  return <ul className={`flex flex-wrap items-end gap-x-2 gap-y-3 ${className}`} aria-label="Hari tanpa cerita">{days.map((d) => <li key={d.date}><Link to={`/jurnal/${d.date}`} aria-label={`${longDate(d.date)}, belum ada cerita`} className="grid min-w-11 justify-items-center">
    <span className="block" style={scrap(d.date)}><Cloth size={scrap(d.date)} {...sw(d.date)} /></span><span className="mt-0.5 font-serif text-[13px] text-ink2">{Number(d.date.slice(8))}</span></Link></li>)}</ul>
}
/** Jilid empat lubang di tepi kiri halaman. */
function Binding() {
  return <span aria-hidden className="absolute inset-y-0 left-0 w-5 border-r border-ink2/60 md:w-7">{[8, 36, 64, 92].map((t) => <i key={t} className="absolute inset-x-0 border-t border-ink2/60" style={{ top: `${t}%` }} />)}</span>
}
