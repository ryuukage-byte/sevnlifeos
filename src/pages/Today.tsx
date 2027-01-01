import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { add, all, between, getSettings, patch, remove, restore } from '@/lib/db'
import { keepDay, moveBlock, setStatus, taskOf, unanswered } from '@/lib/blocks'
import { report as moneyReport } from '@/lib/finance'
import { addDays, DAY, dayName, dur, fromTimeInput, hm, longDate, nowMin, range, shortDate, today as getToday, toTimeInput, weekStart } from '@/lib/dates'
import { prayersFor, type Prayer } from '@/lib/prayer'
import { stitchDay, type StitchResult } from '@/lib/scheduler'
import { StitchReport } from './plan/StitchReport'
import { loadDemo } from '@/lib/demo'
import { domain, money } from '@/lib/domains'
import type { DomainId, ScheduleBlock } from '@/lib/types'
import { DayCloth, STATUS_LABEL, Swatch } from '@/cloth/DayCloth'
import { Btn, DomainPicker, DomainTag, Empty, Field, Scrap, Section, Sheet, useToast } from '@/ui'

export default function Today() {
  const [sp, setSp] = useSearchParams()
  const [clock, setClock] = useState(() => ({ d: getToday(), m: nowMin() }))
  useEffect(() => { const t = setInterval(() => setClock({ d: getToday(), m: nowMin() }), 30_000); return () => clearInterval(t) }, [])
  const date = /^\d{4}-\d{2}-\d{2}$/.test(sp.get('hari') ?? '') ? sp.get('hari')! : clock.d
  const isToday = date === clock.d
  const monday = weekStart(date)
  const toast = useToast()
  const settings = useLiveQuery(getSettings)
  const week = useLiveQuery(() => between('blocks', addDays(monday, -1), addDays(monday, 6)), [monday])
  const tasks = useLiveQuery(() => all('tasks'))
  const [picked, setPicked] = useState<ScheduleBlock | null>(null)
  const [adding, setAdding] = useState<number | null>(null)
  const [soaking, setSoaking] = useState<string | null>(null)
  const [whole, setWhole] = useState(false)
  const [busy, setBusy] = useState(false)
  const [report, setReport] = useState<{ date: string; r: StitchResult } | null>(null)
  useEffect(() => { document.title = 'Hari ini | SevnSoul' }, [])

  const on = (d: string) => (week ?? []).filter((b) => b.date === d)
  const blocks = on(date), yesterday = on(addDays(date, -1))
  const prayers = useMemo(() => (settings ? prayersFor(date, settings) : []), [date, settings])
  if (!week || !settings || !tasks) return null

  // Shift malam dan tidur semalam tercatat di kemarin, tetapi baru selesai hari ini: tanyakan di sini juga.
  const open = unanswered([...(isToday ? yesterday.filter((b) => b.end_min > DAY) : []), ...blocks], clock.d, clock.m)
  const real = blocks.filter((b) => b.kind !== 'commute' && b.status !== 'moved')
  const lived = real.filter((b) => b.status === 'done' || b.status === 'unplanned').length
  const next = isToday ? blocks.filter((b) => b.status === 'planned' && b.start_min > clock.m).sort((a, b) => a.start_min - b.start_min)[0] : undefined
  const shift = blocks.find((b) => b.kind === 'shift')
  const due = tasks.filter((t) => t.status === 'open' && (t.due_date ? t.due_date <= addDays(date, 2) : t.priority === 1)).sort((a, b) => a.priority - b.priority || (a.due_date ?? '9').localeCompare(b.due_date ?? '9')).slice(0, 5)
  const start = isToday && !whole ? Math.max(0, Math.floor((clock.m - 150) / 60) * 60) : 0
  const fresh = week.length === 0 && tasks.length === 0

  const mark = async (b: ScheduleBlock, s: 'done' | 'missed') => {
    const undo = await setStatus(b, s)
    setPicked(null)
    if (s === 'done') { setSoaking(b.id); setTimeout(() => setSoaking(null), 800) }
    toast(s === 'done' ? `${b.title} dijalani` : `${b.title} terlewat`, undo)
  }
  const stitch = async () => {
    setBusy(true)
    try {
      const r = await stitchDay(date)
      setReport({ date, r })
    } finally { setBusy(false) }
  }
  const prayed = async (p: Prayer) => {
    const row = await add('blocks', { date, start_min: p.at_min, end_min: p.at_min + settings.prayer_duration_min, title: p.name, domain: 'deen', kind: 'prayer', status: 'done', source_id: null, locked: true, moved_to_date: null, note: '' })
    setSoaking(row.id); toast(`${p.name} dijalani`, () => void remove('blocks', row.id))
  }

  return (
    <main className="mx-auto w-full max-w-5xl px-4 pb-32 pt-5 md:pb-12">
      <header className="mb-4">
        <h1 className="text-[2rem] leading-none">{longDate(date)}</h1>
        <p className="mt-2 text-ink2">
          {shift ? `${shift.title}, ${hm(shift.start_min)} sampai ${hm(shift.end_min)}. ` : ''}
          {real.length ? `${lived} dari ${real.length} sudah dijalani.` : `Kain hari ${isToday ? 'ini' : 'itu'} masih polos.`}
          {next ? ` Berikutnya ${next.title} pukul ${hm(next.start_min)}.` : ''}
        </p>
      </header>

      {/* Tujuh hari sebagai tujuh lembar kain berdampingan */}
      <div className="mb-6 grid -mx-2 grid-cols-[1.75rem_1fr_1.75rem] gap-0.5">
        <button aria-label="Minggu sebelumnya" className="text-2xl text-ink2" onClick={() => setSp({ hari: addDays(date, -7) })}>‹</button>
        <div className="grid grid-cols-7 items-start gap-1">
          {range(monday, addDays(monday, 6)).map((d) => (
            <button key={d} onClick={() => setSp(d === clock.d ? {} : { hari: d })} aria-current={d === date ? 'date' : undefined} aria-label={longDate(d)} className="group pb-1">
              <Swatch blocks={on(d)} yesterday={on(addDays(d, -1))} className={`transition-[height] ${d === date ? 'h-28' : 'h-24'}`} label={`Kain ${longDate(d)}`} />
              <span className={`mt-1 block py-0.5 text-[13px] ${d === date ? 'bg-ink font-bold text-ground' : d === clock.d ? 'font-bold' : 'text-ink2'}`}><span className="block leading-tight">{dayName(d).slice(0, 3)}</span><span className="block leading-tight">{Number(d.slice(8))}</span></span>
            </button>
          ))}
        </div>
        <button aria-label="Minggu berikutnya" className="text-2xl text-ink2" onClick={() => setSp({ hari: addDays(date, 7) })}>›</button>
      </div>

      {fresh && <div className="mb-8"><Empty action={<div className="flex flex-wrap gap-3"><Link to="/rencana" className="inline-grid min-h-11 place-items-center bg-ink px-5 font-bold text-ground">Buat tujuan pertama</Link><Btn tone="line" onClick={async () => { await loadDemo(); toast('Data contoh dimuat. Hapus kapan saja dari Pengaturan.') }}>Lihat dengan data contoh</Btn></div>}>
        Setiap hari di sini adalah selembar kain. Rencana muncul sebagai jahitan putus-putus, dan tercelup warna setelah kamu menjalaninya. Mulai dari satu tujuan, atau isi jadwal shift dulu.
      </Empty></div>}

      <div className="gap-10 md:grid md:grid-cols-[minmax(0,1fr)_19rem]">
        <div>
          {open.length > 0 && (
            <section className="mb-6 border-l-4 border-ink pl-4" aria-label="Belum dijawab">
              <h2 className="mb-1">Jadi dijalani?</h2>
              <ul>{open.slice(0, 4).map((b) => <li key={b.id} className="flex items-center gap-2 py-1"><Scrap d={b.domain} /><span className="min-w-0 flex-1 truncate">{b.title} <span className="text-ink2">{hm(b.start_min)}</span></span><Btn tone="text" onClick={() => mark(b, 'done')}>Ya</Btn><Btn tone="text" className="ml-2" onClick={() => mark(b, 'missed')}>Tidak</Btn></li>)}</ul>
              {open.length > 4 && <p className="text-[14px] text-ink2">{open.length - 4} lagi ada di kain di bawah.</p>}
            </section>
          )}
          <div className="mb-2 flex flex-wrap items-center gap-x-5 gap-y-1">
            {date >= clock.d && <Btn tone="line" disabled={busy} onClick={stitch}>{isToday ? 'Susun hari ini' : 'Susun hari itu'}</Btn>}
            {isToday && start > 0 && <Btn tone="text" onClick={() => setWhole(true)}>Lihat sejak 00.00</Btn>}
            {isToday && whole && <Btn tone="text" onClick={() => setWhole(false)}>Mulai dari sekarang</Btn>}
          </div>
          {report?.date === date && <StitchReport r={report.r} />}
          <div className="pt-3"><DayCloth blocks={blocks} yesterday={yesterday} prayers={prayers} now={isToday ? clock.m : undefined} startMin={start} soaking={soaking} onPick={setPicked} onPickPrayer={prayed} onEmpty={setAdding} /></div>
          <Legend />
        </div>
        <aside className="mt-10 md:mt-0">
          <Section title="Paling penting" aside={<Link to="/rencana" className="text-[14px] font-bold underline underline-offset-4">Semua tugas</Link>}>
            {due.length ? <ul>{due.map((t) => <li key={t.id} className="flex items-center gap-3 border-b border-line py-1 last:border-0">
              <input type="checkbox" aria-label={`Selesaikan ${t.title}`} className="h-6 w-6 shrink-0 accent-[var(--ai)]" checked={false} onChange={async () => { await patch('tasks', t.id, { status: 'done', done_at: new Date().toISOString() }); toast(`${t.title} selesai`, () => void patch('tasks', t.id, { status: 'open', done_at: null })) }} />
              <span className="min-w-0 flex-1 py-2"><span className="block leading-snug">{t.title}</span><span className="text-[13px] text-ink2">{dur(t.duration_min)}{t.due_date ? `, batas ${shortDate(t.due_date)}` : ''}</span></span><Scrap d={t.domain} className="h-6 w-8" /></li>)}</ul>
              : <p className="text-ink2">Tidak ada tugas mendesak.</p>}
          </Section>
          <Glance date={date} />
        </aside>
      </div>

      <BlockSheet key={picked?.id} block={picked} onClose={() => setPicked(null)} onMark={mark} />
      <AddSheet key={adding ?? 'x'} at={adding} date={date} past={date < clock.d || (isToday && (adding ?? 0) < clock.m)} onClose={() => setAdding(null)} />
    </main>
  )
}

