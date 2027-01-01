import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { patch } from '@/lib/db'
import { addDays, dur, hm, shortDate } from '@/lib/dates'
import { CATEGORIES, INCOME_CATEGORIES, INSIGHTS, money } from '@/lib/domains'
import { questionsFor } from '@/lib/journal/compile'
import { guessCategory, looksIncome } from '@/lib/journal/extract'
import { answer, approve, findTwins, reject, targetOf, unapprove, unreject, type InsightEdit, type MoneyChoice, type Twin } from '@/lib/journal/store'
import { parseAmount } from '@/lib/finance'
import type { Currency, DailyEntry, InsightKind, JournalInsight } from '@/lib/types'
import { Btn, Field, Hanko, OriginText, Scrap, Section, Select, Sheet, useToast } from '@/ui'

const amountText = (i: JournalInsight) => i.amount === null ? '' : i.currency ? money(i.amount, i.currency as Currency) : `${i.amount.toLocaleString('id-ID')}, yen atau rupiah?`

export function Insights({ insights, entries }: { insights: JournalInsight[]; entries: DailyEntry[] }) {
  const toast = useToast()
  const [open, setOpen] = useState<JournalInsight | null>(null), [fresh, setFresh] = useState(''), [showNo, setShowNo] = useState(false)
  const yes = insights.filter((i) => i.verification !== 'rejected').sort((a, b) => Number(a.verification === 'verified') - Number(b.verification === 'verified') || a.created_at.localeCompare(b.created_at))
  const no = insights.filter((i) => i.verification === 'rejected')
  const asks = entries.flatMap((e) => questionsFor(e, insights).map((q) => ({ e, q })))
  const wait = yes.filter((i) => i.verification === 'pending').length
  const stamped = (i: JournalInsight) => { setFresh(i.id); toast(`${i.title} disahkan`, () => void unapprove(i.id)) }
  const stamp = async (i: JournalInsight) => {
    if (i.verification === 'verified') { await unapprove(i.id); toast(`Pengesahan ${i.title} dibatalkan`); return }
    // Uang selalu lewat formulir. Yang lain langsung, kecuali ada yang kurang atau mirip catatan lain.
    if (i.kind === 'finance' || ((i.kind === 'sleep' || i.kind === 'learning') && !i.duration_min)) { setOpen(i); return }
    const r = await approve(i.id)
    if (r.status === 'approved') stamped(i); else if (r.status !== 'already') setOpen(i)
  }
  if (!yes.length && !no.length && !asks.length) return null
  return (
    <Section title="Yang terbaca" aside={<span className="text-[14px] text-ink2">{wait ? `${wait} menunggu cap darimu` : asks.length ? '' : 'Semua sudah dijawab'}</span>}>
      {asks.length > 0 && <ul className="mb-4">{asks.map(({ e, q }) => <li key={e.id + q.evidence} className="border-l-4 border-ink py-1 pl-4 not-last:mb-4"><p>{q.text}</p>
        <div className="-ml-1 flex flex-wrap gap-x-6">{q.options.map((o) => <Btn key={o.label} tone="text" onClick={() => void answer(e, o.draft, true)}>{o.label}</Btn>)}<Btn tone="text" onClick={() => void answer(e, q.options[0].draft, false)}>{q.options.length > 1 ? 'Jangan dicatat' : 'Tidak'}</Btn></div></li>)}</ul>}
      <ul>{yes.map((i) => <li key={i.id} className="flex items-start gap-3 border-b border-line py-3">
        <Scrap d={INSIGHTS[i.kind].domain} className="mt-1 h-7 w-9" />
        <div className="min-w-0 flex-1">
          <p className="font-bold leading-snug [overflow-wrap:anywhere]">{i.title}{i.amount !== null && <span className="font-medium">, {i.quantity === 'sekitar' ? 'sekitar ' : ''}{amountText(i)}</span>}{i.duration_min ? <span className="font-medium">, {dur(i.duration_min)}</span> : null}</p>
          {i.title !== i.evidence && <blockquote className="mt-0.5 font-serif text-[15px] text-ink2 [overflow-wrap:anywhere]">“{i.evidence}”</blockquote>}
          <p className="text-[13px] text-ink2">{INSIGHTS[i.kind].label}. <OriginText o={i.origin} v={i.verification} />{i.verification === 'verified' && i.linked_id && i.linked_id !== i.id ? '. Ditautkan ke catatan yang sudah ada' : ''}</p>
          {i.verification === 'pending' && <div className="-ml-1 flex gap-6"><Btn tone="text" onClick={() => setOpen(i)}>Ubah</Btn><Btn tone="text" onClick={async () => { await reject(i.id); toast(`${i.title} ditolak`, () => void unreject(i.id)) }}>Tolak</Btn></div>}
        </div>
        <Hanko v={i.verification} fresh={fresh === i.id} onClick={() => void stamp(i)} />
      </li>)}</ul>
      {no.length > 0 && <div className="mt-2"><Btn tone="text" onClick={() => setShowNo(!showNo)}>{showNo ? 'Sembunyikan yang ditolak' : `${no.length} ditolak`}</Btn>
        {showNo && <ul>{no.map((i) => <li key={i.id} className="flex items-center justify-between gap-4 text-ink2"><span className="min-w-0 truncate">{i.title}</span><Btn tone="text" onClick={() => void unreject(i.id)}>Kembalikan</Btn></li>)}</ul>}</div>}
      {open && <InsightSheet key={open.id} i={open} onClose={() => setOpen(null)} onDone={stamped} />}
    </Section>
  )
}

