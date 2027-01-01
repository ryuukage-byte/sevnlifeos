import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { add, all, patch, table } from '@/lib/db'
import { addDays, fromTimeInput, hm, longDate, toTimeInput, today } from '@/lib/dates'
import { dropPlanned, stitchDay } from '@/lib/scheduler'
import type { CalendarEvent, DomainId } from '@/lib/types'
import { Area, Btn, DomainPicker, Empty, Field, Scrap, Sheet, useToast } from '@/ui'
import { FormEnd } from './forms'
import { relDay, removeAll } from './data'

export default function Agenda() {
  const toast = useToast(), t0 = today()
  const [seed, setSeed] = useState<Partial<CalendarEvent> | null>(null), [past, setPast] = useState(false), [busy, setBusy] = useState(false)
  const d = useLiveQuery(async () => { const events = await all('events'); return { events, sewn: new Set((await table('blocks').where('source_id').anyOf(events.map((e) => e.id)).filter((b) => !b.deleted_at).toArray()).map((b) => b.source_id)) } })
  if (!d) return null
  const list = d.events.filter((e) => (past ? e.date < t0 : e.date >= t0)).sort((a, b) => (a.date.localeCompare(b.date) || a.start_min - b.start_min) * (past ? -1 : 1))
  const sew = async ({ date, title }: CalendarEvent) => { setBusy(true); try { const r = await stitchDay(date); toast(r.warnings.find((w) => w.includes(title)) ?? `Masuk ke kain ${relDay(date, t0, longDate)}`) } finally { setBusy(false) } }
  return <>
    <div className="mb-6 flex flex-wrap items-center gap-5">{list.length > 0 && <Btn tone="line" onClick={() => setSeed({})}>Tambah agenda</Btn>}{(past || d.events.some((e) => e.date < t0)) && <Btn tone="text" onClick={() => setPast(!past)}>{past ? 'Lihat yang akan datang' : 'Lihat yang sudah lewat'}</Btn>}</div>
    {list.length ? [...new Set(list.map((e) => e.date))].map((x) => <section key={x} className="mb-8">
      <h2 className="mb-1 border-b-2 border-ink pb-1.5">{longDate(x)}</h2>
      <ul>{list.filter((e) => e.date === x).map((e) => <li key={e.id} className="flex items-center gap-3 border-b border-line last:border-0">
        <button className="flex min-w-0 flex-1 items-baseline gap-4 py-3 text-left" onClick={() => setSeed(e)}><span className="w-32 shrink-0 text-[14px] text-ink2">{hm(e.start_min)} sampai {hm(e.end_min)}</span><span className="min-w-0 flex-1"><span className="block leading-snug">{e.title}</span>{e.location && <span className="block text-[13px] text-ink2">{e.location}</span>}</span><Scrap d={e.domain} className="h-6 w-8 self-center" /></button>
        {!past && !d.sewn.has(e.id) && <Btn tone="text" className="text-[14px]" disabled={busy} aria-label={`Jahit ${e.title} ke kain`} onClick={() => void sew(e)}>Jahit</Btn>}
      </li>)}</ul></section>)
      : <Empty action={past ? undefined : <Btn onClick={() => setSeed({})}>Tambah agenda</Btn>}>{past ? 'Belum ada agenda yang sudah lewat.' : 'Janji, ujian, rapat, atau tiket yang jamnya sudah pasti taruh di sini. Jadwal lain akan menyesuaikan.'}</Empty>}
    {seed && <EventSheet key={seed.id} seed={seed} sewn={!!seed.id && d.sewn.has(seed.id)} onClose={() => setSeed(null)} />}
  </>
}

function EventSheet({ seed: v, sewn, onClose }: { seed: Partial<CalendarEvent>; sewn: boolean; onClose: () => void }) {
  const toast = useToast()
  const [f, set] = useState({ title: v.title ?? '', domain: v.domain ?? ('social' as DomainId), date: v.date ?? addDays(today(), 1), s: toTimeInput(v.start_min ?? 600), e: toTimeInput(v.end_min ?? 660), location: v.location ?? '', note: v.note ?? '' })
  const up = (k: keyof typeof f) => (e: { target: { value: string } }) => set({ ...f, [k]: e.target.value })
  const save = async () => {
    const a = fromTimeInput(f.s); let z = fromTimeInput(f.e); if (z <= a) z += 1440
    const row = { title: f.title.trim(), domain: f.domain, date: f.date, start_min: a, end_min: z, location: f.location.trim(), note: f.note.trim() }
    if (v.id) { await patch('events', v.id, row); if (sewn) { await dropPlanned([v.id]); await stitchDay(f.date) } } else await add('events', row)
    toast(v.id ? 'Agenda disimpan' : `${row.title} masuk agenda`); onClose()
  }
  return <Sheet open onClose={onClose} title={v.id ? 'Ubah agenda' : 'Agenda baru'}><form onSubmit={(e) => { e.preventDefault(); void save() }}>
    <Field label="Agenda" required autoFocus={!v.id} value={f.title} onChange={up('title')} placeholder="Misalnya: ujian JLPT" />
    <Field label="Tanggal" type="date" required value={f.date} onChange={up('date')} />
    <div className="grid grid-cols-2 gap-4"><Field label="Mulai" type="time" required value={f.s} onChange={up('s')} /><Field label="Selesai" type="time" required value={f.e} onChange={up('e')} /></div>
    <Field label="Tempat" value={f.location} onChange={up('location')} />
    <DomainPicker value={f.domain} onChange={(domain) => set({ ...f, domain })} />
    <Area label="Catatan" rows={2} value={f.note} onChange={up('note')} />
    <FormEnd save="Simpan agenda" disabled={!f.title.trim() || !f.date || !f.s || !f.e} onDelete={v.id ? async () => { toast(`${v.title} dihapus`, await removeAll([['events', v.id!]])); onClose() } : undefined} />
  </form></Sheet>
}
