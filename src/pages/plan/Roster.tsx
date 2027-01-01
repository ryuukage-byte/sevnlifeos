import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { add, all, between, patch } from '@/lib/db'
import { addDays, dur, fromTimeInput, hm, longDate, monthEnd, monthName, monthOf, shortDate, toTimeInput, today } from '@/lib/dates'
import { matchCode, parseRoster } from '@/lib/planning'
import { stitchDay } from '@/lib/scheduler'
import type { ShiftType } from '@/lib/types'
import { Swatch } from '@/cloth/DayCloth'
import { Area, Btn, Empty, Field, Section, Select, Sheet, Toggle, useToast } from '@/ui'
import { MonthGrid, Stepper } from './cloth'
import { FormEnd } from './forms'
import { nextMonth, removeAll, setShift, shiftBlock } from './data'

const span = (t: ShiftType) => (t.is_off ? 'libur' : `${hm(t.start_min)} sampai ${hm(t.end_min)}`)
/** Satu kotak hari di kalender shift: tanggal, kode, dan letak jam kerjanya dari kiri (00.00) ke kanan (24.00). */
function Cell({ date, type, prev, today: now }: { date: string; type?: ShiftType; prev?: ShiftType; today?: boolean }) {
  const of = (t?: ShiftType) => (t && !t.is_off ? [shiftBlock(date, t)] : [])
  return <><span className={`block px-1 text-left text-[13px] leading-5 ${now ? 'bg-ink font-bold text-ground' : 'text-ink2'}`}>{Number(date.slice(8))}</span><span className={`block truncate py-0.5 text-center text-[17px] leading-6 ${type?.is_off ? 'text-ink2' : 'font-bold'}`}>{type?.code ?? '\u00a0'}</span><Swatch vertical={false} blocks={of(type)} yesterday={of(prev)} className="h-3" label={type?.label ?? 'Belum diisi'} /></>
}

