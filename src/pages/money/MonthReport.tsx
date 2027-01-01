import { monthName, shortDate, today } from '@/lib/dates'
import { money } from '@/lib/domains'
import type { Currency } from '@/lib/types'
import { comparePeriods, counted, report } from '@/lib/finance'
import { Section } from '@/ui'
import { Strip, useMonth, type MoneyData } from './bits'

const change = (now: number, before: number, cur: Currency) => now === before ? (now ? 'sama seperti bulan lalu' : '') : `${money(Math.abs(now - before), cur)} ${now > before ? 'lebih banyak' : 'lebih sedikit'}`
export function MonthReport({ m }: { m: MoneyData }) {
  const { month, nav } = useMonth(), c = comparePeriods(month, today())
  const now = report(m.txs, c.from, c.to), before = report(m.txs, c.prevFrom, c.prevTo)
  const currencies = [...new Set([...now.currencies, ...before.currencies].map((x) => x.currency))]
  const against = `${monthName(c.prev)}${c.partial ? ` sampai ${shortDate(c.prevTo)}` : ''}`
  // Kalau pencatatan baru mulai di tengah bulan pembanding, selisihnya tidak adil: bulannya ditampilkan, selisihnya tidak.
  const first = m.txs.filter(counted).at(-1)?.date, fair = !!first && first <= c.prevFrom.slice(0, 8) + '03'
  return <>
    {nav}
    {!fair && first && first <= c.prevTo && <p className="mb-6 text-center text-ink2">Catatan pertamamu baru {shortDate(first)}, jadi selisih dengan {monthName(c.prev)} belum bisa dibaca.</p>}
    {c.partial && fair && <p className="mb-6 text-center text-ink2">Bulan ini baru sampai {shortDate(c.to)}, jadi dibandingkan dengan {against}.</p>}
    {!currencies.length && <p className="text-ink2">Tidak ada uang yang tercatat di bulan ini maupun bulan sebelumnya.</p>}
    {currencies.map((cur) => {
      const a = now.currencies.find((x) => x.currency === cur) ?? { income: 0, expense: 0, spentBy: [], earnedBy: [] }, b = before.currencies.find((x) => x.currency === cur) ?? { income: 0, expense: 0, spentBy: [], earnedBy: [] }
      const flow = Math.max(a.income, a.expense, b.income, b.expense), left = a.income - a.expense
      const line = (label: string, v: number, g: number, max: number) => <li key={label} className="mb-4"><div className="mb-1 flex flex-wrap items-baseline justify-between gap-x-3"><span className="font-bold">{label}</span><span><b>{money(v, cur)}</b> <span className="text-[14px] text-ink2">{fair ? change(v, g, cur) : ''}</span></span></div><Strip value={v} ghost={g} max={max} label={`${label} ${money(v, cur)}, bulan lalu ${money(g, cur)}`} /></li>
      const cats = (x: [string, number][], y: [string, number][]) => [...new Set([...x, ...y].map(([k]) => k))].map((k) => [k, x.find(([n]) => n === k)?.[1] ?? 0, y.find(([n]) => n === k)?.[1] ?? 0] as const).sort((p, q) => q[1] - p[1] || q[2] - p[2])
      const out = cats(a.spentBy, b.spentBy), top = Math.max(1, ...out.flatMap(([, x, y]) => [x, y])), inc = cats(a.earnedBy, b.earnedBy), topIn = Math.max(1, ...inc.flatMap(([, x, y]) => [x, y]))
      return <div key={cur}>
        <Section title={currencies.length > 1 ? `Masuk dan keluar, ${cur}` : 'Masuk dan keluar'}>
          <p className="mb-4">{a.income || a.expense ? left >= 0 ? `Tersisa ${money(left, cur)} dari yang masuk.` : `Keluar ${money(-left, cur)} lebih banyak daripada yang masuk.` : 'Bulan ini belum ada catatan.'}</p>
          <ul>{line('Masuk', a.income, b.income, flow)}{line('Keluar', a.expense, b.expense, flow)}</ul>
        </Section>
        {out.length > 0 && <Section title="Ke mana uangnya"><ul>{out.map(([k, x, y]) => line(k, x, y, top))}</ul></Section>}
        {inc.length > 1 && <Section title="Dari mana uangnya"><ul>{inc.map(([k, x, y]) => line(k, x, y, topIn))}</ul></Section>}
      </div>
    })}
    {currencies.length > 0 && <ul className="mb-6 flex flex-wrap gap-x-6 gap-y-2 text-[14px] text-ink2" aria-label="Cara membaca"><li className="flex items-center gap-2"><i className="cl h-5 w-8" data-domain="finance" data-status="done" />{monthName(month)}</li><li className="flex items-center gap-2"><i className="cl cl-sm h-5 w-8" data-domain="finance" data-status="planned" />{against}</li></ul>}
    <p className="text-[14px] text-ink2">Pindah antar rekening tidak dihitung.{now.pending ? ` ${now.pending} transaksi menunggu disahkan dan belum masuk hitungan.` : ''}{now.estimated ? ` ${now.estimated} di antaranya berasal dari perkiraan yang sudah kamu sahkan.` : ''}{currencies.length > 1 ? ' Tiap mata uang dihitung sendiri, tanpa konversi.' : ''}</p>
  </>
}
