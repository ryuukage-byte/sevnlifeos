import { describe, expect, it } from 'vitest'
import { amounts, durations, extractLocal, groundMoney, guessCategory, looksIncome, wordNumber } from './extract'

const amt = (s: string) => amounts(s).map((a) => [a.amount, a.currency])
const mins = (s: string) => durations(s).map((d) => d.min)
const of = (s: string, kind: string) => extractLocal(s).insights.filter((i) => i.kind === kind)

describe('angka', () => {
  it('nominal', () => {
    expect(amt('380 yen')).toEqual([[380, 'JPY']]); expect(amt('380円')).toEqual([[380, 'JPY']]); expect(amt('¥380')).toEqual([[380, 'JPY']])
    expect(amt('¥1,280')).toEqual([[1280, 'JPY']]); expect(amt('1.280 yen')).toEqual([[1280, 'JPY']]); expect(amt('1万5千円')).toEqual([[15000, 'JPY']])
    expect(amt('Rp15.000')).toEqual([[15000, 'IDR']]); expect(amt('Rp. 1,5 juta')).toEqual([[1500000, 'IDR']]); expect(amt('20 ribu rupiah')).toEqual([[20000, 'IDR']])
    expect(amt('2 ribu yen')).toEqual([[2000, 'JPY']]); expect(amt('seribu lima ratus yen')).toEqual([[1500, 'JPY']]); expect(amt('$5')).toEqual([[5, 'USD']])
  })
  it('ribuan tanpa mata uang tidak ditebak', () => { expect(amt('15 ribu')).toEqual([[15000, null]]); expect(amt('1,5 juta')).toEqual([[1500000, null]]); expect(amt('8 ribu langkah')).toEqual([]); expect(amt('dua orang')).toEqual([]) })
  it('bilangan', () => { expect(wordNumber('dua puluh lima')).toBe(25); expect(wordNumber('lima belas ribu')).toBe(15000); expect(wordNumber('seratus dua puluh')).toBe(120) })
  it('durasi', () => {
    expect(mins('40 menit')).toEqual([40]); expect(mins('setengah jam')).toEqual([30]); expect(mins('2 jam')).toEqual([120]); expect(mins('1,5 jam')).toEqual([90])
    expect(mins('2 jam 15 menit')).toEqual([135]); expect(mins('dua setengah jam')).toEqual([150]); expect(mins('sejam')).toEqual([60]); expect(mins('2 jam setengah')).toEqual([150])
    expect(mins('empat puluh lima menit')).toEqual([45]); expect(mins('2時間半')).toEqual([150]); expect(mins('40分')).toEqual([40])
  })
  it('jam dinding dan hitung mundur bukan durasi', () => { expect(mins('jam 7 pagi')).toEqual([]); expect(mins('2 jam lagi')).toEqual([]); expect(mins('10 menit yang lalu')).toEqual([]); expect(mins('telat 10 menit')).toEqual([]) })
})

describe('uang', () => {
  it('belanja dari cerita', () => expect(of('Pulangnya beli onigiri dan teh 380 yen.', 'finance')).toEqual([{ kind: 'finance', title: 'Onigiri dan teh', evidence: 'beli onigiri dan teh 380 yen', amount: 380, currency: 'JPY', duration_min: null, quantity: null }]))
  it('dua belanja dalam satu kalimat', () => expect(of('Aku beli roti 200 yen dan susu 180 yen.', 'finance').map((i) => [i.title, i.amount, i.evidence])).toEqual([['Roti', 200, 'beli roti 200 yen'], ['Susu', 180, 'susu 180 yen']]))
  it('total tidak dihitung dua kali', () => { const r = extractLocal('Beli roti 200 yen dan susu 180 yen, totalnya 380 yen.'); expect(r.insights.filter((i) => i.kind === 'finance')).toHaveLength(2); expect(r.questions).toHaveLength(0) })
  it('yang belum tentu dibeli menjadi pertanyaan', () => {
    for (const s of ['Mau beli sepatu 5.000 yen.', 'Nggak jadi beli jaket 3000 yen.', 'Harganya 500 yen.', 'Tadi ditraktir ramen 900 yen.', 'Hampir beli buku 1.200 yen.']) { const r = extractLocal(s); expect(r.insights.filter((i) => i.kind === 'finance'), s).toHaveLength(0); expect(r.questions, s).toHaveLength(1) }
  })
  it('mata uang tidak disebut: ditanyakan', () => { const r = extractLocal('Tadi bayar parkir 300.'); expect(r.insights).toHaveLength(0); expect(r.questions[0].options.map((o) => [o.label, o.draft.amount, o.draft.currency])).toEqual([['Yen', 300, 'JPY'], ['Rupiah', 300, 'IDR']]) })
  it('ribuan tanpa mata uang: currency kosong', () => expect(of('Beli bakso 15 ribu.', 'finance')[0]).toMatchObject({ title: 'Bakso', amount: 15000, currency: null }))
  it('kembalian diabaikan', () => expect(of('Beli kopi 150 yen, kembalian 850 yen.', 'finance')).toHaveLength(0))
  it('bahasa Jepang', () => expect(of('コンビニで弁当を買った、580円。', 'finance')[0]).toMatchObject({ amount: 580, currency: 'JPY' }))
  it('makan dengan harga', () => { const s = 'Siang makan ramen 900 yen.'; expect(of(s, 'finance')).toHaveLength(1); expect(of(s, 'nutrition')[0].evidence).toBe('makan ramen') })
  it('pemasukan dan kategori', () => { expect(looksIncome('gajian 172.000 yen')).toBe(true); expect(looksIncome('beli teh 100 yen')).toBe(false); expect(guessCategory('beli onigiri dan teh 380 yen')).toBe('Makan'); expect(guessCategory('bayar listrik')).toBe('Tagihan'); expect(guessCategory('benda aneh')).toBe('Lainnya') })
})

