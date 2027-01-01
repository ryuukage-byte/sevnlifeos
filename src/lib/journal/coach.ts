import { cap, sentences, words } from './text'

/**
 * Guru menulis lokal. Setiap coretan punya alasan dan contoh.
 * Catatan gaya (nggak, udah, jam/pukul) adalah pilihan: tidak dipakai kecuali kamu mau.
 */
export interface Edit { start: number; end: number; to: string; why: string; style?: boolean }
export interface Note { from: string; to: string; why: string }
export const STYLE = 'Pilihan gaya: '
export const isStyle = (n: { why: string }) => n.why.startsWith(STYLE)

const L = '(?<![\\p{L}\\p{N}-])', R = '(?![\\p{L}\\p{N}])'
const sameCase = (from: string, to: string) => (/^\p{Lu}/u.test(from) ? cap(to) : to)
type Found = Omit<Edit, 'start' | 'end'> & { start?: number; end?: number }
type Rule = (t: string) => Edit[]
/** Aturan berbasis pola. `f` mengembalikan null bila ternyata bukan kesalahan. */
const rule = (src: string, f: (m: RegExpMatchArray, t: string) => Found | null, flags = 'giu'): Rule => {
  const re = new RegExp(src, flags)
  return (t) => [...t.matchAll(re)].flatMap((m) => { const r = f(m, t); return r ? [{ start: m.index, end: m.index + m[0].length, ...r }] : [] })
}

// ---------- di / ke ----------
const PLACES = 'rumah|sana|sini|situ|mana|atas|bawah|dalam|luar|depan|belakang|samping|antara|tempat|kantor|kampus|sekolah|kamar|dapur|jalan|pasar|masjid|stasiun|toko|konbini|jepang|indonesia|kota|desa|kelas|lantai|meja|kasur|tengah|sekitar|sebelah|hadapan|tokyo|shizuoka|osaka|garut|bandung|jakarta|ruang|taman|restoran|warung|bandara|kereta|pantai|pinggir|apartemen|perpustakaan'
const VERBS = 'makan|minum|beli|jual|bawa|ambil|buat|bikin|pakai|pake|kasih|beri|baca|tulis|lihat|dengar|cuci|masak|potong|suruh|minta|tanya|ajar|ajak|panggil|tolong|bantu|antar|jemput|kirim|terima|bayar|simpan|buang|buka|cari|tinggal|laku|kerja|guna|jelas|cerita|ingat|sebut|anggap|marah|rawat|mandi|suap|ganti|angkat|dorong|tarik|kenal|coba|tunggu|pilih|hitung|periksa|ubah|atur|susun|kumpul|siap|selesai|bersih|tambah|kurang|pindah|larang|paksa|rasa|dapat|temu|temukan|mulai|harap'
/** Kata dasar yang berdiri sendiri sesudah "di" masih mungkin kata benda; hanya dihitung bila berakhiran. */
const NEED_SUFFIX = new Set(['laku', 'kerja', 'guna', 'jelas', 'cerita', 'ingat', 'marah', 'mandi', 'suap', 'kumpul', 'siap', 'selesai', 'bersih', 'tambah', 'kurang', 'rasa', 'temu', 'harap', 'dengar', 'masak'])
const diVerb = rule(`${L}di[ \\t]+(${VERBS})(kan|i|nya)?${R}`, (m) => (!m[2] && NEED_SUFFIX.has(m[1].toLowerCase())) ? null
  : { to: m[0].replace(/\s+/, ''), why: `"di" di sini awalan kata kerja pasif, jadi ditulis serangkai. Cara mengujinya: bisa diganti "me-". Contoh: dimakan, ditulis, dibantu.` })
