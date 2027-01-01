import type { Currency, InsightKind } from '../types'
import { cap, clip, sentences, trimSpan, type Span } from './text'

/**
 * Pembaca lokal: aturan tetap, tanpa menebak.
 * - `evidence` selalu potongan persis dari teks asli.
 * - Yang belum jelas (jadi dibeli? yen atau rupiah?) menjadi pertanyaan, bukan catatan.
 */
export interface Draft {
  kind: InsightKind; title: string; evidence: string
  amount: number | null; currency: Currency | null; duration_min: number | null; quantity: string | null
}
export interface Question { text: string; evidence: string; options: { label: string; draft: Draft }[] }
export interface Extraction { insights: Draft[]; questions: Question[] }

// ---------- angka ----------
const UNITS: Record<string, number> = { satu: 1, dua: 2, tiga: 3, empat: 4, lima: 5, enam: 6, tujuh: 7, delapan: 8, sembilan: 9, sepuluh: 10, sebelas: 11, seratus: 100, seribu: 1000 }
const NW = '(?:satu|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan|sepuluh|sebelas|seratus|seribu|belas|puluh|ratus|ribu|juta)'
const WORDNUM = `${NW}(?:\\s+${NW})*`
const DIGITS = '\\d{1,3}(?:[.,]\\d{3})+(?!\\d)|\\d+(?:[.,]\\d{1,2})?'
const B0 = '(?<![\\p{L}\\p{N}.,])', B1 = '(?!\\p{L})'

export function wordNumber(s: string): number {
  let total = 0, cur = 0
  for (const w of s.toLowerCase().split(/\s+/)) {
    if (w in UNITS) cur += UNITS[w]
    else if (w === 'belas') cur += 10
    else if (w === 'puluh') cur = cur - (cur % 10) + (cur % 10) * 10
    else if (w === 'ratus') cur = cur - (cur % 10) + (cur % 10) * 100
    else if (w === 'ribu') { total += (cur || 1) * 1e3; cur = 0 }
    else if (w === 'juta') { total += (cur || 1) * 1e6; cur = 0 }
  }
  return total + cur
}
export function parseNumber(s: string): number {
  const t = s.trim()
  if (/^\d{1,3}([.,]\d{3})+$/.test(t)) return Number(t.replace(/[.,]/g, ''))
  if (/^[\d.,]+$/.test(t)) return Number(t.replace(',', '.'))
  return wordNumber(t)
}
const MULT: Record<string, number> = { ribu: 1e3, rb: 1e3, juta: 1e6, jt: 1e6 }
const CUR: Record<string, Currency> = { yen: 'JPY', '円': 'JPY', jpy: 'JPY', '¥': 'JPY', '￥': 'JPY', rupiah: 'IDR', rp: 'IDR', 'rp.': 'IDR', idr: 'IDR', dolar: 'USD', dollar: 'USD', usd: 'USD', $: 'USD', us$: 'USD' }

export interface Amount extends Span { amount: number; currency: Currency | null }
const AMOUNT = new RegExp([
  `(?<jman>\\d+(?:\\.\\d+)?)万(?:(?<jsen>\\d)千)?(?<jrest>\\d{1,4})?円`,
  `(?<jk>\\d)千円`,
  `(?<![\\p{L}\\p{N}])(?<pre>Rp\\.?|IDR|JPY|US\\$|\\$|[¥￥])\\s*(?<n1>${DIGITS})(?:\\s*(?<m1>ribu|rb|juta|jt)${B1})?`,
  `${B0}(?<n2>${DIGITS}|${WORDNUM})(?:\\s*(?<m2>ribu|rb|juta|jt))?\\s*(?:(?<u2>yen|rupiah|dolar|dollar|usd|jpy|idr)${B1}|(?<u3>円))`,
  `${B0}(?<n4>${DIGITS})\\s*(?<m4>ribu|rb|juta|jt)${B1}`,
  `${B0}(?<n5>${WORDNUM})${B1}`,
].join('|'), 'giu')