describe('kegiatan', () => {
  it('belajar sebelum tidur bukan tidur', () => { const r = extractLocal('Belajar kotoba 40 menit sebelum tidur.'); expect(r.insights.map((i) => [i.kind, i.title, i.duration_min])).toEqual([['learning', 'Belajar kotoba', 40]]) })
  it('urutan terbalik', () => expect(extractLocal('Sebelum tidur aku belajar 25 kotoba 30 menit.').insights.map((i) => [i.kind, i.duration_min, i.quantity])).toEqual([['learning', 30, '25 kotoba']])); it('judul ringkas', () => expect(extractLocal('Belajar 20 kotoba 40 menit dirumah').insights[0].title).toBe('Belajar kotoba'))
  it('tidur, olahraga', () => { expect(of('Semalam tidur cuma 5 jam.', 'sleep')[0]).toMatchObject({ duration_min: 300 }); expect(of('Pagi lari 30 menit di taman.', 'activity')[0]).toMatchObject({ duration_min: 30 }) })
  it('dua kegiatan, dua durasi', () => expect(extractLocal('Olahraga setengah jam, lalu belajar kanji 1 jam.').insights.map((i) => [i.kind, i.duration_min])).toEqual([['activity', 30], ['learning', 60]]))
  it('bukan milikku atau tidak terjadi', () => { for (const s of ['Penghuni tidur 2 jam.', 'Aku belum belajar.', 'Besok mau lari 30 menit.', 'Nggak sempat makan siang.', 'Susah tidur.']) expect(extractLocal(s).insights.filter((i) => ['sleep', 'learning', 'activity', 'nutrition'].includes(i.kind)), s).toEqual([]) })
  it('ruang makan dan waktu makan bukan makan', () => { expect(of('Ruang makan ramai.', 'nutrition')).toEqual([]); expect(of('Dia nyanyi waktu makan siang.', 'nutrition')).toEqual([]) })
  it('jam tidur', () => { expect(of('Tidur jam 23.30, bangun jam 6.', 'sleep')[0].duration_min).toBe(390); const q = extractLocal('Tidur jam 11, bangun jam 6.'); expect(q.insights).toEqual([]); expect(q.questions[0].options[0].draft.duration_min).toBe(420) })
  it('kerja, relasi, ibadah, renungan', () => {
    expect(of('Ada penghuni yang tiba tiba nyanyi.', 'work')).toHaveLength(1); expect(of('Malamnya telepon ibu.', 'social')).toHaveLength(1)
    expect(of('Salat subuh di masjid.', 'spiritual')[0].evidence).toBe('Salat subuh di masjid'); expect(of('Belum salat asar.', 'spiritual')).toEqual([]); expect(of('Hari ini capek tapi senang.', 'reflection')).toHaveLength(1)
  })
  it('kunci ketemu bukan pertemuan', () => { expect(of('Akhirnya kuncinya ketemu.', 'social')).toEqual([]); expect(of('Ketemu sama Budi.', 'social')).toHaveLength(1) })
})

it('bukti selalu potongan persis, teks biasa tidak menghasilkan apa pun', () => {
  const t = 'Hari ini capek tapi senang. Ada penghuni yang biasanya diam, tiba tiba nyanyi waktu makan siang. Aku ikut tepuk tangan. Pulangnya beli onigiri dan teh 380 yen.'
  const r = extractLocal(t); expect(r.insights.map((i) => i.kind).sort()).toEqual(['finance', 'reflection', 'work']); for (const i of r.insights) expect(t.includes(i.evidence)).toBe(true)
  expect(extractLocal('Langit sore warnanya jingga. Angin pelan.')).toEqual({ insights: [], questions: [] }); expect(extractLocal('')).toEqual({ insights: [], questions: [] })
})

describe('uang dari AI', () => {
  const g = (evidence: string, amount: number, currency: 'JPY' | 'IDR' | 'USD') => { const d = groundMoney({ evidence, amount, currency }); return [d.amount, d.currency] }
  it('nominal dan mata uang yang tidak tertulis dikosongkan', () => {
    expect(g('beli teh 1.380 yen', 1380, 'JPY')).toEqual([1380, 'JPY']); expect(g('kirim 1,5 juta rupiah', 1500000, 'IDR')).toEqual([1500000, 'IDR'])
    expect(g('beli teh di konbini', 380, 'JPY')).toEqual([null, null]); expect(g('bayar 4500', 4500, 'JPY')).toEqual([4500, null])
  })
})
