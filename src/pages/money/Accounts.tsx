import { useState } from 'react'
import type { Account, Currency, SavingsGoal } from '@/lib/types'
import { add, patch, remove, restore } from '@/lib/db'
import { fullDate, today } from '@/lib/dates'
import { money } from '@/lib/domains'
import { balances, CURRENCIES, monthlyNeeded, parseAmount, totalPerCurrency } from '@/lib/finance'
import { Btn, Empty, Field, Section, Select, Sheet, useToast } from '@/ui'
import { Strip, type MoneyData } from './bits'

export function Accounts({ m, onTransfer }: { m: MoneyData; onTransfer: () => void }) {
  const [acc, setAcc] = useState<Account | 'new' | null>(null), [goal, setGoal] = useState<SavingsGoal | 'new' | null>(null)
  const bs = balances(m.accounts, m.txs), totals = totalPerCurrency(bs)
  return <>
    <Section title="Rekening" aside={<Btn tone="text" className="-my-2" onClick={() => setAcc('new')}>Tambah</Btn>}>
      {bs.length ? <>
        <ul>{bs.map(({ account: a, balance, foreign, pending }) => <li key={a.id} className="border-b border-line"><button className="flex min-h-14 w-full items-baseline justify-between gap-3 py-3 text-left" onClick={() => setAcc(a)}><span><span className="block font-medium">{a.name}</span>{(foreign > 0 || pending > 0) && <span className="text-[13px] text-ink2">{pending > 0 && `${pending} menunggu disahkan, belum dihitung. `}{foreign > 0 && `${foreign} transaksi bukan ${a.currency}, tidak dihitung.`}</span>}</span><b className="shrink-0">{money(balance, a.currency)}</b></button></li>)}</ul>
        <p className="mt-3">Jumlahnya {totals.map(([c, n]) => money(n, c)).join(' dan ')}.{totals.length > 1 ? ' Mata uang yang berbeda tidak dijumlahkan.' : ''}</p>
        {bs.length > 1 && <div className="mt-4"><Btn tone="line" onClick={onTransfer}>Pindahkan uang</Btn></div>}
      </> : <Empty action={<Btn onClick={() => setAcc('new')}>Tambah rekening</Btn>}>Tambahkan dompet atau rekening beserta saldonya sekarang. Setelah itu saldonya mengikuti catatanmu.</Empty>}
    </Section>
    <Section title="Tabungan" aside={<Btn tone="text" className="-my-2" onClick={() => setGoal('new')}>Tambah</Btn>}>
      {m.savings.length ? <ul>{m.savings.map((g) => { const need = monthlyNeeded(g, today()), full = g.saved_amount >= g.target_amount; return <li key={g.id} className="mb-3"><button className="block w-full py-2 text-left" onClick={() => setGoal(g)}>
        <span className="mb-1.5 flex items-baseline justify-between gap-3"><b>{g.title}</b><span>{full ? 'tercapai' : `kurang ${money(g.target_amount - g.saved_amount, g.currency)}`}</span></span>
        <Strip value={g.saved_amount} max={g.target_amount} h="h-14" label={`Terkumpul ${money(g.saved_amount, g.currency)} dari ${money(g.target_amount, g.currency)}`} />
        <span className="mt-1.5 block text-[14px] text-ink2">Terkumpul {money(g.saved_amount, g.currency)} dari {money(g.target_amount, g.currency)}.{g.target_date ? ` Batas ${fullDate(g.target_date)}${need ? `, perlu ${money(need, g.currency)} per bulan` : ''}.` : ''}</span>
      </button></li> })}</ul> : <Empty action={<Btn onClick={() => setGoal('new')}>Buat tabungan</Btn>}>Pilih satu hal yang ingin kamu kumpulkan uangnya. Kainnya tercelup setiap kali kamu menambah simpanan.</Empty>}
    </Section>
    {acc && <AccountSheet key={acc === 'new' ? 'new' : acc.id} a={acc === 'new' ? null : acc} m={m} balance={acc === 'new' ? null : bs.find((b) => b.account.id === acc.id)?.balance ?? 0} onClose={() => setAcc(null)} />}
    {goal && <GoalSheet key={goal === 'new' ? 'new' : goal.id} g={goal === 'new' ? null : goal} m={m} onClose={() => setGoal(null)} />}
  </>
}
const signed = (s: string, c: Currency) => { const n = parseAmount(s, c); return n === null ? null : /^\s*[-−]/.test(s) ? -n : n }
function AccountSheet({ a, balance, m, onClose }: { a: Account | null; balance: number | null; m: MoneyData; onClose: () => void }) {
  const toast = useToast(), [name, setName] = useState(a?.name ?? ''), [cur, setCur] = useState<Currency>(a?.currency ?? m.cur), [open, setOpen] = useState(a ? String(a.opening_balance) : '')
  const used = a ? m.txs.filter((t) => t.account_id === a.id || t.to_account_id === a.id).length : 0, n = open.trim() ? signed(open, cur) : 0
  return <Sheet open onClose={onClose} title={a ? a.name : 'Rekening baru'}>
    {a && <p className="mb-4">Saldo sekarang <b>{money(balance!, a.currency)}</b>, dari saldo awal dan {used} catatan.</p>}
    <form onSubmit={async (e) => { e.preventDefault(); if (!name.trim() || n === null) return; const row = { name: name.trim(), currency: cur, opening_balance: n }; if (a) await patch('accounts', a.id, row); else await add('accounts', row); toast(`${row.name} disimpan`); onClose() }}>
      <Field label="Nama" required autoFocus={!a} value={name} onChange={(e) => setName(e.target.value)} placeholder="Misalnya: Dompet, Yucho" />
      <div className="grid grid-cols-[1fr_6rem] gap-4"><Field label="Saldo awal" value={open} onChange={(e) => setOpen(e.target.value)} placeholder="0" hint={a ? 'Saldo sebelum catatan pertama di rekening ini.' : 'Saldo sekarang, sebelum kamu mulai mencatat.'} /><Select label="Mata uang" value={cur} disabled={used > 0} onChange={(e) => setCur(e.target.value as Currency)}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</Select></div>
      <div className="flex justify-between gap-3"><Btn type="submit" disabled={!name.trim() || n === null}>Simpan rekening</Btn>{a && <Btn tone="text" className="text-hanko" onClick={async () => { await remove('accounts', a.id); toast(`${a.name} dihapus, catatannya tetap ada`, () => void restore('accounts', a.id)); onClose() }}>Hapus</Btn>}</div>
    </form>
  </Sheet>
}
function GoalSheet({ g, m, onClose }: { g: SavingsGoal | null; m: MoneyData; onClose: () => void }) {
  const toast = useToast(), [title, setTitle] = useState(g?.title ?? ''), [target, setTarget] = useState(g ? String(g.target_amount) : ''), [saved, setSaved] = useState(g ? String(g.saved_amount) : ''), [date, setDate] = useState(g?.target_date ?? ''), [cur, setCur] = useState<Currency>(g?.currency ?? m.cur), [more, setMore] = useState('')
  const t = parseAmount(target, cur), s = saved.trim() ? parseAmount(saved, cur) : 0, plus = parseAmount(more, cur)
  const shift = async (sign: 1 | -1) => { if (!g || !plus) return; const before = g.saved_amount; await patch('savings', g.id, { saved_amount: Math.max(0, before + sign * plus) }); toast(`Simpanan ${g.title} ${sign > 0 ? 'bertambah' : 'berkurang'} ${money(plus, cur)}`, () => void patch('savings', g.id, { saved_amount: before })); onClose() }
  return <Sheet open onClose={onClose} title={g ? g.title : 'Tabungan baru'}>
    {g && <div className="mb-6 border-b border-line pb-5"><Field label={`Jumlah, ${cur}`} inputMode="decimal" autoFocus value={more} onChange={(e) => setMore(e.target.value)} hint="Ini hanya mengubah catatan tabungan. Kalau uangnya berpindah rekening, catat juga lewat Pindahkan uang." /><div className="flex flex-wrap gap-3"><Btn disabled={!plus} onClick={() => void shift(1)}>Tambah simpanan</Btn><Btn tone="line" disabled={!plus} onClick={() => void shift(-1)}>Ambil</Btn></div></div>}
    <form onSubmit={async (e) => { e.preventDefault(); if (!title.trim() || !t || s === null) return; const row = { title: title.trim(), target_amount: t, saved_amount: s, currency: cur, target_date: date || null, goal_id: g?.goal_id ?? null }; if (g) await patch('savings', g.id, row); else await add('savings', row); toast(`${row.title} disimpan`); onClose() }}>
      <Field label="Untuk apa" required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Misalnya: tiket pulang" />
      <div className="grid grid-cols-[1fr_6rem] gap-4"><Field label="Target" inputMode="decimal" required value={target} onChange={(e) => setTarget(e.target.value)} /><Select label="Mata uang" value={cur} disabled={!!g} onChange={(e) => setCur(e.target.value as Currency)}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</Select></div>
      <div className="grid grid-cols-2 gap-4"><Field label="Sudah terkumpul" inputMode="decimal" value={saved} onChange={(e) => setSaved(e.target.value)} placeholder="0" /><Field label="Batas waktu" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
      <div className="flex justify-between gap-3"><Btn type="submit" tone={g ? 'line' : 'solid'} disabled={!title.trim() || !t}>Simpan tabungan</Btn>{g && <Btn tone="text" className="text-hanko" onClick={async () => { await remove('savings', g.id); toast(`${g.title} dihapus`, () => void restore('savings', g.id)); onClose() }}>Hapus</Btn>}</div>
    </form>
  </Sheet>
}