function Legend() {
  return <ul className="ml-12 mt-6 grid grid-cols-2 gap-x-4 gap-y-2 text-[14px] text-ink2" aria-label="Cara membaca kain">
    {(Object.keys(STATUS_LABEL) as (keyof typeof STATUS_LABEL)[]).map((s) => <li key={s} className="flex items-center gap-2"><i className="cl cl-sm h-5 w-8 shrink-0" data-domain="knowledge" data-status={s} />{STATUS_LABEL[s]}</li>)}
  </ul>
}

function Glance({ date }: { date: string }) {
  const g = useLiveQuery(async () => {
    const [tx, learn, health, entries, ms, s] = await Promise.all([between('transactions', date, date), between('learning', date, date), between('health', date, date), between('entries', date, date), all('milestones'), getSettings()])
    const ok = <R extends { verification: string }>(r: R) => r.verification === 'verified'
    return {
      out: moneyReport(tx, date, date).currencies.filter((c) => c.expense).map((c) => money(c.expense, c.currency)).join(' dan ') || money(0, s.base_currency),
      learn: learn.filter(ok).reduce((n, l) => n + l.duration_min, 0), move: health.filter((h) => ok(h) && h.kind === 'workout').reduce((n, h) => n + (h.duration_min ?? 0), 0),
      entries: entries.length, next: ms.filter((m) => !m.done_at && m.target_date >= date).sort((a, b) => a.target_date.localeCompare(b.target_date)).slice(0, 3),
    }
  }, [date])
  if (!g) return null
  const row = (to: string, d: DomainId, label: string, v: string) => <li><Link to={to} className="flex items-center gap-3 border-b border-line py-2.5"><Scrap d={d} /><span className="flex-1">{label}</span><span className="font-bold">{v}</span></Link></li>
  return <>
    <Section title="Sekilas"><ul>{row('/progres', 'knowledge', 'Belajar', g.learn ? dur(g.learn) : 'belum')}{row('/progres', 'health', 'Gerak badan', g.move ? dur(g.move) : 'belum')}{row('/uang', 'finance', 'Uang keluar', g.out)}{row('/jurnal', 'creation', 'Cerita', g.entries ? `${g.entries} catatan` : 'belum')}</ul></Section>
    {g.next.length > 0 && <Section title="Tonggak berikutnya"><ul>{g.next.map((m) => <li key={m.id} className="flex justify-between gap-3 py-1.5"><span>{m.title}</span><span className="shrink-0 text-ink2">{shortDate(m.target_date)}</span></li>)}</ul></Section>}
  </>
}

