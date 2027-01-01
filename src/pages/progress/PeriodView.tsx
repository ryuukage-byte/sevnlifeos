import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { addDays, dayName, dur, longDate, monthName, monthOf, range, shortDate, weekStart } from '@/lib/dates'
import { domain, money } from '@/lib/domains'
import { MIN_GROUP, type DomainUse, type Period, type PeriodKind, type Sources } from '@/lib/analytics'
import type { DomainId } from '@/lib/types'
import { Swatch } from '@/cloth/DayCloth'
import { Empty, Scrap, Section } from '@/ui'
import { Strip } from '../money/bits'
import { DayRow, pct, Short, useFacts, usePeriod, type Facts } from './facts'

export function PeriodView() {
  const { period: p, nav, go, today } = usePeriod(), f = useFacts(p, today)
  if (!f) return <>{nav}</>
  const q = `?periode=${{ week: 'minggu', month: 'bulan', quarter: 'triwulan' }[p.kind]}&tanggal=${p.from}`
  const nothing = !f.plan.domains.length && !f.learn.active && !f.write.entries && !f.money.currencies.length && !f.rest.nights && !f.habits.some((h) => h.kept)
  return <>
    {nav}
    <Cloth p={p} f={f} go={go} today={today} />
    {f.first > p.from && f.first <= p.to && <p className="-mt-4 mb-8 text-[14px] text-ink2">Catatanmu mulai {shortDate(f.first)}. Hari sebelum itu tidak dihitung.</p>}
    {nothing ? <Empty>Belum ada yang tercatat di periode ini. Kainnya terisi dari hari yang kamu jalani, cerita yang kamu tulis, dan data yang kamu impor.</Empty> : <Insights f={f} />}
    <Origins f={f} />
    <div className="flex flex-wrap gap-x-6"><More to={`/progres/tinjauan${q}`}>{f.reviews.some((r) => r.period === p.kind && r.start_date === p.from) ? 'Buka tinjauan' : 'Tulis tinjauan'}</More><More to={`/progres/ukuran${q}`}>Seberapa berguna aplikasi ini</More></div>
  </>
}
const More = ({ to, children }: { to: string; children: ReactNode }) => <Link to={to} className="inline-grid min-h-11 place-items-center font-bold underline decoration-2 underline-offset-4">{children}</Link>

/** Hari-hari periode sebagai lembar kain berdampingan. Ketuk minggu atau bulan untuk mendekat. */
function Cloth({ p, f, go, today }: { p: Period; f: Facts; go: (k: PeriodKind, d: string) => void; today: string }) {
  const by = new Map<string, Facts['blocks']>(); for (const b of f.blocks) by.set(b.date, [...(by.get(b.date) ?? []), b])
  const days = range(p.from, p.to), prev = (d: string) => by.get(addDays(d, -1))
  const piece = (d: string, c: string) => <Swatch key={d} blocks={by.get(d) ?? []} yesterday={prev(d)} className={`min-w-0 flex-1 ${c}`} label={longDate(d)} />
  if (p.kind === 'week') return <div className="mb-10 grid grid-cols-7 gap-1">{days.map((d) => <Link key={d} to={`/?hari=${d}`} aria-label={`Buka ${longDate(d)}`} className="text-center"><Swatch blocks={by.get(d) ?? []} yesterday={prev(d)} className="h-80 md:h-96" /><div className="fringe" /><span className={`block text-[13px] leading-tight ${d === today ? 'font-bold' : 'text-ink2'}`}>{dayName(d).slice(0, 3)}<br />{Number(d.slice(8))}</span></Link>)}</div>
  const groups = new Map<string, string[]>(); for (const d of days) { const k = p.kind === 'month' ? weekStart(d) : monthOf(d); groups.set(k, [...(groups.get(k) ?? []), d]) }
  if (p.kind === 'month') return <div className="mb-10 flex gap-[3px]">{[...groups].map(([k, ds]) => <button key={k} onClick={() => go('week', ds[0])} aria-label={`Dekati minggu ${shortDate(ds[0])}`} className="min-w-0 text-left" style={{ flex: ds.length }}><span className="flex gap-px">{ds.map((d) => piece(d, 'h-72 md:h-80'))}</span><span className="fringe block" /><span className="block text-[13px] text-ink2">{Number(ds[0].slice(8))}</span></button>)}</div>
  return <div className="mb-10">{[...groups].map(([k, ds]) => <button key={k} onClick={() => go('month', ds[0])} aria-label={`Dekati ${monthName(k)}`} className="mb-3 block w-full text-left"><span className="mb-1 block text-[14px] font-bold">{monthName(k).split(' ')[0]}</span><span className="flex" style={{ width: `${(ds.length / 31) * 100}%` }}>{ds.map((d) => piece(d, 'h-32 md:h-40'))}</span></button>)}</div>
}

