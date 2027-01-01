import { useEffect, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import type { Currency } from '@/lib/types'
import { all } from '@/lib/db'
import { shortDate } from '@/lib/dates'
import { money } from '@/lib/domains'
import { CURRENCIES } from '@/lib/finance'
import { applyEvents, markImport, previewPlan, skipEvents, type Incoming, type Outcome, type Preview } from '@/lib/integrations/engine'
import { ENTITY_LABEL } from '@/lib/integrations/handlers'
import { Btn, Select, Sheet, Toggle } from '@/ui'
import type { Job } from './Sources'

type Tx = { date: string; amount: number; currency: Currency; merchant: string; category: string; estimate: boolean; account: string | null }
const tally = (ev: Incoming[]) => { const m = new Map<string, number>(); for (const e of ev) m.set(e.entity, (m.get(e.entity) ?? 0) + 1); return [...m].map(([k, n]) => `${n} ${ENTITY_LABEL[k] ?? k}`).join(', ') }

/** Pratinjau: apa yang akan masuk, apa yang dilewati, apa yang perlu diputuskan. Baru setelah itu diterapkan. */
export function ImportSheet({ job, onClose }: { job: Job; onClose: () => void }) {
  const [accFor, setAccFor] = useState<Partial<Record<Currency, string>>>({}), plan = useMemo(() => job.build(accFor), [job, accFor])
  const [pv, setPv] = useState<Preview | null>(null), [keep, setKeep] = useState<Set<string>>(new Set()), [update, setUpdate] = useState(false), [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false), [done, setDone] = useState<Outcome | null>(null), [error, setError] = useState('')
  const accounts = useLiveQuery(() => all('accounts')) ?? []
  useEffect(() => { let live = true; void previewPlan(plan).then((p) => live && setPv(p), (e: Error) => live && setError(e.message)); return () => { live = false } }, [plan])
  const money_ = (pv?.fresh ?? []).filter((e) => e.entity === 'transaction').map((e) => e.payload as Tx), loose = CURRENCIES.filter((c) => money_.some((t) => !t.account && t.currency === c))
  const total = (pv?.fresh.length ?? 0) + keep.size + (update ? pv?.changed.length ?? 0 : 0), exact = money_.filter((t) => !t.estimate).length
  const apply = async () => {
    if (!pv) return
    setBusy(true); setError('')
    try {
      await skipEvents(job.app, pv.doubles.filter((x) => !keep.has(x.ev.event_id)).map((x) => x.ev), 'Sudah tercatat menurutmu')
      const o = await applyEvents(job.app, [...pv.fresh, ...pv.doubles.filter((x) => keep.has(x.ev.event_id)).map((x) => x.ev), ...(update ? pv.changed : [])], { confirm })
      await markImport(job.app, job.file, o); setDone(o)
    } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }
  return <Sheet open onClose={() => { if (!busy) onClose() }} title={done ? 'Selesai diimpor' : 'Yang akan masuk'}>
    {done ? <>
      <p className="mb-3">{done.applied} catatan masuk.{done.skipped ? ` ${done.skipped} dilewati karena sudah ada.` : ''}{done.failed ? ` ${done.failed} gagal dan bisa dicoba lagi dari Riwayat impor.` : ''}</p>
      {done.errors.length > 0 && <ul className="mb-3 list-disc pl-5 text-[14px]">{done.errors.map((e, i) => <li key={i}>{e}</li>)}</ul>}
      {job.app === 'sevntracker' && !confirm && money_.length > 0 && <p className="mb-3">Transaksinya menunggu kamu sahkan di Uang, jadi belum mengubah saldo.</p>}
      <Btn onClick={onClose}>Tutup</Btn>
    </> : !pv ? <p>{error || 'Membandingkan dengan catatanmu.'}</p> : <>
      <p className="mb-4 break-words text-ink2">{job.file}</p>
      <ul className="mb-4">
        <li className="border-b border-line py-2"><b>Baru:</b> {pv.fresh.length ? tally(pv.fresh) : 'tidak ada'}</li>
        {pv.seen > 0 && <li className="border-b border-line py-2"><b>Sudah pernah masuk:</b> {pv.seen}, dilewati</li>}
        {plan.invalid > 0 && <li className="border-b border-line py-2"><b>Tidak terbaca:</b> {plan.invalid} baris tidak lengkap, dilewati</li>}
      </ul>
      {pv.fresh.length + pv.doubles.length + pv.changed.length > 0 && plan.notes.map((n) => <p key={n} className="mb-3 text-[15px]">{n}</p>)}
      {money_.length > 0 && <div className="mb-4"><h3 className="mb-1">Contoh isinya</h3><ul>{money_.slice(0, 4).map((t, i) => <li key={i} className="flex justify-between gap-3 py-1 text-[15px]"><span className="min-w-0 truncate">{shortDate(t.date)}, {t.merchant || t.category}</span><span className="shrink-0">{t.estimate ? 'sekitar ' : ''}{money(t.amount, t.currency)}</span></li>)}</ul></div>}
      {loose.length > 0 && accounts.length > 0 && loose.map((c) => <Select key={c} label={`Transaksi ${c} tanpa kantong masuk ke`} value={accFor[c] ?? ''} onChange={(e) => setAccFor({ ...accFor, [c]: e.target.value || undefined })}><option value="">Tanpa rekening</option>{accounts.filter((a) => a.currency === c).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</Select>)}
      {pv.doubles.length > 0 && <fieldset className="mb-4 border-l-4 border-ink pl-4"><legend className="float-left mb-1 w-full font-bold">{pv.doubles.length} mungkin sudah kamu catat</legend><p className="clear-both mb-1 text-[14px] text-ink2">Centang hanya yang memang terjadi dua kali. Yang tidak dicentang dilewati.</p>
        <ul className="max-h-72 overflow-y-auto">{pv.doubles.map(({ ev, like }) => { const t = ev.payload as Tx; return <li key={ev.event_id}><label className="flex min-h-12 items-center gap-3 py-1"><input type="checkbox" className="h-6 w-6 shrink-0 accent-[var(--ai)]" checked={keep.has(ev.event_id)} onChange={() => setKeep((o) => { const n = new Set(o); if (!n.delete(ev.event_id)) n.add(ev.event_id); return n })} /><span className="min-w-0 text-[15px]"><span className="block truncate">{shortDate(t.date)}, {t.merchant || t.category}, {money(t.amount, t.currency)}</span><span className="block truncate text-[13px] text-ink2">Mirip dengan {like[0].merchant || like[0].category}</span></span></label></li> })}</ul></fieldset>}
      {pv.changed.length > 0 && <Toggle label={`Perbarui ${pv.changed.length} yang isinya berubah`} hint="Isi di Life OS diganti dengan isi berkas ini." checked={update} onChange={setUpdate} />}
      {exact > 0 && <Toggle label={`Sekalian sahkan ${exact} transaksi`} hint="Kalau tidak, transaksinya masuk sebagai usulan dan belum dihitung. Perkiraan selalu menunggu." checked={confirm} onChange={setConfirm} />}
      {error && <p role="alert" className="mb-3 font-bold">{error}</p>}
      <div className="mt-4 flex flex-wrap gap-3">{total || pv.doubles.length ? <Btn disabled={busy} onClick={() => void apply()}>{busy ? 'Memasukkan' : total ? `Masukkan ${total} catatan` : 'Lewati semuanya'}</Btn> : <p className="w-full font-bold">Tidak ada yang baru di berkas ini.</p>}<Btn tone="line" disabled={busy} onClick={onClose}>{total ? 'Batal' : 'Tutup'}</Btn></div>
    </>}
  </Sheet>
}
export function PlayerSheet({ players, onPick, onClose }: { players: [string, number][]; onPick: (id: string) => void; onClose: () => void }) {
  const [id, setId] = useState(''), found = players.find(([p]) => p === id.trim())
  return <Sheet open onClose={onClose} title="Yang mana kamu?">
    <p className="mb-4">Berkas ini memuat {players.length} pemain. Masukkan user_id kamu supaya belajar orang lain tidak ikut tercatat.</p>
    <form onSubmit={(e) => { e.preventDefault(); if (found) onPick(found[0]) }}>
      <label className="mb-1 block text-[14px] font-bold text-ink2" htmlFor="pemain">user_id</label><input id="pemain" autoFocus autoComplete="off" value={id} onChange={(e) => setId(e.target.value)} className="mb-3 min-h-11 w-full border-b-2 border-line bg-transparent text-base focus:border-ink focus:outline-none" />
      <p className="mb-4 text-[14px] text-ink2">{found ? `${found[1]} aktivitas ditemukan.` : id.trim() ? 'Id ini tidak ada di berkas.' : 'Ada di profil akunmu di dasbor Supabase, bagian Authentication.'}</p>
      <Btn type="submit" disabled={!found}>Pakai id ini</Btn>
    </form>
  </Sheet>
}
