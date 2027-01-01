/** Ukuran dan kemiringan potongan kain di buku. Tetap untuk tanggal yang sama, tidak pernah acak. */
function hash(s: string) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) } h ^= h >>> 15; h = Math.imul(h, 2246822519); return (h ^ (h >>> 13)) >>> 0 }
const spread = (s: string, min: number, max: number) => min + (hash(s) % 1000) / 999 * (max - min)
export const cut = (date: string) => ({ width: Math.round(spread(`${date}w`, 104, 136)), height: Math.round(spread(`${date}h`, 100, 138)), rotate: `${spread(`${date}r`, -1.8, 1.8).toFixed(2)}deg` })
export const scrap = (date: string) => ({ width: Math.round(spread(`${date}w`, 40, 54)), height: Math.round(spread(`${date}h`, 40, 56)), rotate: `${spread(`${date}r`, -2.4, 2.4).toFixed(2)}deg` })
/** Tepi gunting zigzag di keempat sisi, dihitung dari ukuran potongannya. */
export function pinked(w: number, h: number, tooth = 6, depth = 3) {
  const nx = Math.max(2, Math.round(w / tooth)), ny = Math.max(2, Math.round(h / tooth)), p: string[] = []
  const at = (x: number, y: number) => p.push(`${x.toFixed(1)}px ${y.toFixed(1)}px`)
  const d = (i: number) => (i % 2 ? depth : 0)
  for (let i = 0; i < nx; i++) at((w * i) / nx, d(i)); for (let i = 0; i < ny; i++) at(w - d(i), (h * i) / ny)
  for (let i = nx; i > 0; i--) at((w * i) / nx, h - d(nx - i)); for (let i = ny; i > 0; i--) at(d(ny - i), (h * i) / ny)
  return `polygon(${p.join(',')})`
}
/** Satu hari bercerita diikuti hari-hari tanpa cerita di belakangnya. */
export function groups<T extends { story: boolean }>(days: T[]): { head: T | null; tail: T[] }[] {
  const out: { head: T | null; tail: T[] }[] = []
  for (const d of days) if (d.story) out.push({ head: d, tail: [] }); else if (out.length) out[out.length - 1].tail.push(d); else out.push({ head: null, tail: [d] })
  return out
}
