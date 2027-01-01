import { add, db, DEFAULT_SETTINGS, saveSettings, table, TABLES, type TableName } from './db'
import { addDays, monthOf, nowMin, range, today, weekday } from './dates'
import { dedupeKey } from './dedupe'
import type { BlockStatus, DomainId, InsightKind } from './types'
import { prayersFor } from './prayer'

/** Data contoh: lima minggu ke belakang dan satu minggu ke depan. Semua bertanda is_demo dan tidak pernah disinkronkan. */
export async function loadDemo() {
  const D = { is_demo: true }, t0 = today(), now = nowMin()
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)]
  const mk = (code: string, label: string, s: number, e: number, off = false) => add('shift_types', { ...D, code, label, start_min: s, end_min: e, commute_min: off ? 0 : 20, is_off: off })
  const [A, B, N, O] = await Promise.all([mk('A', 'Shift pagi', 420, 960), mk('B', 'Shift siang', 600, 1140), mk('N', 'Shift malam', 990, 1980), mk('O', 'Libur', 0, 0, true)])
  const g1 = await add('goals', { ...D, title: 'Lulus JLPT N2', description: 'Supaya bisa membaca catatan kerja tanpa kamus.', domain: 'knowledge', start_date: addDays(t0, -60), target_date: addDays(t0, 185), success_criteria: 'Sertifikat N2 di tangan', measurement_method: 'Skor try out bulanan', target_value: 180, current_value: 104, unit: 'poin', status: 'active' })
  const g2 = await add('goals', { ...D, title: 'Dana darurat enam bulan', description: '', domain: 'finance', start_date: addDays(t0, -90), target_date: addDays(t0, 270), success_criteria: 'Saldo tabungan mencapai target', measurement_method: 'Saldo akhir bulan', target_value: 600000, current_value: 215000, unit: 'yen', status: 'active' })
  const m1 = await add('milestones', { ...D, goal_id: g1.id, title: 'Selesai 1.000 kotoba N2', target_date: addDays(t0, 24), done_at: null, sort: 0 })
  await add('milestones', { ...D, goal_id: g1.id, title: 'Try out pertama di atas 110', target_date: addDays(t0, 60), done_at: null, sort: 1 })
  await add('milestones', { ...D, goal_id: g2.id, title: 'Separuh target tercapai', target_date: addDays(t0, 80), done_at: null, sort: 0 })
  const p1 = await add('projects', { ...D, goal_id: g1.id, milestone_id: m1.id, title: 'Kotoba N2 tahap satu', domain: 'knowledge', start_date: addDays(t0, -30), target_date: addDays(t0, 24), status: 'active' })
  const task = (title: string, domain: DomainId, duration_min: number, priority: 1 | 2 | 3, due: number | null, project_id: string | null = null) => add('tasks', { ...D, title, domain, duration_min, priority, energy: priority === 1 ? 'high' : 'medium', due_date: due === null ? null : addDays(t0, due), earliest_date: null, project_id, milestone_id: null, goal_id: project_id ? g1.id : null, status: 'open', done_at: null })
  await task('Ulangi kotoba bab 14 sampai 16', 'knowledge', 45, 1, 1, p1.id); await task('Kirim uang ke rumah', 'finance', 15, 1, 0); await task('Sunting video minggu ini', 'creation', 90, 2, 2); await task('Latihan dokkai panjang', 'knowledge', 60, 2, 5, p1.id)
  const r = (title: string, domain: DomainId, duration_min: number, weekdays: number[], at: number | null) => add('routines', { ...D, title, domain, duration_min, weekdays, preferred_start_min: at, energy: 'medium', only_days_off: false, active: true })
  await r('Belajar kotoba', 'knowledge', 40, [], null); await r('Latihan badan', 'health', 35, [1, 3, 5], null); await r('Telepon keluarga', 'social', 30, [0], 1200)
  const h1 = await add('habits', { ...D, title: 'Baca Al-Qur’an satu halaman', domain: 'deen', weekdays: [], active: true }), h2 = await add('habits', { ...D, title: 'Minum air dua liter', domain: 'health', weekdays: [], active: true })
  const bank = await add('accounts', { ...D, name: 'Bank gaji', currency: 'JPY', opening_balance: 180000 }), cash = await add('accounts', { ...D, name: 'Tunai', currency: 'JPY', opening_balance: 12000 })
  for (const [c, a] of [['Makan', 30000], ['Transport', 8000], ['Belanja', 15000]] as const) await add('budgets', { ...D, month: monthOf(t0), category: c, amount: a, currency: 'JPY' })
  await add('savings', { ...D, title: 'Dana darurat', target_amount: 600000, saved_amount: 215000, currency: 'JPY', target_date: addDays(t0, 270), goal_id: g2.id })

  const pattern = [A, A, O, B, N, O, A, B, B, O, N, O, A, O]
  const days = range(addDays(t0, -35), addDays(t0, 7))
  await db.transaction('rw', [...Object.keys(TABLES).map((k) => db.table(k)), db.outbox], async () => {
    for (const [i, date] of days.entries()) {
      const sh = pattern[i % pattern.length], afterNight = pattern[(i + pattern.length - 1) % pattern.length] === N
      await add('work_shifts', { ...D, date, shift_type_id: sh.id, note: '' })
      const st = (end: number, p = 0.86): BlockStatus => (date > t0 || (date === t0 && end > now) ? 'planned' : date === t0 && end > now - 90 ? 'planned' : rnd() < p ? 'done' : 'missed')
      const blk = (title: string, domain: DomainId, kind: 'sleep' | 'shift' | 'routine' | 'task' | 'event' | 'unplanned' | 'prayer', s: number, e: number, status: BlockStatus) => add('blocks', { ...D, date, start_min: s, end_min: e, title, domain, kind, status, source_id: null, locked: false, moved_to_date: null, note: '' })
      if (afterNight) await blk('Tidur setelah shift malam', 'health', 'sleep', 600, 960, st(960, 1))
      if (sh !== N) await blk('Tidur', 'health', 'sleep', 1380, 1380 + pick([360, 390, 420, 450]), st(1800, 1))
      if (!sh.is_off) await blk(sh.label, 'career', 'shift', sh.start_min, sh.end_min, st(sh.end_min, 1))
      const study = sh === A ? 1170 : sh === B ? 480 : afterNight ? 1140 : sh === N ? 780 : 570
      const len = pick([30, 40, 50, 60]), s1 = st(study + len, 0.8)
      await blk('Belajar kotoba', 'knowledge', 'routine', study, study + len, s1)
      if (s1 === 'done') await add('learning', { ...D, date, subject: 'Kotoba N2', duration_min: len, items: pick([15, 20, 25, 30]), source_app: 'sevnquest', origin: 'imported', verification: 'verified' })
      if ([1, 3, 5].includes(weekday(date)) && sh !== N) { const a = sh === A ? 1020 : 1200, s2 = st(a + 35, 0.65); await blk('Latihan badan', 'health', 'routine', a, a + 35, s2); if (s2 === 'done') await add('health', { ...D, date, kind: 'workout', title: 'Latihan badan', duration_min: 35, value: null, unit: '', origin: 'user', verification: 'verified' }) }
      if (sh.is_off && !afterNight) { await blk('Sunting video', 'creation', 'task', 780, 900, st(900, 0.75)); if (date < t0 && rnd() < 0.6) await blk(pick(['Jalan ke pasar ikan', 'Bantu teman pindahan', 'Ketemu kawan lama']), 'social', 'unplanned', 930, 1035, 'unplanned') }
      for (const p of prayersFor(date, DEFAULT_SETTINGS)) if ((date < t0 || (date === t0 && p.at_min + 15 < now)) && rnd() < 0.93) await blk(p.name, 'deen', 'prayer', p.at_min, p.at_min + 15, 'done')
      if (date > t0) continue
      if (rnd() < 0.8) await add('habit_logs', { ...D, habit_id: h1.id, date }); if (rnd() < 0.6) await add('habit_logs', { ...D, habit_id: h2.id, date })
      await add('health', { ...D, date, kind: 'sleep', title: 'Tidur', duration_min: pick([330, 360, 390, 420, 450]), value: null, unit: '', origin: 'user', verification: 'verified' })
      const spend = async (category: string, merchant: string, amount: number) => { const t = { date, kind: 'expense' as const, amount, currency: 'JPY' as const }; await add('transactions', { ...D, ...t, category, merchant, note: '', account_id: cash.id, to_account_id: null, receipt_id: null, source_app: 'lifeos', dedupe_key: dedupeKey(t), origin: 'user', verification: 'verified' }) }
      await spend('Makan', pick(['Supermarket', 'Konbini', 'Warung ramen']), pick([430, 680, 980, 1240, 1860])); if (rnd() < 0.3) await spend(pick(['Transport', 'Belanja', 'Hiburan']), pick(['Kereta', 'Toko 100 yen', 'Toko buku']), pick([220, 550, 1320, 2480]))
      if (date.endsWith('-25')) { const t = { date, kind: 'income' as const, amount: 172000, currency: 'JPY' as const }; await add('transactions', { ...D, ...t, category: 'Gaji', merchant: 'Gaji bulanan', note: '', account_id: bank.id, to_account_id: null, receipt_id: null, source_app: 'lifeos', dedupe_key: dedupeKey(t), origin: 'user', verification: 'verified' }) }
    }
    const story = (off: number, at: number, text: string) => add('entries', { ...D, date: addDays(t0, off), at_min: at, original_text: text, input_kind: 'text', tags: [], status: 'processed' })
    const e1 = await story(-1, 1210, 'Hari ini capek tapi senang. Ada penghuni yang biasanya diam, tiba tiba nyanyi waktu makan siang. Aku ikut tepuk tangan. Pulangnya beli onigiri dan teh 380 yen.')
    const ins = (title: string, kind: InsightKind, evidence: string, amount: number | null) => add('insights', { ...D, entry_id: e1.id, date: e1.date, kind, title, evidence, amount, currency: amount ? 'JPY' : null, duration_min: null, quantity: null, linked_id: null, origin: 'ai', verification: 'pending' })
    await ins('Onigiri dan teh', 'finance', 'beli onigiri dan teh 380 yen', 380); await ins('Penghuni bernyanyi saat makan siang', 'work', 'tiba tiba nyanyi waktu makan siang', null)
    await story(-3, 1290, 'Belajar kotoba 40 menit sebelum tidur. Kata 支える akhirnya nempel karena dipakai terus waktu membantu orang berdiri.')
    for (const [off, text] of [[-1, 'Siang itu ruang makan mendadak ramai. Seorang penghuni yang biasanya diam tiba-tiba bernyanyi, dan aku ikut bertepuk tangan. Badan capek, tetapi aku pulang dengan hati ringan sambil membawa onigiri dan teh.'], [-3, 'Malam ini aku belajar kotoba selama empat puluh menit. Kata 支える akhirnya menempel, karena setiap hari aku memakainya saat membantu orang berdiri.'], [-6, 'Hari libur yang pelan. Aku menyunting video sampai sore, lalu berjalan ke pasar ikan tanpa rencana apa pun.']] as const)
      await add('journals', { ...D, date: addDays(t0, off), narrative: text, key_events: [], reflections: [], open_questions: [], engine: 'local', edited: false, approved_at: new Date().toISOString() })
  })
  await saveSettings({ onboarded: true })
}
/** Hapus permanen semua baris contoh. Data asli tidak tersentuh. */
export async function clearDemo() {
  for (const k of Object.keys(TABLES) as TableName[]) await table(k).filter((r) => (r as { is_demo: boolean }).is_demo).delete()
}
export const hasDemo = async () => (await table('goals').filter((r) => r.is_demo).count()) + (await table('blocks').filter((r) => r.is_demo).count()) > 0
