import { expect, it } from 'vitest'
import { cut, groups, pinked, scrap } from './book'
it('potongan tetap per tanggal dan tidak seragam', () => { const d = ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04']; expect(d.map(cut)).toEqual(d.map(cut)); expect(new Set(d.map((x) => cut(x).width)).size).toBeGreaterThan(2); for (const x of d) expect(scrap(x).width).toBeGreaterThanOrEqual(40) })
it('kelompok menjaga urutan', () => { const a = [0, 1, 0, 0, 1].map((s, i) => ({ story: Boolean(s), i })); expect(groups(a).map((g) => [g.head?.i ?? null, g.tail.map((t) => t.i)])).toEqual([[null, [0]], [1, [2, 3]], [4, []]]) })
it('tepi zigzag', () => expect(pinked(40, 40)).toMatch(/^polygon\(0\.0px 0\.0px,/))