const diPlace = rule(`${L}di(${PLACES})(nya|ku|mu)?${R}`, (m) => ({ to: `${m[0].slice(0, 2)} ${m[0].slice(2)}`, why: `"di" di sini kata depan yang menunjukkan tempat, jadi ditulis terpisah. Contoh: di rumah, di dalam, di mana.` }))
const KE = 'rumah|sana|sini|situ|mana|atas|bawah|dalam|depan|belakang|samping|sekolah|kantor|kampus|kamar|dapur|pasar|masjid|stasiun|toko|konbini|jepang|indonesia|kota|desa|tokyo|shizuoka|osaka|garut|bandung|jakarta|restoran|warung|bandara|pantai|apartemen|tempat|tengah'
const kePlace = rule(`${L}ke(${KE})(nya|ku|mu)?${R}`, (m) => ({ to: `${m[0].slice(0, 2)} ${m[0].slice(2)}`, why: `"ke" yang menunjukkan arah ditulis terpisah. Contoh: ke rumah, ke sana. Pengecualian: keluar (lawan masuk), kepada, kemari.` }))
const kePrefix = rule(`${L}ke[ \\t]+(temu|tinggalan|lupaan|tiduran|biasaan|banyakan|pada|inginan)${R}`, (m) => ({ to: m[0].replace(/\s+/, ''), why: `"ke" di sini bagian dari kata, bukan arah, jadi ditulis serangkai. Contoh: ketinggalan, kebiasaan, kepada.` }))

// ---------- kata ulang ----------
const REDUP = 'tiba|kadang|pelan|hati|masing|anak|teman|orang|kira|buru|jalan|cepat|benar|baik|besar|kecil|lama|pagi|siang|sore|malam|macam|rata|mudah|moga|apa|siapa|mana|tiap|jauh|banyak|diam|ragu|kata|hari|sungguh|gara|pura|kupu|laki|sama|bapak|ibu|kawan|cerita|duduk|lihat|main|bulan|minggu|tahun|ikut|berbeda|lain|satu|sebaik|sedikit'
const redupWhy = 'Kata ulang disambung dengan tanda hubung. Contoh: tiba-tiba, hati-hati, teman-teman.'
const redup = rule(`${L}(ber|se|ter)?(${REDUP})[ \\t]+\\2(an|nya|ku|mu)?${R}`, (m) => (m[1] && !/hari|jalan|bulan|minggu|tahun|macam|sama|kadang|lama|cerita|satu|baik|cepat|benar/i.test(m[2])) ? null : { to: m[0].replace(/\s+/, '-'), why: redupWhy })
const redup2 = rule(`${L}(\\p{Ll}{3,})2(an|nya)?${R}`, (m) => ({ to: `${m[1]}-${m[1].toLowerCase()}${m[2] ?? ''}`, why: 'Angka 2 hanya untuk catatan cepat. Dalam tulisan utuh, kata ulang ditulis lengkap. Contoh: orang-orang, hati-hati.' }), 'gu')
const doubled = rule(`${L}(yang|dan|di|ke|dari|aku|saya|untuk|karena|tapi|dengan|pada|akan|adalah|waktu|kalau|sudah|tidak|juga)[ \\t]+\\1${R}`, (m) => ({ to: m[1], why: `Kata "${m[1].toLowerCase()}" tertulis dua kali. Cukup satu.` }))

// ---------- nya, pun, kata depan gabung ----------
const nya = rule(`${L}(\\p{L}{3,})[ \\t]+nya${R}`, (m) => ({ to: `${m[1]}nya`, why: '"-nya" adalah akhiran, jadi menempel pada kata sebelumnya. Contoh: rumahnya, temannya.' }))
const punApart = rule(`${L}(aku|saya|dia|kami|kita|mereka|kamu|itu|ini|apa|siapa|kapan|mana|dimana|sedikit|sekali|satu|ibu)pun${R}`, (m) => /^sekali/i.test(m[1]) ? null : { to: `${/^dimana$/i.test(m[1]) ? sameCase(m[1], 'di mana') : m[1]} pun`, why: '"pun" yang berarti "juga" ditulis terpisah. Contoh: aku pun, apa pun, siapa pun.' })
const punJoin = rule(`${L}(walau|meski|atau|mau|bagaimana|kalau|biar|kendati|sungguh)[ \\t]+pun${R}`, (m) => ({ to: `${m[1]}pun`, why: 'Pada kata penghubung yang sudah padu, "pun" ditulis serangkai. Contoh: walaupun, meskipun, ataupun, maupun.' }))
const ordinal = rule(`(?<=${L}(?:hari|kali|bab|lantai|anak|minggu|bulan|tahun|yang) )ke[ \\t]?(\\d+)${R}`, (m) => ({ to: `ke-${m[1]}`, why: 'Urutan dengan angka memakai tanda hubung. Contoh: hari ke-2, lantai ke-5. Dengan huruf: kedua, kelima.' }))
const decade = rule(`(?<![\\d.,])(\\d{2,4})an${R}`, (m) => ({ to: `${m[1]}-an`, why: 'Angka dan akhiran "-an" dihubungkan tanda hubung. Contoh: tahun 90-an, 500-an.' }))
const rupiah = rule(`${L}Rp\\.?[ \\t]*(?=\\d)`, (m) => m[0] === 'Rp' ? null : { to: 'Rp', why: 'Lambang Rp ditulis tanpa titik dan tanpa spasi sebelum angkanya. Contoh: Rp15.000.' })

