/** Hitungan uang. Semua fungsi murni; hanya 'verified' yang dihitung, dan mata uang tidak pernah dicampur. */
import { addDays, monthEnd, monthOf } from '../dates'
import type { Account, Budget, Currency, SavingsGoal, Transaction } from '../types'

export const CURRENCIES: Currency[] = ['JPY', 'IDR', 'USD']
/** Kategori khusus untuk anggaran yang mencakup semua pengeluaran. */
export const ALL_SPENDING = 'Semua'
export const counted = (t: { verification: string }) => t.verification === 'verified'
export type ByCurrency = Partial<Record<Currency, number>>
const plus = (m: ByCurrency, c: Currency, n: number) => { m[c] = (m[c] ?? 0) + n }

/** "1.250", "1,250", "¥1 250" → 1250; "15rb" → 15000; "1,5 jt" → 1500000. Di USD, pemisah terakhir dengan 1–2 angka di belakangnya dibaca sebagai sen. */
export function parseAmount(s: string, c: Currency): number | null {
  const t = s.replace(/[^\d.,]/g, '')
  if (!/\d/.test(t)) return null
  const big = /\d\s*(rb|ribu|k|jt|juta)(?!\p{L})/iu.exec(s)
  if (big) {
    const d = /^(.*)[.,](\d{1,2})$/.exec(t), n = Number(`${(d ? d[1] : t).replace(/[.,]/g, '') || '0'}.${d ? d[2] : '0'}`)
    return Number.isFinite(n) ? Math.round(n * (/^j/i.test(big[1]) ? 1e6 : 1e3) * 100) / 100 : null
  }
  // Yen dan rupiah tidak memakai pecahan: "1.250" selalu seribu dua ratus lima puluh, "1.250,00" membuang ekornya.
  const dec = /^(.*)[.,](\d{1,2})$/.exec(t)
  const whole = (dec ? dec[1] : t).replace(/[.,]/g, '') || '0'
  const n = Number(whole) + (dec && c === 'USD' ? Number(dec[2].padEnd(2, '0')) / 100 : 0)
  return Number.isFinite(n) ? n : null
}

// ---------- saldo ----------
export interface Balance { account: Account; balance: number; /** transaksi sah dengan mata uang lain: tidak bisa dijumlahkan */ foreign: number; pending: number }
export function balances(accounts: Account[], txs: Transaction[]): Balance[] {
  return accounts.map((account) => {
    const r: Balance = { account, balance: account.opening_balance, foreign: 0, pending: 0 }
    for (const t of txs) {
      if (t.account_id !== account.id && t.to_account_id !== account.id) continue
      if (!counted(t)) { if (t.verification === 'pending') r.pending++; continue }
      if (t.currency !== account.currency) { r.foreign++; continue }
      if (t.account_id === account.id) r.balance += t.kind === 'income' ? t.amount : -t.amount
      if (t.to_account_id === account.id && t.kind === 'transfer') r.balance += t.amount
    }
    return r
  })
}
export function totalPerCurrency(bs: Balance[]): [Currency, number][] {
  const m: ByCurrency = {}
  for (const b of bs) plus(m, b.account.currency, b.balance)
  return CURRENCIES.filter((c) => c in m).map((c) => [c, m[c]!])
}

// ---------- laporan ----------
export interface CurrencyReport { currency: Currency; income: number; expense: number; spentBy: [category: string, amount: number][]; earnedBy: [category: string, amount: number][]; count: number }
export interface Report { currencies: CurrencyReport[]; pending: number; estimated: number }
/** Ringkasan rentang tanggal, dipisah per mata uang. Pindah antar rekening bukan pemasukan maupun pengeluaran. */
export function report(txs: Transaction[], from: string, to: string): Report {
  const inRange = txs.filter((t) => t.date >= from && t.date <= to)
  const ok = inRange.filter(counted)
  const group = (rows: Transaction[]) => { const m = new Map<string, number>(); for (const t of rows) m.set(t.category, (m.get(t.category) ?? 0) + t.amount); return [...m].sort((a, b) => b[1] - a[1]) }
  const currencies = CURRENCIES.filter((c) => ok.some((t) => t.currency === c && t.kind !== 'transfer')).map((currency) => {
    const mine = ok.filter((t) => t.currency === currency), out = mine.filter((t) => t.kind === 'expense'), inc = mine.filter((t) => t.kind === 'income')
    return { currency, income: sum(inc), expense: sum(out), spentBy: group(out), earnedBy: group(inc), count: out.length + inc.length }
  })
  return { currencies, pending: inRange.filter((t) => t.verification === 'pending').length, estimated: ok.filter((t) => t.origin === 'estimate').length }
}
const sum = (r: { amount: number }[]) => r.reduce((n, t) => n + t.amount, 0)
export const prevMonth = (m: string) => monthOf(addDays(m + '-01', -1))
export const nextMonth = (m: string) => monthOf(addDays(monthEnd(m), 1))
/** Bulan berjalan dibandingkan dengan bulan lalu SAMPAI TANGGAL YANG SAMA, supaya adil. */
export function comparePeriods(month: string, today: string) {
  const prev = prevMonth(month), partial = month === monthOf(today) && today < monthEnd(month)
  const day = today.slice(8), prevEnd = monthEnd(prev)
  return { partial, from: month + '-01', to: partial ? today : monthEnd(month), prevFrom: prev + '-01', prevTo: partial && `${prev}-${day}` < prevEnd ? `${prev}-${day}` : prevEnd, prev }
}
export const spendPerDay = (txs: Transaction[], days: string[], c: Currency) => {
  const m = new Map(days.map((d) => [d, 0]))
  for (const t of txs) if (counted(t) && t.kind === 'expense' && t.currency === c && m.has(t.date)) m.set(t.date, m.get(t.date)! + t.amount)
  return [...m.values()]
}

