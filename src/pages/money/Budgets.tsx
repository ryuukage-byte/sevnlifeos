import { useState } from 'react'
import type { Budget, Currency } from '@/lib/types'
import { add, patch, remove, restore } from '@/lib/db'
import { monthName } from '@/lib/dates'
import { CATEGORIES, money } from '@/lib/domains'
import { ALL_SPENDING, budgetUse, CURRENCIES, parseAmount, prevMonth } from '@/lib/finance'
import { Btn, Empty, Field, Select, Sheet, useToast } from '@/ui'
import { Strip, useBusy, useMonth, type MoneyData } from './bits'

export function Budgets({ m }: { m: MoneyData }) {
  const { month, nav } = useMonth(), toast = useToast(), [edit, setEdit] = useState<Budget | 'new' | null>(null), [busy, run] = useBusy()
  const use = budgetUse(m.budgets, m.txs, month), last = m.budgets.filter((b) => b.month === prevMonth(month) && !use.some((u) => u.budget.category === b.category && u.budget.currency === b.currency))
  const copy = last.length > 0 && <Btn tone="line" disabled={busy} onClick={() => void run(async () => {
    const rows: Budget[] = []; for (const b of last) rows.push(await add('budgets', { month, category: b.category, amount: b.amount, currency: b.currency }))
    toast(`${rows.length} anggaran disalin`, () => { for (const r of rows) void remove('budgets', r.id) })
  })}>Salin dari {monthName(prevMonth(month))}</Btn>
  return <>
    {nav}
    {use.length ? <ul>{use.map(({ budget: b, spent, left, over }) => <li key={b.id} className="mb-3">
      <button className="block w-full py-2 text-left" onClick={() => setEdit(b)}>
        <span className="mb-1.5 flex items-baseline justify-between gap-3"><b>{b.category === ALL_SPENDING ? 'Semua pengeluaran' : b.category}</b><span>{over ? <b>lewat {money(over, b.currency)}</b> : `sisa ${money(left, b.currency)}`}</span></span>
        <Strip value={Math.min(spent, b.amount)} over={over} max={b.amount} h="h-12" label={`Terpakai ${money(spent, b.currency)} dari ${money(b.amount, b.currency)}`} />
        <span className="mt-1.5 block text-[14px] text-ink2">Terpakai {money(spent, b.currency)} dari {money(b.amount, b.currency)}</span>
      </button></li>)}</ul>
      : <Empty action={<div className="flex flex-wrap gap-3"><Btn onClick={() => setEdit('new')}>Buat anggaran</Btn>{copy}</div>}>Anggaran adalah selembar kain yang terpakai sedikit demi sedikit. Kalau kainnya habis, sisanya menjadi tambalan di luar tepi.</Empty>}
    {use.length > 0 && <div className="mt-6 flex flex-wrap gap-3"><Btn tone="line" onClick={() => setEdit('new')}>Tambah anggaran</Btn>{copy}</div>}
    {edit && <BudgetSheet key={edit === 'new' ? 'new' : edit.id} b={edit === 'new' ? null : edit} month={month} m={m} onClose={() => setEdit(null)} />}
  </>
}
function BudgetSheet({ b, month, m, onClose }: { b: Budget | null; month: string; m: MoneyData; onClose: () => void }) {
  const toast = useToast(), [cur, setCur] = useState<Currency>(b?.currency ?? m.cur), [amount, setAmount] = useState(b ? String(b.amount) : '')
  const taken = (c: string) => m.budgets.some((x) => x.month === month && x.category === c && x.currency === cur && x.id !== b?.id)
  const free = [...CATEGORIES, ALL_SPENDING].filter((c) => !taken(c)), [cat, setCat] = useState(b?.category ?? free[0] ?? '')
  const category = b?.category ?? (taken(cat) ? free[0] : cat), n = parseAmount(amount, cur)
  return <Sheet open onClose={onClose} title={b ? `Anggaran ${b.category}` : `Anggaran ${monthName(month)}`}>
    <form onSubmit={async (e) => { e.preventDefault(); if (!n || !category) return; if (b) await patch('budgets', b.id, { amount: n }); else await add('budgets', { month, category, amount: n, currency: cur }); toast('Anggaran disimpan'); onClose() }}>
      {!b && <Select label="Kategori" value={category} onChange={(e) => setCat(e.target.value)}>{free.map((c) => <option key={c} value={c}>{c === ALL_SPENDING ? 'Semua pengeluaran' : c}</option>)}</Select>}
      <div className="grid grid-cols-[1fr_6rem] gap-4"><Field label="Batas sebulan" inputMode="decimal" autoFocus required value={amount} onChange={(e) => setAmount(e.target.value)} /><Select label="Mata uang" value={cur} disabled={!!b} onChange={(e) => setCur(e.target.value as Currency)}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</Select></div>
      <div className="flex justify-between gap-3"><Btn type="submit" disabled={!n || !category}>Simpan anggaran</Btn>{b && <Btn tone="text" className="text-hanko" onClick={async () => { await remove('budgets', b.id); toast('Anggaran dihapus', () => void restore('budgets', b.id)); onClose() }}>Hapus</Btn>}</div>
    </form>
  </Sheet>
}