// ---------- kata baku ----------
const BAKU: Record<string, string> = Object.fromEntries(`sekedar=sekadar nasehat=nasihat resiko=risiko praktek=praktik apotik=apotek aktifitas=aktivitas aktivitet=aktivitas kwalitas=kualitas kwantitas=kuantitas ijin=izin jaman=zaman hapal=hafal menghapal=menghafal antri=antre mengantri=mengantre cabe=cabai sodara=saudara photo=foto analisa=analisis standart=standar jadual=jadwal nopember=November pebruari=Februari karir=karier obyek=objek subyek=subjek komplit=komplet lobang=lubang merubah=mengubah dirubah=diubah hutang=utang himbau=imbau himbauan=imbauan ijasah=ijazah kadaluarsa=kedaluwarsa kadaluwarsa=kedaluwarsa respon=respons sistim=sistem tehnik=teknik trampil=terampil telpon=telepon atlit=atlet coklat=cokelat faham=paham fikir=pikir fikiran=pikiran berfikir=berpikir rejeki=rezeki silahkan=silakan terimakasih=terima_kasih kerjasama=kerja_sama tanggungjawab=tanggung_jawab orangtua=orang_tua orangtuaku=orang_tuaku diberitahu=diberi_tahu mensukseskan=menyukseskan mempesona=memesona mentaati=menaati mempengaruhi=memengaruhi hoby=hobi hobby=hobi detil=detail ekstrim=ekstrem propinsi=provinsi prosentase=persentase metoda=metode milyar=miliar mesjid=masjid nafas=napas bernafas=bernapas pondasi=fondasi supir=sopir tauladan=teladan perduli=peduli mangkok=mangkuk nekad=nekat seksama=saksama insyaf=insaf jumaat=Jumat konsekwensi=konsekuensi frekwensi=frekuensi kongkrit=konkret konkrit=konkret legalisir=legalisasi diagnosa=diagnosis hipotesa=hipotesis lembab=lembap sendal=sandal seterika=setrika sorga=surga syaraf=saraf tentram=tenteram trotoir=trotoar varitas=varietas vidio=video cidera=cedera difinisi=definisi disain=desain isteri=istri jerigen=jeriken kaos=kaus kwitansi=kuitansi kemaren=kemarin musium=museum negri=negeri`.split(' ').map((p) => p.split('=').map((x) => x.replace('_', ' ')) as [string, string]))
const baku = rule(`${L}(${Object.keys(BAKU).join('|')})(nya|ku|mu)?${R}`, (m) => { const to = BAKU[m[1].toLowerCase()]; return { to: sameCase(m[0], to) + (m[2] ?? ''), why: to.includes(' ') ? `Bentuk bakunya dua kata: "${to}".` : `Bentuk baku menurut KBBI adalah "${to}", bukan "${m[1].toLowerCase()}".` } })
const APOS: Record<string, string> = { "jum'at": 'Jumat', "do'a": 'doa', "ma'af": 'maaf', "berdo'a": 'berdoa' }
const apos = rule(`${L}(jum|do|ma|berdo)['’](at|a|af)${R}`, (m) => { const to = APOS[m[0].toLowerCase().replace('’', "'")]; return to ? { to: sameCase(m[0], to), why: `Ejaan bakunya tanpa apostrof: ${to}.` } : null })
const JOIN: [string, string, string][] = [['dari pada', 'daripada', 'Kata penghubung perbandingan ini padu. Contoh: lebih baik jalan daripada menunggu.'], ['pada hal', 'padahal', '"Padahal" adalah satu kata penghubung.'], ['olah raga', 'olahraga', 'Gabungan kata ini sudah padu. Contoh: olahraga, kacamata, matahari.'], ['kaca mata', 'kacamata', 'Gabungan kata ini sudah padu. Contoh: kacamata, olahraga.'], ['se orang', 'seorang', '"se-" adalah awalan, jadi ditulis serangkai. Contoh: seorang, sebuah.'], ['se buah', 'sebuah', '"se-" adalah awalan, jadi ditulis serangkai. Contoh: sebuah, seorang.'], ['mata hari', 'matahari', 'Gabungan kata ini sudah padu. Contoh: matahari, olahraga.']]
const join: Rule = (t) => JOIN.flatMap(([a, b, why]) => rule(`${L}${a.replace(' ', '[ \\t]+')}${R}`, (m) => ({ to: sameCase(m[0], b), why }))(t))
const SHORT: Record<string, string> = { yg: 'yang', dgn: 'dengan', krn: 'karena', karna: 'karena', utk: 'untuk', tdk: 'tidak', sdh: 'sudah', udh: 'sudah', blm: 'belum', jg: 'juga', klo: 'kalau', kl: 'kalau', bgt: 'banget', tp: 'tapi', org: 'orang', hrs: 'harus', skrg: 'sekarang', bsk: 'besok', kmrn: 'kemarin', dg: 'dengan', jd: 'jadi', sm: 'sama', dlm: 'dalam', pd: 'pada', trs: 'terus', bnyk: 'banyak', lbh: 'lebih', spt: 'seperti', tmn: 'teman', gmn: 'gimana', knp: 'kenapa', bbrp: 'beberapa' }
const short = rule(`${L}(${Object.keys(SHORT).join('|')})(?!\\.\\p{L})${R}`, (m) => ({ to: sameCase(m[0], SHORT[m[0].toLowerCase()]), why: SHORT[m[0].toLowerCase()] === 'karena' && m[0].length > 3 ? 'Bentuk bakunya "karena". Contoh: aku pulang karena hujan.' : 'Ini singkatan pesan singkat. Dalam cerita, tulis lengkap supaya enak dibaca lagi nanti.' }), 'gu')