export function amounts(text: string): Amount[] {
  const out: Amount[] = []
  for (const m of text.matchAll(AMOUNT)) {
    const g = m.groups!; const at = { start: m.index, end: m.index + m[0].length }
    if (g.jman) out.push({ ...at, amount: Number(g.jman) * 1e4 + Number(g.jsen ?? 0) * 1e3 + Number(g.jrest ?? 0), currency: 'JPY' })
    else if (g.jk) out.push({ ...at, amount: Number(g.jk) * 1e3, currency: 'JPY' })
    else if (g.n1) out.push({ ...at, amount: parseNumber(g.n1) * (MULT[g.m1?.toLowerCase()] ?? 1), currency: CUR[g.pre.toLowerCase()] })
    else if (g.n2) out.push({ ...at, amount: parseNumber(g.n2) * (MULT[g.m2?.toLowerCase()] ?? 1), currency: CUR[(g.u2 ?? g.u3).toLowerCase()] })
    else if (!/^\s*(?:langkah|orang|kata|kotoba|kali|meter|kilo|km|kalori|kkal|tahun|hari|ekor|buah|halaman)/i.test(text.slice(at.end))) {
      // Ribuan tanpa mata uang: nilainya jelas, mata uangnya tidak.
      if (g.n4) out.push({ ...at, amount: parseNumber(g.n4) * MULT[g.m4.toLowerCase()], currency: null })
      else if (g.n5 && /ribu|juta/i.test(g.n5)) out.push({ ...at, amount: wordNumber(g.n5), currency: null })
    }
  }
  return out.filter((a) => a.amount > 0).map((a) => ({ ...a, amount: Math.round(a.amount * 100) / 100 }))
}

const SIGN: Record<Currency, RegExp> = { JPY: /yen|円|¥|￥|jpy/i, IDR: /rupiah|(?<!\p{L})rp|idr/iu, USD: /dolar|dollar|usd|\$/i }
/** Nominal dan mata uang dari AI hanya dipakai bila memang tertulis di kutipannya. Sisanya dikosongkan supaya pengguna yang mengisi. */
export function groundMoney<D extends { evidence: string; amount: number | null; currency: Currency | null }>(d: D): D {
  const seen = [...amounts(d.evidence).map((a) => a.amount), ...[...d.evidence.matchAll(new RegExp(DIGITS, 'gu'))].map((m) => parseNumber(m[0]))]
  const amount = d.amount !== null && seen.includes(d.amount) ? d.amount : null
  return { ...d, amount, currency: d.currency && SIGN[d.currency].test(d.evidence) ? d.currency : null }
}
export interface Duration extends Span { min: number }
const SMALL = '(?:satu|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan|sepuluh|sebelas|belas|puluh)'
const QTY = `\\d+(?:[.,]\\d+)?|${SMALL}(?:\\s+${SMALL})*`
const DURATION = new RegExp([
  `(?<jh>\\d+)時間(?:(?<jhm>\\d+)分|(?<half>半))?`, `(?<jm>\\d+)分(?!の)`,
  `${B0}(?<hh>setengah|seperempat|tiga perempat)\\s+jam${B1}`,
  `${B0}(?:(?<q>${QTY})\\s+setengah|(?<h>${QTY})|(?<se>se)(?=jam))\\s*jam${B1}(?:\\s+(?:lebih\\s+)?(?<hm>${QTY})\\s*(?:menit|mnt)${B1}|\\s+(?<h2>setengah)${B1})?`,
  `${B0}(?<m>${QTY})\\s*(?:menit|mnt)${B1}`,
].join('|'), 'giu')
export function durations(text: string): Duration[] {
  const out: Duration[] = []
  for (const m of text.matchAll(DURATION)) {
    const g = m.groups!, at = { start: m.index, end: m.index + m[0].length }
    // "dua jam lagi" dan "10 menit yang lalu" adalah waktu, bukan lama kegiatan. "jam 7 jam" juga bukan.
    if (/^\s*(?:lagi|(?:yang\s+)?lalu)(?!\p{L})/iu.test(text.slice(at.end)) || /(?:jam|pukul|telat|terlambat)\s*$/i.test(text.slice(0, at.start))) continue
    const n = (s: string) => (/\d/.test(s) ? Number(s.replace(',', '.')) : wordNumber(s))
    const min = g.jh ? Number(g.jh) * 60 + (g.half ? 30 : Number(g.jhm ?? 0)) : g.jm ? Number(g.jm)
      : g.hh ? { setengah: 30, seperempat: 15, 'tiga perempat': 45 }[g.hh.toLowerCase()]!
        : g.q ? n(g.q) * 60 + 30 : g.se ? 60 + (g.h2 ? 30 : g.hm ? n(g.hm) : 0) : g.h ? n(g.h) * 60 + (g.h2 ? 30 : g.hm ? n(g.hm) : 0) : n(g.m)
    if (min > 0 && min <= 1440) out.push({ ...at, min: Math.round(min) })
  }
  return out
}