function BlockSheet({ block: b, onClose, onMark }: { block: ScheduleBlock | null; onClose: () => void; onMark: (b: ScheduleBlock, s: 'done' | 'missed') => void }) {
  const toast = useToast()
  const [moving, setMoving] = useState(false)
  const [d, setD] = useState(b?.date ?? ''), [t, setT] = useState(b ? toTimeInput(b.start_min) : ''), [e, setE] = useState(b ? toTimeInput(b.end_min) : '')
  const task = useLiveQuery(async () => (b ? (await taskOf(b)) ?? null : null), [b?.id])
  if (!b) return null
  const saveTime = async () => { const s = keepDay(b, fromTimeInput(t)); let x = fromTimeInput(e); while (x <= s) x += DAY; await patch('blocks', b.id, { start_min: s, end_min: x, locked: true }); toast('Waktu disimpan', () => void patch('blocks', b.id, { start_min: b.start_min, end_min: b.end_min, locked: b.locked })); onClose() }
  return (
    <Sheet open onClose={onClose} title={b.title}>
      <p className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-1"><DomainTag d={b.domain} /><span>{hm(b.start_min)} sampai {hm(b.end_min)}, {dur(b.end_min - b.start_min)}</span><span className="text-ink2">{STATUS_LABEL[b.status]}{b.moved_to_date ? ` ke ${shortDate(b.moved_to_date)}` : ''}</span></p>
      {b.note && <p className="mb-4">{b.note}</p>}
      {b.status !== 'moved' && <div className="mb-5 flex flex-wrap gap-3">
        {b.status !== 'done' && b.status !== 'unplanned' && <Btn onClick={() => onMark(b, 'done')}>Sudah dijalani</Btn>}
        {b.status !== 'missed' && b.status !== 'unplanned' && <Btn tone="line" onClick={() => onMark(b, 'missed')}>Terlewat</Btn>}
        {b.status !== 'unplanned' && b.status !== 'done' && <Btn tone="text" onClick={() => setMoving(!moving)}>Pindahkan</Btn>}
      </div>}
      {task && task.status === 'open' && b.status === 'done' && <div className="mb-5"><Btn tone="line" onClick={async () => { await patch('tasks', task.id, { status: 'done', done_at: new Date().toISOString() }); toast(`${task.title} selesai`); onClose() }}>Tugasnya juga sudah selesai</Btn></div>}
      {moving && <Field label="Pindah ke tanggal" type="date" value={d} onChange={(ev) => setD(ev.target.value)} />}
      <div className="grid grid-cols-2 gap-4"><Field label="Mulai" type="time" value={t} onChange={(ev) => setT(ev.target.value)} />{!moving && <Field label="Selesai" type="time" value={e} onChange={(ev) => setE(ev.target.value)} />}</div>
      <div className="flex justify-between gap-3">
        {moving ? <Btn disabled={!d} onClick={async () => { const undo = await moveBlock(b, d, keepDay(b, fromTimeInput(t))); toast(`${b.title} dipindah ke ${shortDate(d)}`, () => void undo()); onClose() }}>Pindahkan</Btn> : <Btn tone="line" onClick={saveTime}>Simpan waktu</Btn>}
        <Btn tone="text" className="text-hanko" onClick={async () => { await remove('blocks', b.id); toast(`${b.title} dihapus`, () => void restore('blocks', b.id)); onClose() }}>Hapus</Btn>
      </div>
    </Sheet>
  )
}