// ---------- huruf besar ----------
const NAMES = 'senin|selasa|rabu|kamis|jumat|sabtu|januari|februari|maret|april|juni|juli|agustus|september|oktober|november|desember|jepang|indonesia|tokyo|shizuoka|osaka|kyoto|nagoya|jakarta|bandung|garut|surabaya|islam|allah|ramadan|ramadhan|idulfitri|lebaran|inggris|arab'
const names = rule(`${L}(${NAMES})${R}|(?<=${L}hari )minggu${R}`, (m) => ({ to: cap(m[0]), why: 'Nama hari, bulan, tempat, bahasa, dan agama diawali huruf besar. Contoh: hari Senin, bahasa Jepang, bulan Maret.' }), 'gu')
const ABBR = /(?:dll|dsb|dst|jl|no|pt|dr|tgl|hlm|st|sdr|bpk|a\.n|s\.d)\.$/i
const sentenceCap: Rule = (t) => sentences(t).flatMap((s) => {
  const ch = t.slice(s.start).match(/^["'“‘(]?(\p{Ll})(\p{L}*)/u)
  if (!ch || /\p{Lu}/u.test(ch[2])) return []
  const before = t.slice(0, s.start)
  // Hanya awal tulisan, awal paragraf, atau sesudah . ! ? yang jelas. Elipsis dan singkatan tidak menutup kalimat.
  if (before && !/\n\s*\n\s*$/.test(before)) { const b = before.trimEnd(); if (!/[.!?]["'”’)]?$/.test(b) || /(?:\.{2,}|…)$/.test(b) || ABBR.test(b)) return [] }
  const i = s.start + ch[0].length - ch[1].length - ch[2].length
  return [{ start: i, end: i + 1 + ch[2].length, to: cap(ch[1] + ch[2]), why: 'Kalimat dimulai dengan huruf besar. Contoh: Hari ini aku pulang cepat.' }]
})

// ---------- tanda baca ----------
const spBefore = rule(`(?<=[\\p{L}\\p{N})"”])[ \\t]+([,.!?;:])(?![.()DPpd\\d-])`, (m) => ({ to: m[1], why: 'Tanda baca menempel pada kata sebelumnya, lalu baru diberi spasi. Contoh: pulang, lalu makan.' }))
const spAfter = rule(`(?<=\\p{L}),(?=\\p{L})`, () => ({ to: ', ', why: 'Setelah koma ada satu spasi. Contoh: susu, roti, dan telur.' }))
const spAfterDot = rule(`(?<=\\p{Ll}{2})([.!?])(?=\\p{Lu}\\p{Ll})`, (m) => ({ to: `${m[1]} `, why: 'Beri satu spasi sebelum kalimat baru. Contoh: Aku pulang. Hujan turun.' }), 'gu')
const spaces = rule(`(?<=\\S) {2,}(?=\\S)`, () => ({ to: ' ', why: 'Satu spasi saja antarkata.' }))
const dots = rule(`(?<!\\.)\\.\\.(?!\\.)`, () => ({ to: '.', why: 'Titik akhir kalimat cukup satu. Jeda atau kalimat menggantung memakai tiga titik (…).' }))
const shout = rule(`([!?])\\1+`, (m) => ({ to: m[1], why: 'Satu tanda sudah cukup. Biar kata-katanya yang membawa perasaan.', style: true }))
const paren = rule(`\\([ \\t]+|(?<=\\S)[ \\t]+\\)`, (m) => ({ to: m[0].trim(), why: 'Tanda kurung menempel pada isi di dalamnya. Contoh: (hari libur).' }))
const comma = rule(`(?<=[\\p{L}\\p{N}])[ \\t]+(tetapi|sedangkan|melainkan)${R}`, (m, t) => /(?:akan|dan|,)$/i.test(t.slice(0, m.index)) ? null : { to: `, ${m[1]}`, why: `Sebelum "${m[1].toLowerCase()}" ada koma karena kalimatnya dipertentangkan. Contoh: lelah, tetapi senang.` })
const fullStop: Rule = (t) => { const e = t.trimEnd(), s = sentences(e).pop(); return s && /[\p{Script=Latin}\d]$/u.test(e) && words(e.slice(s.start)).length >= 4 && !/https?:\S*$/.test(e) ? [{ start: e.length - 1, end: e.length, to: `${e.slice(-1)}.`, why: 'Kalimat berita ditutup dengan titik.' }] : [] }

// ---------- gaya: pilihan, bukan kesalahan. Tiap kata cukup disebut sekali. ----------
const CASUAL: Record<string, string> = { nggak: 'tidak', enggak: 'tidak', gak: 'tidak', ga: 'tidak', ngga: 'tidak', gimana: 'bagaimana', kayak: 'seperti', udah: 'sudah', aja: 'saja', emang: 'memang', pengen: 'ingin', pengin: 'ingin', kalo: 'kalau', tau: 'tahu', bilang: 'berkata', gede: 'besar', makasih: 'terima kasih', dapet: 'dapat', temen: 'teman', pake: 'pakai', liat: 'lihat', bikin: 'membuat', banget: 'sekali', ngomong: 'berbicara', gue: 'aku', abis: 'habis', ngerti: 'mengerti', nyari: 'mencari', nunggu: 'menunggu', kenapa: 'mengapa', sholat: 'salat', shalat: 'salat', solat: 'salat', aku: 'saya' }
const casual: Rule = (t) => { const seen = new Set<string>(); return rule(`${L}(${Object.keys(CASUAL).join('|')})${R}`, (m) => {
  const k = m[1].toLowerCase(), to = CASUAL[k]; if (seen.has(to)) return null; seen.add(to)
  return { to: sameCase(m[0], to), style: true, why: to === 'salat' ? 'bentuk baku di KBBI adalah "salat", tetapi banyak orang menulisnya seperti kamu.' : k === 'aku' ? '"aku" akrab dan pas untuk jurnal. Pakai "saya" kalau tulisannya untuk atasan, sekolah, atau surat resmi.' : `"${k}" pas untuk cerita santai. Dalam tulisan resmi, pakai "${to}".` }
})(t) }
const clockStyle: Rule = (t) => rule(`${L}jam(?=[ \\t]+\\d{1,2}(?:[.:]\\d{2})?(?!\\d|[ \\t]+(?:jam|orang)))`, (m) => ({ to: sameCase(m[0], 'pukul'), style: true, why: 'dalam tulisan resmi, "pukul" untuk waktu dan "jam" untuk lama. Contoh: pukul 7 pagi, belajar dua jam.' }))(t).slice(0, 1)
const WASTE: [string, string][] = [['agar supaya', 'agar'], ['adalah merupakan', 'adalah'], ['demi untuk', 'demi'], ['naik ke atas', 'naik'], ['turun ke bawah', 'turun'], ['maju ke depan', 'maju'], ['mundur ke belakang', 'mundur'], ['disebabkan karena', 'disebabkan'], ['seperti misalnya', 'misalnya'], ['sejak dari', 'sejak']]
const waste: Rule = (t) => WASTE.flatMap(([a, b]) => rule(`${L}${a}${R}`, (m) => ({ to: sameCase(m[0], b), style: true, why: `"${a}" mengulang makna yang sama. Cukup "${b}".` }))(t))
const para = rule(`${L}para[ \\t]+(\\p{L}{3,})-\\1${R}`, (m) => ({ to: `${m[0].slice(0, 4)} ${m[1]}`, style: true, why: '"para" sudah berarti banyak, jadi katanya tidak perlu diulang. Contoh: para penghuni.' }))
const over = rule(`${L}(sangat|amat)[ \\t]+(\\p{L}+)[ \\t]+sekali${R}`, (m) => ({ to: `${m[1]} ${m[2]}`, style: true, why: '"sangat" dan "sekali" sama-sama penguat. Pilih satu saja. Contoh: sangat senang, atau senang sekali.' }))

/** Urutan = prioritas bila dua aturan menyentuh tempat yang sama. */
const RULES: Rule[] = [diVerb, diPlace, kePlace, kePrefix, redup, redup2, doubled, nya, punApart, punJoin, ordinal, decade, rupiah, baku, apos, join, short, comma, spBefore, spAfter, spAfterDot, spaces, dots, paren, names, para, over, waste, shout, casual, clockStyle]

export function findEdits(text: string): Edit[] {
  const out: Edit[] = []
  const clash = (e: Edit) => out.find((o) => e.start < o.end && e.end > o.start)
  for (const r of RULES) for (const e of r(text)) if (!clash(e) && text.slice(e.start, e.end) !== e.to) out.push(e.style ? { ...e, why: STYLE + e.why.charAt(0).toLowerCase() + e.why.slice(1) } : e)
  // Huruf besar dan titik akhir bisa menumpang pada coretan lain di kata yang sama.
  for (const e of sentenceCap(text)) {
    const o = clash(e)
    if (!o) out.push(e)
    else if (o.start === e.start && /^\p{Ll}/u.test(o.to)) {
      if (o.style) out[out.indexOf(o)] = e
      else { o.to = cap(o.to); o.why += ' Awal kalimat juga memakai huruf besar.' }
    }
  }
  for (const e of fullStop(text)) { const o = clash(e); if (!o) out.push(e); else if (!o.style && o.end === e.end) { o.to += '.'; o.why += ' Kalimatnya ditutup dengan titik.' } else if (o.style) { out.splice(out.indexOf(o), 1); out.push(e) } }
  return out.sort((a, b) => a.start - b.start)
}
export const apply = (text: string, edits: { start: number; end: number; to: string }[], use: (i: number) => boolean) => {
  let s = '', at = 0
  edits.forEach((e, i) => { s += text.slice(at, e.start) + (use(i) ? e.to : text.slice(e.start, e.end)); at = e.end })
  return s + text.slice(at)
}

/** Bentuk simpan: {from,to,why} tanpa posisi. `from` diperlebar seperlunya supaya selalu bisa ditemukan lagi secara berurutan. */
export function toNotes(text: string, edits: Edit[]): Note[] {
  let cur = 0
  return [...edits].sort((a, b) => a.start - b.start).map((e, i, all) => {
    let { start, end } = e; const max = all[i + 1]?.start ?? text.length
    const ok = () => end > start && text.indexOf(text.slice(start, end), cur) === start
    const left = () => { let p = start; while (p > cur && /\s/.test(text[p - 1])) p--; while (p > cur && !/\s/.test(text[p - 1])) p--; return p }
    // Tanda baca sendirian sulit dibaca sebagai catatan: ikutkan kata di sebelahnya.
    if (!/[\p{L}\p{N}]{2}/u.test(text.slice(start, end)) && !/\s/.test(text[start - 1] ?? ' ')) { while (start > cur && !/\s/.test(text[start - 1])) start-- }
    while (!ok()) { const p = left(); if (p < start) start = p; else if (end < max) end++; else break }
    cur = end
    return { from: text.slice(start, end), to: text.slice(start, e.start) + e.to + text.slice(e.end, end), why: e.why }
  })
}
export interface Mark extends Note { start: number; end: number }
/** Temukan kembali letak catatan di teks asli. Yang tidak ditemukan dilewati. */
export function locate(text: string, notes: Note[]): Mark[] {
  let cur = 0
  return notes.flatMap((n) => { const i = n.from ? text.indexOf(n.from, cur) : -1; if (i < 0) return []; cur = i + n.from.length; return [{ ...n, start: i, end: cur }] })
}
/** Catatan mana yang sedang dipakai, dibaca dari hasil akhirnya. null = hasilnya tidak tersusun dari catatan ini. */
export function adopted(text: string, marks: Mark[], result: string): boolean[] | null {
  const dead = new Set<string>()
  const go = (i: number, at: number, p: number): boolean[] | null => {
    const gap = text.slice(at, marks[i]?.start ?? text.length)
    if (!result.startsWith(gap, p)) return null
    p += gap.length
    if (i === marks.length) return p === result.length ? [] : null
    const key = `${i}:${p}`; if (dead.has(key)) return null
    for (const yes of [true, false]) { const s = yes ? marks[i].to : marks[i].from; if (result.startsWith(s, p)) { const r = go(i + 1, marks[i].end, p + s.length); if (r) return [yes, ...r] } }
    dead.add(key); return null
  }
  return go(0, 0, 0)
}
export function correctLocal(text: string): { corrected_text: string; notes: Note[] } {
  const edits = findEdits(text)
  return { corrected_text: apply(text, edits, (i) => !edits[i].style), notes: toNotes(text, edits) }
}

/** Samakan hasil AI ke bentuk yang sama: coretan dihitung dari beda teks, alasannya diambil dari catatan AI. */
export function notesFromDiff(text: string, corrected: string, why: Note[]): Note[] {
  const A = text.match(/\s+|[\p{L}\p{N}]+|[^\s\p{L}\p{N}]/gu) ?? [], B = corrected.match(/\s+|[\p{L}\p{N}]+|[^\s\p{L}\p{N}]/gu) ?? []
  const whole = (): Edit[] => [{ start: 0, end: text.length, to: corrected, why: why.map((n) => n.why).join(' ') || 'Dirapikan.' }]
  let edits: Edit[] = []
  if (A.length * B.length > 4_000_000) edits = whole()
  else {
    const W = B.length + 1, d = new Uint16Array((A.length + 1) * W)
    for (let i = A.length - 1; i >= 0; i--) for (let j = B.length - 1; j >= 0; j--) d[i * W + j] = A[i] === B[j] ? d[(i + 1) * W + j + 1] + 1 : Math.max(d[(i + 1) * W + j], d[i * W + j + 1])
    let i = 0, j = 0, pos = 0, open: Edit | null = null
    while (i < A.length || j < B.length) {
      if (i < A.length && j < B.length && A[i] === B[j]) {
        // Spasi tunggal di antara dua coretan tidak memutusnya.
        if (open && /^\s+$/.test(A[i]) && i + 1 < A.length && j + 1 < B.length && A[i + 1] !== B[j + 1]) { open.to += B[j]; open.end += A[i].length } else open = null
        pos += A[i].length; i++; j++; continue
      }
      open ??= (edits.push({ start: pos, end: pos, to: '', why: '' }), edits[edits.length - 1])
      if (j >= B.length || (i < A.length && d[(i + 1) * W + j] >= d[i * W + j + 1])) { pos += A[i].length; open.end = pos; i++ } else { open.to += B[j]; j++ }
    }
  }
  const left = [...why]
  return toNotes(text, edits).map((n) => {
    const k = left.findIndex((x) => x.from && (n.from.includes(x.from) || x.from.includes(n.from)) && (x.to.includes(n.to) || n.to.includes(x.to)))
    const reason = k >= 0 ? left.splice(k, 1)[0].why : ''
    return { ...n, why: reason || 'Dirapikan supaya kalimatnya lebih mengalir.' }
  })
}