// ---------- kata kunci ----------
const w = (s: string) => new RegExp(`(?<![\\p{L}\\p{N}-])(?:${s})(?![\\p{L}\\p{N}])`, 'giu')
const SPEND = w('beli(?:in|kan|nya)?|membeli(?:kan)?|jajan|bayar(?:in)?|membayar|menghabiskan|belanja|ongkos|top ?up|isi saldo|traktir|mentraktir|kirim uang|mengirim uang|transfer|sedekah|donasi|(?:ber)?langganan|sewa')
const SPEND_WEAK = w('habis|keluar')
const SPEND_JA = /買(?:った|いました|い)|払(?:った|いました)|購入/
const EARN = w('gaji(?:an)?|dapa?e?t|terima|menerima|bonus|thr|dikasih|dikirimi|refund|jual(?:an)?|menjual|laku')
const EARN_JA = /給料|もらっ|もらいました/
const DOUBT = w('tidak|nggak|enggak|gak|ga|belum|mau|ingin|pengen|pengin|hampir|nyaris|rencana(?:nya)?|kalau|kalo|besok|nanti|andai|batal|harga(?:nya)?|diskon|potongan|promo|hemat|kurang|target|ditraktir|utang|hutang|pinjam|minjam|dipinjam|dipinjami|kembalian|kembali|seandainya|biasanya')
const NEG = w('tidak|nggak|enggak|gak|ga|belum|tanpa|batal|gagal|susah|sulit|kurang|mau|ingin|pengen|pengin|harus|rencana(?:nya)?|besok|nanti|kalau|kalo|lupa|malas|males|semoga|biar|supaya|jangan|jarang')
const OTHERS = w('penghuni|pasien|lansia|teman(?:ku)?|kawan(?:ku)?|ibu(?:ku)?|bapak|ayah(?:ku)?|adik(?:ku)?|kakak(?:ku)?|dia|ia|mereka|kakek|nenek|anak(?:nya)?|beliau|orang|bu|pak|mbak|mas|\\p{L}+[- ]san')
const TEMPORAL = /(?:sebelum|setelah|sesudah|sehabis|habis|abis|waktu|saat|ketika|pas|pulang|selesai|sejak|jam|menjelang)\s*$/i
const NEVER = /(?:ruang|ruangan|tempat|jam|waktu|bangun|teman|jadwal|kamar|obat|baju)\s*$/i