// ---------- anggaran dan tabungan ----------
export interface BudgetUse { budget: Budget; spent: number; left: number; over: number; ratio: number }
export function budgetUse(budgets: Budget[], txs: Transaction[], month: string): BudgetUse[] {
  return budgets.filter((b) => b.month === month).map((budget) => {
    const spent = sum(txs.filter((t) => counted(t) && t.kind === 'expense' && monthOf(t.date) === month && t.currency === budget.currency && (budget.category === ALL_SPENDING || t.category === budget.category)))
    return { budget, spent, left: Math.max(0, budget.amount - spent), over: Math.max(0, spent - budget.amount), ratio: budget.amount > 0 ? spent / budget.amount : 0 }
  }).sort((a, b) => Number(b.budget.category === ALL_SPENDING) - Number(a.budget.category === ALL_SPENDING) || b.ratio - a.ratio)
}
/** Simpanan per bulan yang dibutuhkan; null bila tak ada tenggat, sudah tercapai, atau sudah lewat. */
export function monthlyNeeded(g: SavingsGoal, today: string): number | null {
  const left = g.target_amount - g.saved_amount
  if (!g.target_date || left <= 0 || g.target_date <= today) return null
  const [y, m] = today.split('-').map(Number), [ty, tm] = g.target_date.split('-').map(Number)
  return Math.ceil(left / Math.max(1, (ty - y) * 12 + tm - m))
}

// ---------- saring dan dobel ----------
export interface TxFilter { q?: string; category?: string; account?: string; origin?: string; verification?: string; day?: string }
export function filterTx(txs: Transaction[], f: TxFilter) {
  const q = f.q?.trim().toLowerCase(), digits = q?.replace(/[.,¥$\s]/g, '')
  return txs.filter((t) =>
    (!q || `${t.merchant} ${t.note} ${t.category}`.toLowerCase().includes(q) || (!!digits && /^\d+$/.test(digits) && String(t.amount).includes(digits)))
    && (!f.category || t.category === f.category) && (!f.account || t.account_id === f.account || t.to_account_id === f.account)
    && (!f.origin || t.origin === f.origin) && (!f.verification || t.verification === f.verification) && (!f.day || t.date === f.day))
}
const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
const sameShop = (a: string, b: string) => { const x = norm(a), y = norm(b); return !x || !y || x.includes(y) || y.includes(x) }
export const groupKey = (ids: string[]) => [...ids].sort().join('|')
/** Kelompok transaksi yang mungkin tercatat dua kali. `dismissed` = groupKey yang sudah dijawab "memang beda". */
export function possibleDoubles(txs: Transaction[], dismissed: ReadonlySet<string> = new Set()): Transaction[][] {
  const byKey = new Map<string, Transaction[]>()
  for (const t of txs) if (t.verification !== 'rejected') byKey.set(t.dedupe_key, [...(byKey.get(t.dedupe_key) ?? []), t])
  const out: Transaction[][] = []
  for (const rows of byKey.values()) {
    const left = [...rows]
    while (left.length > 1) {
      const head = left.shift()!
      const mates = left.filter((t) => sameShop(t.merchant, head.merchant))
      for (const m of mates) left.splice(left.indexOf(m), 1)
      if (mates.length && !dismissed.has(groupKey([head, ...mates].map((t) => t.id)))) out.push([head, ...mates])
    }
  }
  return out.sort((a, b) => b[0].date.localeCompare(a[0].date))
}