function AddSheet({ at, date, past, onClose }: { at: number | null; date: string; past: boolean; onClose: () => void }) {
  const toast = useToast()
  const [title, setTitle] = useState(''), [dm, setDm] = useState<DomainId>('social')
  const [s, setS] = useState(toTimeInput(at ?? 0)), [e, setE] = useState(toTimeInput((at ?? 0) + 60))
  const save = async () => {
    const a = fromTimeInput(s); let z = fromTimeInput(e); if (z <= a) z += 1440
    const row = await add('blocks', { date, start_min: a, end_min: z, title: title.trim(), domain: dm, kind: past ? 'unplanned' : 'event', status: past ? 'unplanned' : 'planned', source_id: null, locked: true, moved_to_date: null, note: '' })
    toast(past ? `${row.title} ditambalkan` : `${row.title} direncanakan`, () => void remove('blocks', row.id)); onClose()
  }
  return (
    <Sheet open={at !== null} onClose={onClose} title={past ? 'Apa yang terjadi?' : 'Rencanakan sesuatu'}>
      <form onSubmit={(ev) => { ev.preventDefault(); void save() }}>
        <Field label="Kegiatan" autoFocus required value={title} onChange={(ev) => setTitle(ev.target.value)} placeholder={past ? 'Misalnya: mengantar teman ke stasiun' : 'Misalnya: telepon keluarga'} />
        <div className="grid grid-cols-2 gap-4"><Field label="Mulai" type="time" required value={s} onChange={(ev) => setS(ev.target.value)} /><Field label="Selesai" type="time" required value={e} onChange={(ev) => setE(ev.target.value)} /></div>
        <DomainPicker value={dm} onChange={setDm} />
        <p className="mb-4 text-[14px] text-ink2">{past ? `Masuk sebagai tambalan ${domain(dm).label.toLowerCase()} di luar rencana.` : 'Penyusun jadwal tidak akan menggesernya.'}</p>
        <Btn type="submit" disabled={!title.trim()}>{past ? 'Tambalkan' : 'Rencanakan'}</Btn>
      </form>
    </Sheet>
  )
}
