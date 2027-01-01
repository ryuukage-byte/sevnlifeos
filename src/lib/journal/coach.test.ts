import { describe, expect, it } from 'vitest'
import { adopted, apply, correctLocal, findEdits, isStyle, locate, notesFromDiff } from './coach'
const fix = (s: string) => correctLocal(s).corrected_text
const styles = (s: string) => correctLocal(s).notes.filter(isStyle).map((n) => `${n.from}>${n.to}`)

describe('memperbaiki', () => {
  it.each([
    ['Nasinya di makan adik.', 'Nasinya dimakan adik.'], ['Aku di bantu teman.', 'Aku dibantu teman.'], ['Obatnya di berikan perawat.', 'Obatnya diberikan perawat.'],
    ['Aku dirumah saja.', 'Aku di rumah saja.'], ['Kuncinya didalam tas.', 'Kuncinya di dalam tas.'], ['Dimana kuncinya?', 'Di mana kuncinya?'], ['Aku pergi kerumah Budi.', 'Aku pergi ke rumah Budi.'], ['Bukuku ke tinggalan.', 'Bukuku ketinggalan.'],
    ['Dia tiba tiba nyanyi.', 'Dia tiba-tiba nyanyi.'], ['Kami sehari hari di sini.', 'Kami sehari-hari di sini.'], ['Banyak orang2 datang.', 'Banyak orang-orang datang.'],
    ['Aku yang yang salah.', 'Aku yang salah.'], ['Rumah nya besar.', 'Rumahnya besar.'], ['Lalu akupun pulang.', 'Lalu aku pun pulang.'], ['Walau pun hujan, aku pergi.', 'Walaupun hujan, aku pergi.'],
    ['Silahkan ambil resiko itu.', 'Silakan ambil risiko itu.'], ['Terimakasih atas ijin itu.', 'Terima kasih atas izin itu.'], ['Setelah sholat jum\'at aku pulang.', 'Setelah sholat Jumat aku pulang.'],
    ['aku pulang. lalu tidur.', 'Aku pulang. Lalu tidur.'], ['Aku pulang , lalu tidur .', 'Aku pulang, lalu tidur.'], ['Beli susu,roti dan telur.', 'Beli susu, roti dan telur.'], ['Aku pulang.Hujan turun.', 'Aku pulang. Hujan turun.'],
    ['Aku  belajar bahasa jepang hari senin.', 'Aku belajar bahasa Jepang hari Senin.'], ['Badan lelah tetapi hati ringan.', 'Badan lelah, tetapi hati ringan.'], ['Harganya Rp. 15.000 saja.', 'Harganya Rp15.000 saja.'], ['Ini hari ke 2 di sini.', 'Ini hari ke-2 di sini.'],
    ['Hari ini aku pulang cepat', 'Hari ini aku pulang cepat.'], ['di makan kucing semua ikannya.', 'Dimakan kucing semua ikannya.'], ['Teman yg baik.', 'Teman yang baik.'], ['Lebih enak dari pada kemarin.', 'Lebih enak daripada kemarin.'],
  ])('%s', (a, b) => expect(fix(a)).toBe(b))
})
describe('tidak mencoret yang benar', () => {
  it.each(['Aku makan di tempat makan.', 'Dia keluar rumah.', 'Aku memberi kepada ibu.', 'Tasnya di bawah meja.', 'Kami makan di dapur.', 'Karyawan itu dirumahkan.', 'Ruangan ini ditempati dua orang.', 'Aku berangkat minggu depan.', 'Dia dijalani dengan sabar.',
    'Harganya 1.280 yen, murah.', 'Aku lulus N2 tahun 2027.', 'Aku tinggal di Jl. mawar nomor 3.', 'Entahlah... mungkin besok.', 'Kata 支える akhirnya menempel.', 'Dia di kerja sampingannya sibuk.', 'Buka sevn.app untuk belajar.', 'Aku ditemani dia.', 'Semuanya lancar, akan tetapi aku lelah.', 'Adapun sisanya besok.', 'Apa kabar, Bu?', 'Anak itu itu-itu saja mainnya.', 'Ada dua tempat: rumah dan kantor.'])('%s', (s) => expect(fix(s)).toBe(s))
})
it('gaya santai hanya saran, sekali per kata', () => {
  const s = 'Aku nggak jadi pergi. Aku nggak tau kenapa.'
  expect(fix(s)).toBe(s); expect(styles(s)).toEqual(['Aku>Saya', 'nggak>tidak', 'tau>tahu', 'kenapa>mengapa'])
  expect(styles('Kita bangun jam 7.')).toEqual(['jam>pukul']); expect(styles('Dia sangat senang sekali.')).toEqual(['sangat senang sekali>sangat senang'])
})
it('tiap coretan punya alasan', () => { for (const e of findEdits('aku dirumah , di makan yg resiko tiba tiba nya')) expect(e.why.length).toBeGreaterThan(15) })
it('catatan bisa ditemukan lagi dan pilihan bisa dibaca dari hasilnya', () => {
  const s = 'nya itu rumah nya. di rumah , di makan di rumah. nggak  apa apa, aku  aku pulang kerumah ,lalu tidur'
  const { corrected_text, notes } = correctLocal(s), marks = locate(s, notes)
  expect(marks).toHaveLength(notes.length); expect(adopted(s, marks, corrected_text)).toEqual(notes.map((n) => !isStyle(n)))
  const pick = (i: number) => i % 2 === 0; expect(adopted(s, marks, apply(s, marks, pick))).toEqual(marks.map((_, i) => pick(i)))
  expect(adopted(s, marks, 'lain sama sekali')).toBeNull()
})
it('hasil AI menjadi coretan yang sama bentuknya', () => {
  const a = 'aku di makan nyamuk semalam dan susah tidur', b = 'Aku digigit nyamuk semalam, jadi susah tidur.'
  const notes = notesFromDiff(a, b, [{ from: 'di makan', to: 'digigit', why: 'Nyamuk menggigit.' }]), marks = locate(a, notes)
  expect(apply(a, marks, () => true)).toBe(b); expect(apply(a, marks, () => false)).toBe(a); expect(notes.some((n) => n.why === 'Nyamuk menggigit.')).toBe(true); expect(notesFromDiff(a, a, [])).toEqual([])
})