const KEYS: [InsightKind, RegExp, boolean][] = [
  ['sleep', w('tidur(?:nya|an)?|ketiduran|tertidur'), true], ['sleep', /寝(?:た|ました)|睡眠/g, false],
  ['activity', w('olahraga|olah raga|berolahraga|lari(?: pagi| sore| malam)?|jogging|joging|nge-?gym|gym|push[- ]?up|sit[- ]?up|plank|renang|berenang|sepedaan|bersepeda|jalan kaki|berjalan kaki|yoga|angkat beban|latihan (?:badan|fisik|beban)|workout|senam|futsal|badminton|bulu tangkis|basket|hiking|mendaki'), true],
  ['activity', /運動|ジョギング|散歩|筋トレ/g, true],
  ['learning', w('belajar|menghafal(?:kan)?|ngafalin|hafalin|hafalan|latihan soal|(?:meng)?ulang(?:i)? (?:kotoba|kanji|bunpou|pelajaran|materi)|(?:mem)?baca buku|dokkai|choukai'), true],
  ['learning', w('kotoba|kanji|bunpou|jlpt|try ?out'), false], ['learning', /勉強|復習/g, true],
  ['nutrition', w('sarapan|makan(?: (?:siang|malam|pagi))?|minum|ngemil|sahur|buka puasa'), true], ['nutrition', /食べ(?:た|ました)|飲(?:んだ|みました)|(?:朝|昼|晩)ご飯/g, true],
]
const WORK = w('shift|dinas|lembur|bekerja|kerja(?! sama| kelompok| bakti)|penghuni|pasien|lansia|memandikan|mandiin|rapat|atasan|rekan kerja|kaigo|panti'), WORK_JA = /利用者|入居者|夜勤|早番|遅番|日勤|残業|仕事|介護|申し送り/
const WHO = '(?:sama|dengan|teman|kawan|keluarga|ibu|bapak|adik|kakak|tetangga|mama|rumah)(?!\\p{L})'
// Peka huruf besar: "ketemu Budi" adalah orang, "kuncinya ketemu di tas" bukan.
const SOCIAL = new RegExp(`(?<![\\p{L}\\p{N}-])(?:(?:[Kk]etemu(?:an)?|[Bb]ertemu|[Tt]elepon(?:an)?|[Nn]elepon|[Nn]elpon|[Mm]enelepon)(?=\\s+(?:${WHO}|\\p{Lu}))|(?:[Mm]akan|[Jj]alan|[Mm]ain|[Pp]ergi) (?:bareng|bersama)|[Nn]gobrol|[Mm]engobrol|[Nn]ongkrong|[Vv]ideo ?call|[Kk]umpul)(?![\\p{L}\\p{N}])`, 'gu'), SOCIAL_JA = /会(?:った|いました)|話(?:した|しました)|電話(?:した|しました)/
const SPIRIT = w('(?:salat|sholat|solat|shalat)(?: (?:subuh|zuhur|dzuhur|asar|ashar|magrib|maghrib|isya|jumat|duha|dhuha|tahajud|tarawih|id))?|tahajud|mengaji|ngaji|tilawah|(?:mem)?baca al-?qur.?an|(?:mem)?baca quran|puasa|sedekah|zikir|dzikir|berzikir|berdoa|jumatan|tarawih'), SPIRIT_JA = /お祈り|礼拝/
const REFLECT = w('merasa|rasanya|bersyukur|syukur|alhamdulillah|senang|seneng|sedih|capek|capai|lelah|bangga|kangen|rindu|sadar|menyadari|ternyata|pelajaran|kecewa|takut|khawatir|cemas|marah|kesal|bahagia|terharu|semoga|malu|lega|gugup|menyesal|nyesel'), REFLECT_JA = /嬉しい|嬉しかった|疲れた|楽しかった|悲しい|寂しい|悔しい/

const hit = (re: RegExp, s: string) => { re.lastIndex = 0; const r = re.test(s); re.lastIndex = 0; return r }
const last = (re: RegExp, s: string) => { const m = [...s.matchAll(re)]; return m[m.length - 1] }