export default function Roster() {
  const toast = useToast(), t0 = today()
  const [month, setMonth] = useState(monthOf(t0)), [brush, setBrush] = useState<string | null>(null), [touched, setTouched] = useState<string[]>([])
  const [editing, setEditing] = useState<Partial<ShiftType> | null>(null), [importing, setImporting] = useState(false), [busy, setBusy] = useState(false)
  const from = `${month}-01`, to = monthEnd(month)
  const d = useLiveQuery(async () => ({ types: (await all('shift_types')).sort((a, b) => Number(a.is_off) - Number(b.is_off) || a.start_min - b.start_min), roster: await between('work_shifts', addDays(from, -1), to) }), [from, to])
  const near = touched.flatMap((x) => [addDays(x, -1), x, addDays(x, 1)]).sort()
  const stale = useLiveQuery(async () => (near.length ? [...new Set((await between('blocks', near[0], near[near.length - 1])).filter((b) => b.status === 'planned' && b.date >= t0 && near.includes(b.date)).map((b) => b.date))].sort() : []), [near.join()])
  if (!d) return null
  const typeOn = (x: string) => d.types.find((t) => t.id === d.roster.find((r) => r.date === x)?.shift_type_id)
  const active = brush === 'clear' ? 'clear' : (d.types.find((t) => t.id === brush)?.id ?? d.types[0]?.id)
  const counts = d.types.map((t) => ({ t, n: d.roster.filter((r) => r.date >= from && r.shift_type_id === t.id).length })).filter((x) => x.n)
  const empty = Number(to.slice(8)) - counts.reduce((n, x) => n + x.n, 0)
  const paint = async (x: string) => {
    const t = active === 'clear' ? null : active!
    if ((typeOn(x)?.id ?? null) === t) return
    const undo = await setShift(x, t); setTouched((p) => [...new Set([...p, x])])
    toast(`${shortDate(x)}: ${d.types.find((y) => y.id === t)?.label ?? 'dikosongkan'}`, () => void undo())
  }
  const starter = async () => { for (const [code, label, s, e, off] of [['A', 'Shift pagi', 420, 960, false], ['B', 'Shift siang', 600, 1140, false], ['N', 'Shift malam', 1020, 1980, false], ['休', 'Libur', 0, 0, true]] as const) await add('shift_types', { code, label, start_min: s, end_min: e, commute_min: off ? 0 : 20, is_off: off }) }
  if (!d.types.length) return <>
    <Empty action={<div className="flex flex-wrap gap-3"><Btn onClick={starter}>Mulai dengan pagi, siang, malam, libur</Btn><Btn tone="line" onClick={() => setEditing({})}>Buat sendiri</Btn></div>}>Kenalkan dulu jenis shift di tempat kerjamu. Jamnya bisa diubah kapan saja, lalu kamu tinggal mengecatnya ke kalender.</Empty>
    {editing && <ShiftSheet seed={editing} onClose={() => setEditing(null)} />}
  </>
  return <>
    <Stepper unit="Bulan" label={monthName(month)} onPrev={() => setMonth(nextMonth(month, -1))} onNext={() => setMonth(nextMonth(month, 1))} />
    <div className="sticky top-0 z-10 -mx-4 mb-3 bg-ground px-4 py-2" role="group" aria-label="Kuas shift">
      <p className="mb-1.5 text-[14px] text-ink2">Pilih shift, lalu ketuk tanggalnya.</p>
      <div className="grid grid-cols-5 gap-1.5">
        {d.types.map((t) => <button key={t.id} aria-pressed={active === t.id} aria-label={`${t.label}, ${span(t)}`} onClick={() => setBrush(t.id)} className={`min-h-13 px-1 leading-tight ${active === t.id ? 'bg-ink text-ground' : 'bolt'}`}><span className="block truncate text-[17px] font-bold">{t.code}</span><span className="block truncate text-[13px]">{t.label.replace(/^Shift /, '')}</span></button>)}
        <button aria-pressed={active === 'clear'} onClick={() => setBrush('clear')} className={`min-h-13 px-1 text-[14px] ${active === 'clear' ? 'bg-ink font-bold text-ground' : 'bolt'}`}>Kosong</button>
      </div>
    </div>
    <MonthGrid month={month}>{(x) => <button key={x} onClick={() => void paint(x)} aria-label={`${longDate(x)}, ${typeOn(x)?.label ?? 'belum diisi'}`} className="min-w-0 bg-pale pb-1"><Cell date={x} type={typeOn(x)} prev={typeOn(addDays(x, -1))} today={x === t0} /></button>}</MonthGrid>
    <p className="mt-3 text-[14px] text-ink2">{[...counts.map(({ t, n }) => `${n} ${t.label.toLowerCase()}`), ...(empty ? [`${empty} belum diisi`] : [])].join(', ')}.</p>
    {!!stale?.length && <div className="mt-5 border-l-4 border-ink pl-4"><p>{stale.length} hari di sekitar perubahan ini sudah punya rencana yang memakai jadwal lama.</p><Btn tone="text" disabled={busy} onClick={async () => { setBusy(true); try { for (const x of stale) await stitchDay(x); setTouched([]); toast(`${stale.length} hari disusun ulang`) } finally { setBusy(false) } }}>Susun ulang hari itu</Btn></div>}
    <div className="mt-5 mb-10"><Btn tone="line" onClick={() => setImporting(true)}>Tempel jadwal dari kantor</Btn></div>

    <Section title="Jenis shift" aside={<Btn tone="text" className="-my-2 text-[14px]" onClick={() => setEditing({})}>Tambah jenis</Btn>}>
      <ul>{d.types.map((t) => <li key={t.id}><button className="w-full border-b border-line py-3 text-left" onClick={() => setEditing(t)}>
        <span className="flex items-baseline gap-3"><b className="w-8">{t.code}</b><span className="flex-1">{t.label}</span><span className="text-[14px] text-ink2">{span(t)}</span></span>
        {!t.is_off && <Swatch vertical={false} blocks={[shiftBlock(t0, t)]} yesterday={[shiftBlock(t0, t)]} className="mt-2 h-5" label={`${t.label}, ${dur(t.end_min - t.start_min)}, perjalanan ${t.commute_min} menit`} />}
      </button></li>)}</ul>
    </Section>
    {editing && <ShiftSheet key={editing.id} seed={editing} onClose={() => setEditing(null)} />}
    {importing && <ImportSheet month={month} types={d.types} onClose={() => setImporting(false)} onSaved={(dates) => { setTouched((p) => [...new Set([...p, ...dates])]); setMonth(monthOf(dates[0])) }} />}
  </>
}

