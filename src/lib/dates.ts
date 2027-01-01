export const DAY = 1440
const pad = (n: number) => String(n).padStart(2, '0')
export const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
export const parse = (s: string) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d) }
export const today = () => iso(new Date())
export const nowMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes() }
export const addDays = (s: string, n: number) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d) }
export const diffDays = (a: string, b: string) => Math.round((parse(b).getTime() - parse(a).getTime()) / 864e5)
export const weekday = (s: string) => parse(s).getDay()
/** Senin sebagai awal minggu. */
export const weekStart = (s: string) => addDays(s, -((weekday(s) + 6) % 7))
export const range = (from: string, to: string) => Array.from({ length: Math.max(0, diffDays(from, to) + 1) }, (_, i) => addDays(from, i))
export const monthOf = (s: string) => s.slice(0, 7)
export const monthEnd = (m: string) => { const [y, mo] = m.split('-').map(Number); return iso(new Date(y, mo, 0)) }
/** 1500 → "01.00" (keesokan hari). Format jam Indonesia memakai titik. */
export const hm = (min: number) => { const m = ((Math.round(min) % DAY) + DAY) % DAY; return `${pad(Math.floor(m / 60))}.${pad(m % 60)}` }
/** "07:30" ↔ menit, untuk <input type="time">. */
export const toTimeInput = (min: number) => hm(min).replace('.', ':')
export const fromTimeInput = (s: string) => { const [h, m] = s.split(':').map(Number); return h * 60 + m }
export const dur = (min: number) => { const h = Math.floor(min / 60), m = Math.round(min % 60); return h ? (m ? `${h} jam ${m} mnt` : `${h} jam`) : `${m} mnt` }
const f = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('id-ID', o)
export const longDate = (s: string) => f({ weekday: 'long', day: 'numeric', month: 'long' }).format(parse(s))
export const fullDate = (s: string) => f({ day: 'numeric', month: 'long', year: 'numeric' }).format(parse(s))
export const shortDate = (s: string) => f({ day: 'numeric', month: 'short' }).format(parse(s))
export const dayName = (s: string) => f({ weekday: 'long' }).format(parse(s))
export const monthName = (m: string) => f({ month: 'long', year: 'numeric' }).format(parse(m + '-01'))
export const WEEKDAYS = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab']