/** Pecah kalimat menjadi anak kalimat, supaya "belajar 40 menit, lalu tidur" tidak tertukar. */
function pieces(text: string, s: Span): Span[] {
  const body = text.slice(s.start, s.end), out: Span[] = []; let from = 0
  for (const m of body.matchAll(/[,;]\s+|、|\s+(?=(?:lalu|terus|kemudian|habis itu|setelah itu|sambil|tapi|tetapi|sebelum|setelah|sesudah|waktu|saat|ketika|pas|dan (?=\p{L}*(?:tidur|belajar|olahraga|lari)))\s)/giu)) {
    out.push(trimSpan(text, s.start + from, s.start + m.index)); from = m.index + m[0].length
  }
  out.push(trimSpan(text, s.start + from, s.end))
  return out.filter((p) => p.end > p.start)
}
const LEAD = /^(?:dan|lalu|terus|kemudian|sama|plus|juga|tadi|aku|saya|di|ke|untuk|buat|uang|seharga|harganya|cuma|hanya|sekitar|kira-kira|kurang lebih|total(?:nya)?|sebesar|habis itu|setelah itu|selama|sampai|,)(?=\s|$|,)\s*/i
const TAIL = /(?:^|\s+)(?:dan|lalu|terus|seharga|harganya|cuma|hanya|sekitar|kira-kira|kurang lebih|total(?:nya)?|sebesar|habis|untuk|buat|selama|sampai|dengan|di|ke|,|itu)$|[\s.,!?;:。、…]+$/i
function tidy(s: string) {
  let t = s.replace(/\s+/g, ' ').trim()
  for (let i = 0; i < 6; i++) { const n = t.replace(LEAD, '').replace(TAIL, '').trim(); if (n === t) break; t = n }
  return t
}
const draft = (kind: InsightKind, title: string, evidence: string, x: Partial<Draft> = {}): Draft => ({ kind, title: cap(clip(title || evidence)), evidence, amount: null, currency: null, duration_min: null, quantity: null, ...x })
const stripEnd = (s: string) => s.replace(/[\s.,!?;:。、！？…]+$/u, '')