function ShiftSheet({ seed: s, onClose }: { seed: Partial<ShiftType>; onClose: () => void }) {
  const toast = useToast()
  const used = useLiveQuery(async () => (s.id ? (await between('work_shifts', today(), '9999-12-31')).filter((w) => w.shift_type_id === s.id).length : 0), [s.id])
  const [f, set] = useState({ code: s.code ?? '', label: s.label ?? '', start: toTimeInput(s.start_min ?? 540), end: toTimeInput(s.end_min ?? 1080), commute: String(s.commute_min ?? 20), is_off: s.is_off ?? false })
  const up = (k: keyof typeof f) => (e: { target: { value: string } }) => set({ ...f, [k]: e.target.value })
  const a = fromTimeInput(f.start), raw = fromTimeInput(f.end), z = raw <= a ? raw + 1440 : raw
  const save = async () => {
    const row = { code: f.code.normalize('NFKC').trim(), label: f.label.trim() || f.code.trim(), is_off: f.is_off, start_min: f.is_off ? 0 : a, end_min: f.is_off ? 0 : z, commute_min: f.is_off ? 0 : Math.max(0, Number(f.commute) || 0) }
    if (s.id) await patch('shift_types', s.id, row); else await add('shift_types', row)
    toast(`${row.label} disimpan`); onClose()
  }
  return <Sheet open onClose={onClose} title={s.id ? 'Ubah jenis shift' : 'Jenis shift baru'}><form onSubmit={(e) => { e.preventDefault(); void save() }}>
    <div className="grid grid-cols-[6rem_1fr] gap-4"><Field label="Kode" required maxLength={6} value={f.code} onChange={up('code')} placeholder="A" /><Field label="Nama" value={f.label} onChange={up('label')} placeholder="Shift pagi" /></div>
    <Toggle label="Hari libur" checked={f.is_off} onChange={(is_off) => set({ ...f, is_off })} />
    {!f.is_off && <><div className="grid grid-cols-3 gap-4"><Field label="Masuk" type="time" required value={f.start} onChange={up('start')} /><Field label="Pulang" type="time" required value={f.end} onChange={up('end')} /><Field label="Jalan (menit)" type="number" min={0} max={240} inputMode="numeric" value={f.commute} onChange={up('commute')} /></div>
      {f.start && f.end && <p className="mb-4 text-[14px] text-ink2">{dur(z - a)}{z > 1440 ? ', pulang keesokan harinya' : ''}. Waktu jalan dihitung sekali berangkat.</p>}</>}
    <FormEnd save="Simpan shift" disabled={!f.code.trim() || (!f.is_off && (!f.start || !f.end))} note={used ? undefined : 'Jadwal yang sudah lewat kehilangan nama shiftnya.'} onDelete={s.id && used === 0 ? async () => { toast(`${s.label} dihapus`, await removeAll([['shift_types', s.id!]])); onClose() } : undefined} />
    {!!used && <p className="mt-3 text-[13px] text-ink2">Masih dipakai di {used} hari ke depan. Ganti hari-hari itu dulu kalau mau menghapusnya.</p>}
  </form></Sheet>
}