/** Menit. Nominal uang dibaca parseAmount, karena "15.000" adalah lima belas ribu. */
const num = (s: string) => { const n = Number(s.replace(',', '.')); return s.trim() && Number.isFinite(n) && n > 0 ? n : null }
function InsightSheet({ i, onClose, onDone }: { i: JournalInsight; onClose: () => void; onDone: (i: JournalInsight) => void }) {
  const toast = useToast()
  const yesterday = /kemarin|kemaren|semalam|昨日/i.test(i.evidence)
  const [kind, setKind] = useState<InsightKind>(i.kind), [title, setTitle] = useState(i.title), [amount, setAmount] = useState(i.amount === null ? '' : String(i.amount)), [currency, setCurrency] = useState(i.currency ?? ''), [len, setLen] = useState(i.duration_min ? String(i.duration_min) : '')
  const income = looksIncome(i.evidence)
  const [flow, setFlow] = useState<MoneyChoice['kind']>(income ? 'income' : 'expense'), [cat, setCat] = useState<string>(income ? (/gaji|給料/i.test(i.evidence) ? 'Gaji' : 'Lainnya') : guessCategory(i.evidence)), [merchant, setMerchant] = useState(''), [date, setDate] = useState(yesterday ? addDays(i.date, -1) : i.date)
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  const fin = kind === 'finance', timed = ['sleep', 'activity', 'learning', 'work', 'spiritual', 'social'].includes(kind)
  const edit: InsightEdit = { title: title.trim() || i.title, kind, amount: fin ? parseAmount(amount, (currency || 'USD') as Currency) || null : null, currency: fin ? ((currency || null) as Currency | null) : null, duration_min: timed ? num(len) && Math.round(num(len)!) : null }
  const pay: MoneyChoice | undefined = fin ? { kind: flow, category: cat, merchant, date } : undefined
  const probe = JSON.stringify([edit, pay])
  const twins = useLiveQuery(async (): Promise<Twin[]> => findTwins({ ...i, ...edit }, pay ?? null), [probe]) ?? []
  useEffect(() => setErr(''), [probe])
  const go = async (o: { link?: string; isNew?: boolean } = {}) => {
    if (busy) return
    setBusy(true)
    try { const r = await approve(i.id, { edit, money: pay, ...o }); if (r.status === 'approved') { onDone({ ...i, ...edit }); onClose() } else if (r.status === 'already') onClose(); else if (r.status === 'incomplete') setErr(r.need); else setErr('Ada catatan yang mirip. Pilih salah satu dulu.') }
    catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  }
  const t = targetOf({ kind, duration_min: edit.duration_min })
  const cats = flow === 'income' ? INCOME_CATEGORIES : CATEGORIES
  return (
    <Sheet open onClose={onClose} title={fin ? 'Catat uang ini?' : 'Sudah benar?'}>
      <blockquote className="mb-5 bg-paper px-4 py-3 font-serif text-[17px]">“{i.evidence}”</blockquote>
      {twins.length > 0 && <div className="mb-5 border-l-4 border-ink pl-4"><p className="font-bold">{fin ? 'Mungkin transaksi ini sudah tercatat' : 'Mungkin ini sudah tercatat'}</p>
        <ul>{twins.map((x) => <li key={x.row.id} className="py-2"><p className="mb-2">{twinText(x)}</p><Btn disabled={busy} onClick={() => void go({ link: x.row.id })}>{fin ? 'Ini transaksi yang sama' : 'Ini catatan yang sama'}</Btn></li>)}</ul>
        <Btn tone="line" disabled={busy} onClick={() => void go({ isNew: true })}>{fin ? 'Transaksi berbeda' : 'Catatan berbeda'}</Btn></div>}
      <form onSubmit={(e) => { e.preventDefault(); if (!twins.length) void go() }}>
        {fin && <div className="mb-4 grid grid-cols-2 gap-2" role="group" aria-label="Arah uang">{(['expense', 'income'] as const).map((k) => <button key={k} type="button" aria-pressed={flow === k} onClick={() => { setFlow(k); setCat(k === 'income' ? 'Lainnya' : guessCategory(i.evidence)) }} className={`min-h-11 border-2 border-ink font-bold ${flow === k ? 'bg-ink text-ground' : ''}`}>{k === 'expense' ? 'Uang keluar' : 'Uang masuk'}</button>)}</div>}
        <Field label="Catatan" value={title} onChange={(e) => setTitle(e.target.value)} />
        {fin && <><div className="grid grid-cols-2 gap-5"><Field label="Nominal" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d,.]/g, ''))} /><Select label="Mata uang" value={currency} onChange={(e) => setCurrency(e.target.value)}><option value="">Pilih</option><option value="JPY">Yen</option><option value="IDR">Rupiah</option><option value="USD">Dolar AS</option></Select></div>
          <div className="grid grid-cols-2 gap-5"><Select label="Kategori" value={cat} onChange={(e) => setCat(e.target.value)}>{cats.map((c) => <option key={c}>{c}</option>)}</Select><Field label="Tanggal" type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /></div>
          {yesterday && <p className="-mt-2 mb-4 text-[14px]">Ceritamu menyebut hari sebelumnya. Periksa tanggalnya.</p>}
          <Field label="Toko, kalau ingat" value={merchant} onChange={(e) => setMerchant(e.target.value)} /></>}
        {timed && <Field label="Lama, dalam menit" inputMode="numeric" value={len} onChange={(e) => setLen(e.target.value.replace(/[^\d]/g, ''))} hint={(kind === 'sleep' || kind === 'learning') && !t ? 'Tanpa lama, ini sah sebagai cerita saja dan tidak ikut dihitung di Progres.' : undefined} />}
        <Select label="Jenis" value={kind} onChange={(e) => setKind(e.target.value as InsightKind)}>{(Object.keys(INSIGHTS) as InsightKind[]).map((k) => <option key={k} value={k}>{INSIGHTS[k].label}</option>)}</Select>
        {err && <p role="alert" className="mb-4 font-bold">{err}</p>}
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          {!twins.length && <Btn type="submit" disabled={busy}>Sahkan</Btn>}
          <Btn tone="text" onClick={async () => { await patch('insights', i.id, edit); toast('Perubahan disimpan, belum disahkan'); onClose() }}>Simpan dulu</Btn>
        </div>
      </form>
    </Sheet>
  )
}
function twinText(x: Twin) {
  if (x.table === 'transactions') { const at = new Date(x.row.created_at); return `${x.row.merchant || x.row.note || x.row.category}, ${money(x.row.amount, x.row.currency)}, ${shortDate(x.row.date)}, dicatat pukul ${hm(at.getHours() * 60 + at.getMinutes())}` }
  if (x.table === 'health') return `${x.row.title}${x.row.duration_min ? `, ${dur(x.row.duration_min)}` : ''}, ${shortDate(x.row.date)}`
  return `${x.row.subject}, ${dur(x.row.duration_min)}${x.row.source_app === 'sevnquest' ? ' dari SevnQuest' : ''}`
}