// ---------- uang ----------
function readMoney(text: string, s: Span, out: Extraction) {
  const body = text.slice(s.start, s.end), list = amounts(body)
  let from = 0, inherited = false, sum = 0
  for (const [i, a] of list.entries()) {
    const before = body.slice(from, a.start), after = body.slice(a.end, list[i + 1]?.start ?? body.length)
    const strong = last(SPEND, before), earn = last(EARN, before), weak = last(SPEND_WEAK, before)
    const verb = earn && (!strong || earn.index > strong.index) ? earn : strong ?? weak
    const ja = SPEND_JA.test(body) || EARN_JA.test(body)
    const purpose = after.match(/^\s*(?:untuk|buat)\s+[^,;.]+/i)
    // Tanpa kata kerja: ambil anak kalimat terakhir sebelum angka.
    const tail = before.match(/[^,;、]*$/)![0], tailAt = a.start - tail.length
    let st = verb ? from + verb.index : tailAt
    while (st < a.start && /[\s,;、]/.test(body[st])) st++
    if (!verb) { const lead = body.slice(st, a.start).match(/^(?:(?:dan|sama|plus|lalu|terus|kemudian)\s+)+/i); if (lead) st += lead[0].length }
    const end = purpose ? a.end + purpose[0].length : ja && list.length === 1 ? body.length : a.end
    const evidence = stripEnd(body.slice(ja && list.length === 1 ? 0 : st, end))
    const core = `${body.slice(verb ? st + verb[0].length : st, a.start)} ${purpose ? purpose[0] : ''}`
    const income = Boolean(earn && verb === earn) || EARN_JA.test(body)
    const label = tidy(core.replace(SPEND_WEAK, ' ')) || (income ? cap(stripEnd(verb?.[0] ?? 'Pemasukan')) : verb && !/^habis|keluar$/i.test(verb[0]) ? cap(verb[0]) : 'Pengeluaran')
    const approx = /(?:sekitar|kira-kira|kurang lebih|hampir)\s*$/i.test(before)
    const d = draft('finance', ja && list.length === 1 ? stripEnd(body) : label, evidence, { amount: a.amount, currency: a.currency, quantity: approx ? 'sekitar' : null })
    const ctx = before + ' ' + (hit(w('kembalian|kembali|ditraktir'), body) ? 'kembalian' : '')
    from = a.end
    if (/kembalian(?:nya)?\s*$/i.test(before.trim())) continue
    if (/(?:total(?:nya)?|semuanya|jumlahnya)\s*(?:jadi|habis)?\s*$/i.test(before.trim()) && i > 0) {
      if (sum === a.amount) continue
      out.questions.push({ text: `"${evidence}" itu jumlah dari semua belanja tadi, atau belanja lain?`, evidence, options: [{ label: 'Belanja lain', draft: d }] }); continue
    }
    const doubtful = hit(DOUBT, ctx.replace(/hampir\s*$/i, approx && verb ? '' : '$&')) || (a.currency === null && !verb && !inherited)
    const shortNote = !verb && !ja && !purpose && body.slice(st, a.start).trim().split(/\s+/).filter(Boolean).length > 5
    if (doubtful || (shortNote && !inherited)) out.questions.push({ text: `"${evidence}": uangnya jadi keluar atau tidak?`, evidence, options: [{ label: 'Ya, catat', draft: d }] })
    else { out.insights.push(d); sum += a.amount }
    inherited = Boolean(verb) || inherited
  }
  // Angka polos sesudah "bayar/habis": nilainya ada, mata uangnya tidak disebut.
  if (!list.length && !hit(DOUBT, body)) for (const m of body.matchAll(new RegExp(`(?<!\\p{L})(?:bayar|membayar|habis|seharga)\\s+(?:[\\p{L}]+\\s+){0,4}?(?<n>\\d{3,}|\\d{1,3}(?:[.,]\\d{3})+)(?![\\d\\p{L}]|\\s*(?:jam|menit|langkah|kata|orang|kali|halaman|km|meter))`, 'giu'))) {
    const evidence = m[0], amount = parseNumber(m.groups!.n), title = tidy(evidence.replace(m.groups!.n, '').replace(/^\S+/, '')) || 'Pengeluaran'
    out.questions.push({ text: `"${evidence}" itu dalam yen atau rupiah?`, evidence, options: (['JPY', 'IDR'] as const).map((c) => ({ label: c === 'JPY' ? 'Yen' : 'Rupiah', draft: draft('finance', title, evidence, { amount, currency: c }) })) })
  }
}

