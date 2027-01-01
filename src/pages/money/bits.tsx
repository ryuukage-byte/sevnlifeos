import { useState, type ReactNode } from 'react'
import { NavLink, useSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import type { Currency, DomainId } from '@/lib/types'
import { all, getSettings } from '@/lib/db'
import { monthName, monthOf, today } from '@/lib/dates'
import { dismissedDoubles } from '@/lib/finance/store'
import { nextMonth, possibleDoubles, prevMonth } from '@/lib/finance'

/** Navigasi dalam halaman: teks bergaris bawah. */
export const SubNav = ({ items, label }: { items: [to: string, text: string][]; label: string }) => (
  <nav aria-label={label} className="-mt-3 mb-6 flex flex-wrap gap-x-5 border-b border-line">
    {items.map(([to, text], i) => <NavLink key={to} to={to} end={i === 0} className={({ isActive }) => `-mb-px grid min-h-11 place-items-center border-b-4 text-[15px] ${isActive ? 'border-ink font-bold' : 'border-transparent text-ink2'}`}>{text}</NavLink>)}
  </nav>
)
export function Stepper({ label, onPrev, onNext, nextDisabled }: { label: string; onPrev: () => void; onNext: () => void; nextDisabled?: boolean }) {
  const b = 'grid h-11 w-11 shrink-0 place-items-center text-2xl'
  return <div className="mb-3 flex items-center justify-between gap-2"><button className={`${b} -ml-3`} aria-label="Sebelumnya" onClick={onPrev}>‹</button><h2 className="text-center" aria-live="polite">{label}</h2><button className={`${b} -mr-3`} aria-label="Berikutnya" disabled={nextDisabled} onClick={onNext}>›</button></div>
}
/** Bulan yang sedang dilihat, disimpan di alamat supaya tombol kembali bekerja. */
export function useMonth() {
  const [sp, setSp] = useSearchParams(), q = sp.get('bulan') ?? '', now = monthOf(today()), month = /^\d{4}-(0[1-9]|1[0-2])$/.test(q) ? q : now
  const go = (m: string) => setSp(m === now ? {} : { bulan: m }, { replace: true })
  return { month, nav: <Stepper label={monthName(month)} onPrev={() => go(prevMonth(month))} onNext={() => go(nextMonth(month))} /> }
}
/**
 * Potongan kain sepanjang nilainya. `value` tercelup; `ghost` = jahitan pembanding di belakangnya;
 * `over` = tambalan yang keluar dari tepi kain.
 */
export function Strip({ value, max, ghost, over = 0, d = 'finance', h = 'h-9', label }: { value: number; max: number; ghost?: number; over?: number; d?: DomainId; h?: string; label: string }) {
  const pc = (n: number) => `${max > 0 ? Math.min(100, (n / max) * 100) : 0}%`
  return <div className={`relative ${h} ${over ? 'mr-[18%]' : ''}`} role="img" aria-label={label}>
    <div className="bolt absolute inset-0" />
    {!!ghost && <i className="cl absolute inset-y-0 left-0" data-domain={d} data-status="planned" style={{ width: pc(ghost) }} />}
    {value > 0 && <i className={`cl absolute left-0 ${ghost ? 'inset-y-[7px]' : 'inset-y-0'}`} data-domain={d} data-status="done" style={{ width: pc(value), minWidth: 3 }} />}
    {over > 0 && <i className="cl absolute -bottom-1.5 -top-1 left-[97%] rotate-[1.5deg]" data-domain={d} data-status="unplanned" style={{ width: `${Math.min(20, Math.max(7, (over / max) * 100))}%` }} />}
  </div>
}
export function Choice<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return <fieldset className="mb-4"><legend className="sr-only">{label}</legend><div className="grid auto-cols-fr grid-flow-col border-2 border-ink">{options.map(([v, t]) => <button type="button" key={v} aria-pressed={v === value} onClick={() => onChange(v)} className={`min-h-11 text-[15px] font-bold ${v === value ? 'bg-ink text-ground' : ''}`}>{t}</button>)}</div></fieldset>
}
/** Tombol yang membuka pemilih berkas. */
export function FileBtn({ children, accept, onFile, solid }: { children: ReactNode; accept: string; onFile: (f: File) => void; solid?: boolean }) {
  return <label className={`inline-grid min-h-11 cursor-pointer place-items-center border-2 border-ink px-5 text-[15px] font-bold focus-within:outline-3 focus-within:outline-offset-2 ${solid ? 'bg-ink text-ground' : ''}`}>{children}<input type="file" accept={accept} className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onFile(f) }} /></label>
}
export function useMoney() {
  return useLiveQuery(async () => {
    const [txs, accounts, items, budgets, savings, receipts, settings, dismissed] = await Promise.all([all('transactions'), all('accounts'), all('transaction_items'), all('budgets'), all('savings'), all('receipts'), getSettings(), dismissedDoubles()])
    return { txs: txs.filter((t) => t.verification !== 'rejected').sort((a, b) => b.date.localeCompare(a.date) || b.created_at.localeCompare(a.created_at)), accounts, items, budgets, savings, receipts, cur: settings.base_currency as Currency, doubles: possibleDoubles(txs, dismissed) }
  })
}
export type MoneyData = NonNullable<ReturnType<typeof useMoney>>
/** Jalankan satu aksi async tanpa bisa ditekan dua kali. */
export function useBusy() {
  const [busy, set] = useState(false)
  return [busy, async (f: () => Promise<unknown>) => { if (busy) return; set(true); try { await f() } finally { set(false) } }] as const
}