function Insights({ f }: { f: Facts }) {
  const { plan, learn, move, rest, write, social: soc, goals } = f, longest = Math.max(1, ...plan.domains.map((d) => Math.max(d.planned, d.lived) + d.extra))
  return <>
    <Section title="Rencana dan kenyataan">
      {plan.domains.length || plan.shift ? <>
        <p className="mb-5">{plan.completion !== null ? `${pct(plan.completion)} rencana yang kamu jawab benar-benar dijalani: ${plan.done} dari ${plan.done + plan.missed}.` : <Short>{plan.done} dijalani dan {plan.missed} terlewat. Belum cukup data untuk persentase.</Short>}{plan.unanswered > 0 && ` ${plan.unanswered} rencana belum dijawab, tidak ikut dihitung.`}{plan.moved > 0 && ` ${plan.moved} dipindah ke hari lain.`}</p>
        <ul>{plan.domains.map((d) => <Woven key={d.domain} d={d} max={longest} />)}</ul>
        <ul className="mt-5 flex flex-wrap gap-x-5 gap-y-2 text-[14px] text-ink2" aria-label="Cara membaca">{(['planned', 'done', 'unplanned'] as const).map((s) => <li key={s} className="flex items-center gap-2"><i className="cl cl-sm h-5 w-8" data-domain="knowledge" data-status={s} />{{ planned: 'Direncanakan', done: 'Dijalani', unplanned: 'Di luar rencana' }[s]}</li>)}</ul>
        {(plan.prayers > 0 || plan.shift > 0) && <p className="mt-4">{plan.shift > 0 && `Shift kerja ${dur(plan.shift)}. `}{plan.prayers > 0 && `${plan.prayers} salat tercatat dijalani.`}</p>}
      </> : <Short>Belum ada rencana yang waktunya lewat.</Short>}
    </Section>

    <Section title="Belajar">
      <Row d="knowledge" title={`${learn.active} dari ${learn.total} hari`} side={learn.minutes ? dur(learn.minutes) : ''}><DayRow days={learn.days} d="knowledge" label={`Belajar ${learn.active} dari ${learn.total} hari`} /></Row>
      {learn.subjects.length > 0 && <p className="text-[14px] text-ink2">{learn.subjects.slice(0, 4).map(([s, m]) => `${s} ${m ? dur(m) : 'tanpa durasi'}`).join(', ')}.{learn.items ? ` ${learn.items} butir dipelajari.` : ''}{learn.untimed ? ` ${learn.untimed} sesi tidak mencatat durasi.` : ''}</p>}
    </Section>

    <Section title="Badan">
      <Row d="health" title={`Latihan ${move.count} kali`} side={move.minutes ? dur(move.minutes) : ''}><DayRow days={move.days} d="health" label={`Latihan di ${move.active} dari ${move.total} hari`} /></Row>
      <p>{rest.average !== null ? <>Tidur rata-rata <b>{dur(Math.round(rest.average))}</b> dari {rest.nights} catatan, paling pendek {dur(rest.shortest!)} dan paling panjang {dur(rest.longest!)}. {rest.onTarget} kali mencapai target {dur(f.settings.sleep_target_min)}.</> : <Short>Rata-rata tidur: belum cukup data, baru {rest.nights} catatan.</Short>}</p>
    </Section>

    {f.habits.length > 0 && <Section title="Kebiasaan">{f.habits.map((h) => <Row key={h.habit.id} d={h.habit.domain} title={h.habit.title} side={`${h.kept} dari ${h.due} hari`}><DayRow days={h.days} d={h.habit.domain} label={`${h.habit.title}, ${h.kept} dari ${h.due} hari`} /></Row>)}</Section>}

    <Section title="Uang" aside={<Link to="/uang/laporan" className="text-[14px] font-bold underline underline-offset-4">Laporan bulanan</Link>}>
      {f.money.currencies.length ? f.money.currencies.map((c) => <div key={c.currency} className="mb-5"><p className="mb-3">Keluar <b>{money(c.expense, c.currency)}</b>{c.income ? <>, masuk <b>{money(c.income, c.currency)}</b></> : ''}.</p>
        {/* Satu lembar dipotong menurut kategori */}
        {c.expense > 0 && <><div className="flex h-12 gap-[3px]" role="img" aria-label={c.spentBy.map(([k, n]) => `${k} ${money(n, c.currency)}`).join(', ')}>{c.spentBy.map(([k, n]) => <i key={k} title={`${k} ${money(n, c.currency)}`} className="cl min-w-[3px]" data-domain="finance" data-status="done" style={{ flex: n }} />)}</div>
          <p className="mt-2 text-[14px] text-ink2">Dari kiri: {c.spentBy.map(([k, n]) => `${k} ${money(n, c.currency)} (${pct(n / c.expense)})`).join(', ')}.</p></>}</div>) : <Short>Belum ada uang yang tercatat.</Short>}
    </Section>

    <Section title="Menulis dan bertemu orang">
      <Row d="creation" title={`Menulis ${write.active} dari ${write.total} hari`} side={`${write.entries} cerita`}><DayRow days={write.days} d="creation" label={`Menulis di ${write.active} hari`} /></Row>
      <Row d="social" title={`Bertemu orang ${soc.active} dari ${soc.total} hari`} side={soc.minutes ? dur(soc.minutes) : ''}><DayRow days={soc.days} d="social" label={`Kegiatan relasi di ${soc.active} hari`} /></Row>
    </Section>

    {goals.goals.length > 0 && <Section title="Tujuan">
      {goals.due > 0 && <p className="mb-4">{goals.dueDone} dari {goals.due} tonggak yang jatuh di periode ini tercapai.{goals.late.length ? ` Lewat tenggat: ${goals.late.map((m) => m.title).join(', ')}.` : ''}</p>}
      {goals.reached.length > 0 && <p className="mb-4">Tercapai: {goals.reached.map((m) => m.title).join(', ')}.</p>}
      <ul>{goals.goals.map((g) => <li key={g.goal.id} className="mb-5"><div className="mb-1 flex items-baseline justify-between gap-3"><b>{g.goal.title}</b><span className="shrink-0">{g.value !== null ? pct(g.value) : g.milestones ? `${g.reached} dari ${g.milestones} tonggak` : ''}</span></div>
        {(g.value !== null || g.milestones > 0) ? <Strip d={g.goal.domain} value={(g.value ?? g.reached / g.milestones) * 100} ghost={g.time * 100} max={100} label={`${g.goal.title}, tercapai ${pct(g.value ?? g.reached / g.milestones)}, waktu terpakai ${pct(g.time)}`} /> : <Short>Belum ada angka atau tonggak untuk mengukurnya.</Short>}
        <p className="mt-1 text-[14px] text-ink2">{g.value !== null ? `${g.goal.current_value!.toLocaleString('id-ID')} dari ${g.goal.target_value!.toLocaleString('id-ID')} ${g.goal.unit}. ` : ''}Jahitan menunjukkan waktu yang sudah berjalan, {pct(g.time)}.</p></li>)}</ul>
    </Section>}

    <Section title="Yang muncul bersamaan">
      <p className="mb-4 text-[14px] text-ink2">Ini catatan tentang hari yang sama, bukan sebab dan akibat.</p>
      <Pair r={f.together.sleep} a={`hari dengan tidur minimal ${dur(f.settings.sleep_target_min)}`} b="hari dengan tidur lebih pendek" need={`butuh ${MIN_GROUP} hari tidur cukup dan ${MIN_GROUP} hari tidur kurang`} name="Tidur dan belajar" />
      <Pair r={f.together.shift} a="hari kerja" b="hari tanpa shift" need={`butuh ${MIN_GROUP} hari kerja dan ${MIN_GROUP} hari libur`} name="Shift dan belajar" />
    </Section>
  </>
}
function Pair({ r, a, b, need, name }: { r: Facts['together']['sleep']; a: string; b: string; need: string; name: string }) {
  const max = r ? Math.max(1, r.a, r.b) : 1, bar = (label: string, v: number, n: number) => <div className="mb-2"><div className="flex justify-between gap-3 text-[15px]"><span>{n} {label}</span><b className="shrink-0">{dur(Math.round(v))}</b></div><Strip d="knowledge" h="h-6" value={v} max={max} label={`${label}, rata-rata belajar ${dur(Math.round(v))}`} /></div>
  return <div className="mb-6"><h3 className="mb-2">{name}</h3>{r ? <>{bar(a, r.a, r.nA)}{bar(b, r.b, r.nB)}<p className="text-[14px] text-ink2">Angkanya rata-rata belajar per hari. Banyak hal lain berbeda di hari-hari itu.</p></> : <Short>Belum cukup data: {need}.</Short>}</div>
}
const Row = ({ d, title, side, children }: { d: DomainId; title: string; side: string; children: ReactNode }) => <div className="mb-5"><div className="mb-1 flex items-baseline justify-between gap-3"><span className="flex min-w-0 items-center gap-2"><Scrap d={d} /><b className="truncate">{title}</b></span><span className="shrink-0">{side}</span></div>{children}</div>