// ---------- tidur, gerak, belajar, makan ----------
function readDoing(text: string, p: Span, out: Extraction) {
  const body = text.slice(p.start, p.end), ds = durations(body), money = amounts(body)
  const ks = KEYS.flatMap(([kind, re, strong]) => [...body.matchAll(re)].map((m) => ({ kind, strong, at: m.index, end: m.index + m[0].length, word: m[0] }))).sort((a, b) => a.at - b.at || b.end - a.end)
  const used = new Set<Duration>(); let prev: (typeof ks)[number] | null = null, prevEnd = 0
  for (const [i, k] of ks.entries()) {
    if (prev && k.kind === prev.kind && k.at < prevEnd) continue
    const before = body.slice(0, k.at), nextK = ks.slice(i + 1).find((o) => o.kind !== k.kind && o.at >= k.end)
    const limit = nextK?.at ?? body.length
    const d = ds.find((x) => !used.has(x) && x.start >= k.end && x.end <= limit) ?? ds.findLast((x) => !used.has(x) && x.end <= k.at && x.start >= prevEnd)
    if (NEVER.test(before) || hit(NEG, before) || hit(OTHERS, before) || /^\s*(?:waktu|hati|biaya|tempat)/i.test(body.slice(k.end))) continue
    if (TEMPORAL.test(before) && !(d && d.start >= k.end && d.start - k.end < 24)) continue
    if (!d && (!k.strong || k.kind === 'sleep')) continue
    if (k.kind === 'activity' && /^\s*(?:ke|dari)(?!\p{L})/iu.test(body.slice(k.end)) && /^lari/i.test(k.word) && !d) continue
    if (d) used.add(d)
    let end = Math.min(limit, money.find((m) => m.start >= k.end)?.start ?? body.length)
    if (d) end = Math.max(d.start > k.at ? (body.slice(d.end, end).trim().split(/\s+/).length <= 5 ? end : d.end) : end, d.end)
    const at = trimSpan(body, d && d.start < k.at ? d.start : k.at, end)
    let evidence = stripEnd(body.slice(at.start, at.end))
    for (let n = 0; n < 3; n++) evidence = stripEnd(evidence.replace(/\s+(?:dan|lalu|aku|saya|terus|yang|cuma|seharga|harganya|habis)$/i, ''))
    const items = k.kind === 'learning' ? evidence.match(/\d+\s*(?:kotoba|kata|kanji|soal|bunpou|halaman)(?!\p{L})/iu)?.[0] ?? null : null
    let title = tidy(d ? evidence.replace(body.slice(d.start, d.end), ' ') : evidence)
    // Jumlah dan tempat ada di kutipan; judulnya cukup kegiatannya.
    if (k.kind === 'learning' || k.kind === 'activity') title = tidy(title.replace(/\d+\s*(?=kotoba|kata|kanji|soal|bunpou|halaman)/iu, '').replace(/\s+di(?:\s+\p{L}+|rumah|kamar|kelas|taman)(?:\s+\p{L}+)*$/iu, '')) || title
    out.insights.push(draft(k.kind, k.kind === 'sleep' ? 'Tidur' : title || k.word, evidence, { duration_min: d?.min ?? null, quantity: items }))
    prev = k; prevEnd = Math.max(at.start + evidence.length, k.end)
  }
}

/** "tidur jam 23.00, bangun jam 6": dihitung bila jelas, ditanyakan bila "jam 11" bisa pagi atau malam. */
function readClock(text: string, out: Extraction) {
  if (out.insights.some((i) => i.kind === 'sleep')) return
  const clock = (verb: string) => [...text.matchAll(new RegExp(`(?<!\\p{L})${verb}(?:nya)?\\s+(?:baru\\s+)?(?:jam|pukul)\\s+(?<h>\\d{1,2})(?:[.:](?<m>\\d{2}))?(?:\\s+(?<p>malam|pagi|siang|sore|dini hari))?`, 'giu'))]
  const a = clock('tidur')[0], b = clock('bangun(?: tidur)?')[0]
  if (!a || !b || hit(NEG, text.slice(0, a.index).split(/[.\n]/).pop()!)) return
  const min = (m: RegExpMatchArray, night: boolean) => { const g = m.groups!; let h = Number(g.h); const p = g.p?.toLowerCase(); if (h < 12 && (p === 'sore' || (p === 'malam' && h >= 5) || (!p && night && h >= 7))) h += 12; if (h === 12 && (p === 'malam' || (!p && night))) h = 24; return h * 60 + Number(g.m ?? 0) }
  const s = min(a, true), e = min(b, false), len = (e - (s % 1440) + 1440) % 1440
  if (len < 120 || len > 840) return
  const st = Math.min(a.index, b.index), en = Math.max(a.index + a[0].length, b.index + b[0].length)
  const evidence = en - st <= 160 ? text.slice(st, en) : a[0], d = draft('sleep', 'Tidur', evidence, { duration_min: len })
  const sure = a.groups!.p || Number(a.groups!.h) >= 13 || Number(a.groups!.h) < 7
  if (sure) out.insights.push(d)
  else { const hh = Math.floor(len / 60), mm = len % 60; out.questions.push({ text: `Tidurmu kira-kira ${hh} jam${mm ? ` ${mm} menit` : ''}, dari malam sampai pagi?`, evidence, options: [{ label: 'Ya, benar', draft: d }] }) }
}

