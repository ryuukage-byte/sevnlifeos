/** Alat teks kecil yang dipakai pembaca, guru menulis, dan penyusun cerita. Semua mengembalikan posisi asli. */
export interface Span { start: number; end: number }

/** Potong jadi kalimat tanpa memotong angka seperti 15.000. Spasi tepi tidak ikut. */
export function sentences(text: string): Span[] {
  const out: Span[] = []
  const push = (a: number, b: number) => { const s = trimSpan(text, a, b); if (s.end > s.start) out.push(s) }
  let from = 0
  for (const m of text.matchAll(/[。！？]+|[.!?…]+(?=["'”’)]?(?:\s|$))["'”’)]?|\n+/g)) { const end = m.index + m[0].length; push(from, end); from = end }
  push(from, text.length)
  return out
}
export function trimSpan(text: string, a: number, b: number): Span {
  while (a < b && /\s/.test(text[a])) a++
  while (b > a && /\s/.test(text[b - 1])) b--
  return { start: a, end: b }
}
export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
/** Potong di batas kata. */
export function clip(s: string, max = 64) {
  const t = s.replace(/\s+/g, ' ').trim()
  if (t.length <= max) return t
  const cut = t.slice(0, max), sp = cut.lastIndexOf(' ')
  return `${(sp > max / 2 ? cut.slice(0, sp) : cut).replace(/[,;:]$/, '')}…`
}
export const words = (s: string) => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