function ImportSheet({ month: start, types, onClose, onSaved }: { month: string; types: ShiftType[]; onClose: () => void; onSaved: (dates: string[]) => void }) {
  const toast = useToast()
  const [text, setText] = useState(''), [month, setMonth] = useState(start), [map, setMap] = useState<Record<string, string>>({}), [busy, setBusy] = useState(false)
  const r = useMemo(() => parseRoster(text, month), [text, month])
  const typeOf = (code: string) => (code in map ? types.find((t) => t.id === map[code]) : matchCode(code, types))
  const codes = [...new Set(r.rows.map((x) => x.code))], unknown = codes.filter((c) => !matchCode(c, types)), ready = r.rows.filter((x) => typeOf(x.code))
  const old = useLiveQuery(async () => (r.rows.length ? between('work_shifts', r.rows[0].date, r.rows[r.rows.length - 1].date) : []), [r])
  const over = ready.filter((x) => { const o = old?.find((w) => w.date === x.date); return o && o.shift_type_id !== typeOf(x.code)!.id }).length
  const at = (d: string) => { const c = r.rows.find((x) => x.date === d)?.code; return c ? typeOf(c) : undefined }
  const save = async () => {
    setBusy(true)
    try {
      const undo: (() => Promise<unknown>)[] = []
      for (const x of ready) undo.push(await setShift(x.date, typeOf(x.code)!.id))
      toast(`${ready.length} hari masuk jadwal kerja`, () => void (async () => { for (const u of undo) await u() })())
      onSaved(ready.map((x) => x.date)); onClose()
    } finally { setBusy(false) }
  }
  return <Sheet open onClose={onClose} title="Tempel jadwal dari kantor">
    <Field label="Bulan" type="month" required value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} hint="Dipakai kalau tempelannya hanya menyebut tanggal." />
    <Area label="Jadwal" rows={6} value={text} onChange={(e) => setText(e.target.value)} placeholder={'1 A\n2 B\n3 休'} hint="Satu baris satu hari. CSV, JSON, atau sebaris kode sebulan penuh juga bisa." />
    <label className="mb-5 block text-[14px] font-bold text-ink2">Atau pilih berkasnya<input type="file" accept=".txt,.csv,.json,.tsv,text/plain,text/csv,application/json" className="mt-1 block min-h-11 w-full py-2 text-[14px] font-normal" onChange={async (e) => { const f = e.target.files?.[0]; if (f) setText(await f.text()) }} /></label>
    {unknown.length > 0 && <div className="mb-4 border-l-4 border-ink pl-4"><p className="mb-3 font-bold">{unknown.length} kode belum dikenal. Artinya apa?</p>{unknown.map((c) => <Select key={c} label={`Kode ${c}, ${r.rows.filter((x) => x.code === c).length} hari`} value={map[c] ?? ''} onChange={(e) => setMap({ ...map, [c]: e.target.value })}><option value="">Lewati kode ini</option>{types.map((t) => <option key={t.id} value={t.id}>{t.code}, {t.label}</option>)}</Select>)}<p className="text-[13px] text-ink2">Kalau jenisnya belum ada, tambahkan dulu di bagian Jenis shift.</p></div>}
    {r.errors.length > 0 && <div className="mb-4"><p className="font-bold">{r.errors.length} baris tidak terbaca:</p><ul className="text-[14px] text-ink2">{r.errors.slice(0, 5).map((e, k) => <li key={k} className="truncate">{e}</li>)}</ul></div>}
    {ready.length > 0 && <div className="mb-5">{[...new Set(ready.map((x) => monthOf(x.date)))].map((m) => <div key={m} className="mb-4"><h3 className="mb-2">{monthName(m)}</h3><MonthGrid month={m}>{(d) => <div key={d} className="min-w-0 bg-pale pb-1"><Cell date={d} type={at(d)} prev={at(addDays(d, -1))} /></div>}</MonthGrid></div>)}
      <p className="text-[14px] text-ink2">{over ? `${over} hari yang sudah terisi akan diganti.` : 'Tidak ada jadwal lama yang berubah.'}{r.rows.length > ready.length ? ` ${r.rows.length - ready.length} hari dilewati.` : ''}</p></div>}
    <Btn disabled={!ready.length || busy} onClick={() => void save()}>{ready.length ? `Simpan ${ready.length} hari` : 'Simpan jadwal'}</Btn>
  </Sheet>
}