export function extractLocal(text: string): Extraction {
  const out: Extraction = { insights: [], questions: [] }
  let thoughts = 0
  for (const s of sentences(text)) {
    const body = text.slice(s.start, s.end), whole = stripEnd(body)
    if (!whole) continue
    readMoney(text, s, out)
    for (const p of pieces(text, s)) {
      readDoing(text, p, out)
      const part = stripEnd(text.slice(p.start, p.end))
      for (const [kind, re, ja] of [['social', SOCIAL, SOCIAL_JA], ['spiritual', SPIRIT, SPIRIT_JA]] as const) {
        const m = [...part.matchAll(re)][0], at = m?.index ?? part.search(ja)
        if (at < 0 || hit(NEG, part.slice(0, at)) || (m && TEMPORAL.test(part.slice(0, at)))) continue
        if (kind === 'spiritual' && hit(OTHERS, part.slice(0, at))) continue
        const ev = m ? part.slice(at) : part
        out.insights.push(draft(kind, tidy(ev), ev, { duration_min: durations(ev)[0]?.min ?? null }))
      }
    }
    const wm = [...body.matchAll(WORK)].find((m) => !TEMPORAL.test(body.slice(0, m.index)) && !hit(w('libur|tidak|nggak|gak'), body.slice(0, m.index)))
    if (wm || WORK_JA.test(body)) out.insights.push(draft('work', tidy(whole), whole, { duration_min: wm && /lembur|shift|kerja/i.test(wm[0]) ? durations(body.slice(wm.index)).filter((d) => d.start < 20)[0]?.min ?? null : null }))
    const rm = [...body.matchAll(REFLECT)][0]
    if (thoughts < 4 && ((rm && !hit(OTHERS, body.slice(0, rm.index))) || REFLECT_JA.test(body))) { thoughts++; out.insights.push(draft('reflection', whole, whole)) }
  }
  readClock(text, out)
  const seen = new Set<string>()
  out.insights = out.insights.filter((d) => { const k = `${d.kind}|${d.evidence}|${d.amount}`; return d.evidence && text.includes(d.evidence) && !seen.has(k) && seen.add(k) }).slice(0, 30)
  return out
}

// ---------- tebakan awal untuk formulir (pengguna tetap memilih) ----------
export const looksIncome = (evidence: string) => { const e = last(EARN, evidence), s = last(SPEND, evidence); return EARN_JA.test(evidence) || Boolean(e && !s) }
const CATS: [string, RegExp][] = [
  ['Makan', /onigiri|teh|kopi|susu|roti|nasi|ramen|makan|minum|jajan|bento|konbini|sarapan|sayur|buah|telur|ayam|daging|ikan|mie|soba|udon|snack|cemilan|supermarket|弁当|おにぎり|コーヒー|食/i],
  ['Transport', /kereta|bus|bis|taksi|parkir|bensin|tiket kereta|suica|shinkansen|ojek|ongkos|電車|バス/i],
  ['Tagihan', /listrik|air|gas|internet|wifi|pulsa|paket data|sewa|kos|asuransi|pajak|langganan|tagihan/i],
  ['Kesehatan', /obat|dokter|klinik|rumah sakit|vitamin|masker|gigi|薬|病院/i],
  ['Belajar', /buku|kursus|jlpt|ujian|les|kelas|alat tulis|本/i],
  ['Keluarga', /ibu|bapak|adik|kakak|keluarga|rumah|kirim uang|orang tua/i],
  ['Hiburan', /film|bioskop|game|karaoke|konser|main|映画/i],
  ['Belanja', /baju|sepatu|celana|jaket|sabun|sampo|toko 100|daiso|belanja|uniqlo/i],
]
export const guessCategory = (s: string) => CATS.find(([, re]) => new RegExp(`(?<!\\p{L})(?:${re.source})`, 'iu').test(s))?.[0] ?? 'Lainnya'