/** Jahitan sepanjang rencana, celupan sepanjang yang dijalani, lalu tambalan di luar rencana. */
function Woven({ d, max }: { d: DomainUse; max: number }) {
  const w = (n: number) => `${(n / max) * 100}%`, base = Math.max(d.planned, d.lived)
  return <li className="mb-4">
    <div className="mb-1 flex items-baseline justify-between gap-3"><b>{domain(d.domain).label}</b><span className="text-right text-[15px]">{d.planned ? `${dur(d.lived)} dari ${dur(d.planned)}` : ''}{d.extra ? `${d.planned ? ', ' : ''}${dur(d.extra)} di luar rencana` : ''}</span></div>
    <div className="relative h-9" role="img" aria-label={`${domain(d.domain).label}: direncanakan ${dur(d.planned)}, dijalani ${dur(d.lived)}, di luar rencana ${dur(d.extra)}`}>
      {d.planned > 0 && <i className="cl absolute inset-y-0 left-0" data-domain={d.domain} data-status="planned" style={{ width: w(d.planned) }} />}
      {d.lived > 0 && <i className="cl absolute inset-y-0 left-0" data-domain={d.domain} data-status="done" style={{ width: w(d.lived) }} />}
      {d.extra > 0 && <i className="cl absolute -inset-y-1 rotate-[.6deg]" data-domain={d.domain} data-status="unplanned" style={{ left: w(base), width: w(d.extra), minWidth: 14 }} />}
    </div></li>
}
function Origins({ f }: { f: Facts }) {
  const rows: [string, Sources][] = [['Belajar', f.sources.learning], ['Kesehatan', f.sources.health], ['Uang', f.sources.money], ['Hasil baca jurnal', f.sources.journal]]
  const sum = (k: keyof Sources) => rows.reduce((n, [, s]) => n + s[k], 0), out = sum('pending')
  if (!rows.some(([, s]) => Object.values(s).some(Boolean))) return null
  return <Section title="Dari mana angkanya">
    <table className="w-full text-[15px]"><thead><tr className="border-b border-line text-right text-[13px] text-ink2"><th className="py-2 text-left font-medium">Catatan</th><th className="font-medium">Disahkan</th><th className="font-medium">Impor</th><th className="font-medium">Perkiraan</th><th className="font-medium">Menunggu</th></tr></thead>
      <tbody>{rows.map(([n, s]) => <tr key={n} className="border-b border-line text-right"><th className="py-2.5 text-left font-medium">{n}</th><td>{s.verified}</td><td>{s.imported}</td><td>{s.estimated}</td><td className={s.pending ? 'font-bold' : ''}>{s.pending}</td></tr>)}</tbody></table>
    <p className="mt-3 text-[14px] text-ink2">{out ? `${out} catatan menunggu${sum('estimatedPending') ? `, ${sum('estimatedPending')} di antaranya perkiraan,` : ''} dan tidak masuk hitungan mana pun di atas.` : 'Tidak ada yang dikeluarkan dari hitungan.'}{sum('rejected') ? ` ${sum('rejected')} sudah kamu tolak.` : ''}</p>
    {out > 0 && <More to="/progres/pengesahan">Periksa yang menunggu</More>}
  </Section>
}
