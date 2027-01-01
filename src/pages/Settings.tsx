import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, getSettings, saveSettings, TABLES } from '@/lib/db'
import { clearDemo, hasDemo, loadDemo } from '@/lib/demo'
import { fromTimeInput, hm, today, toTimeInput } from '@/lib/dates'
import { prayersFor } from '@/lib/prayer'
import { clearDraft } from '@/lib/journal/draft'
import { supabase } from '@/lib/supabase'
import { syncNow } from '@/lib/sync'
import type { UserSettings } from '@/lib/types'
import { Btn, Field, Page, Section, Select, Sheet, Toggle, useToast } from '@/ui'

const CITIES: [string, number, number, string][] = [['Shizuoka', 34.9756, 138.3828, 'Asia/Tokyo'], ['Tokyo', 35.6895, 139.6917, 'Asia/Tokyo'], ['Nagoya', 35.1815, 136.9066, 'Asia/Tokyo'], ['Osaka', 34.6937, 135.5023, 'Asia/Tokyo'], ['Fukuoka', 33.5902, 130.4017, 'Asia/Tokyo'], ['Sapporo', 43.0618, 141.3545, 'Asia/Tokyo'], ['Jakarta', -6.2088, 106.8456, 'Asia/Jakarta'], ['Bandung', -6.9175, 107.6191, 'Asia/Jakarta'], ['Garut', -7.2279, 107.9087, 'Asia/Jakarta'], ['Surabaya', -7.2575, 112.7521, 'Asia/Jakarta'], ['Makassar', -5.1477, 119.4327, 'Asia/Makassar']]

export default function Settings() {
  const s = useLiveQuery(getSettings), demo = useLiveQuery(hasDemo), waiting = useLiveQuery(() => db.outbox.count()), last = useLiveQuery(() => db.meta.get('last_sync'))
  const toast = useToast()
  const [wipe, setWipe] = useState(false), [undemo, setUndemo] = useState(false)
  if (!s) return null
  const set = (c: Partial<UserSettings>) => void saveSettings(c)
  const exportAll = async () => {
    const out: Record<string, unknown> = { _app: 'sevnlifeos', _version: 1, _exported_at: new Date().toISOString() }
    // Lampiran (blob) ikut sebagai data URL supaya cadangannya utuh.
    for (const k of Object.keys(TABLES)) out[k] = await Promise.all((await db.table(k).toArray()).map(async (r) => (r.blob instanceof Blob ? { ...r, blob: await toDataUrl(r.blob) } : r)))
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(out)], { type: 'application/json' })); a.download = `sevnlifeos-${today()}.json`; a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 5000)
  }
  const importAll = async (file: File) => {
    try {
      let data: Record<string, any>
      try { data = JSON.parse(await file.text()) } catch { throw new Error('Berkas ini tidak bisa dibaca. Pastikan unduhannya selesai.') }
      if (data?._app !== 'sevnlifeos') throw new Error('Ini bukan cadangan Life OS. Untuk cadangan SevnTracker, buka Aplikasi.')
      const rows: [string, any][] = []
      for (const k of Object.keys(TABLES)) for (const r of data[k] ?? []) rows.push([k, typeof r.blob === 'string' ? { ...r, blob: await (await fetch(r.blob)).blob() } : r])
      let n = 0
      // Satu transaksi: berkas yang rusak di tengah tidak meninggalkan data setengah pulih.
      await db.transaction('rw', [...Object.keys(TABLES).map((k) => db.table(k)), db.outbox], async () => {
        for (const [k, row] of rows) {
          const cur = await db.table(k).get(row.id)
          if (cur && Date.parse(cur.updated_at) >= Date.parse(row.updated_at)) continue
          await db.table(k).put(row); await db.outbox.put({ key: `${k}:${row.id}`, table: k as never, row_id: row.id, queued_at: new Date().toISOString(), tries: 0, error: '' }); n++
        }
      })
      toast(`${n} baris dipulihkan`)
    } catch (e) { toast((e as Error).message) }
  }
  return (
    <Page title="Pengaturan">
      <Section title="Waktu salat">
        <Toggle label="Tampilkan waktu salat di kain" checked={s.prayer_enabled} onChange={(v) => set({ prayer_enabled: v })} />
        {s.prayer_enabled && <>
          <Select label="Kota" value={s.city} onChange={(e) => { const c = CITIES.find((x) => x[0] === e.target.value)!; set({ city: c[0], latitude: c[1], longitude: c[2], timezone: c[3] }) }}>
            {!CITIES.some((c) => c[0] === s.city) && <option>{s.city}</option>}{CITIES.map((c) => <option key={c[0]}>{c[0]}</option>)}
          </Select>
          <Select label="Metode hitung" value={s.prayer_method} onChange={(e) => set({ prayer_method: e.target.value as UserSettings['prayer_method'] })}>
            <option value="MuslimWorldLeague">Liga Dunia Muslim</option><option value="Singapore">Singapura, dekat dengan Kemenag</option><option value="UmmAlQura">Umm al-Qura</option><option value="Egyptian">Mesir</option><option value="Karachi">Karachi</option><option value="NorthAmerica">ISNA</option>
          </Select>
          <p className="mb-3 text-[14px] text-ink2">Hari ini: {prayersFor(today(), s).map((p) => `${p.name} ${hm(p.at_min)}`).join(', ')}. Cocokkan dengan jadwal masjid setempat.</p>
          <Toggle label="Sisihkan waktu salat Jumat" checked={s.friday_prayer} onChange={(v) => set({ friday_prayer: v })} />
        </>}
      </Section>
      <Section title="Tidur">
        <div className="grid grid-cols-2 gap-4">
          <Field label="Jam tidur biasa" type="time" value={toTimeInput(s.default_bedtime_min)} onChange={(e) => e.target.value && set({ default_bedtime_min: fromTimeInput(e.target.value) })} />
          <Field label="Lama tidur, jam" type="number" min={4} max={12} step={0.5} defaultValue={s.sleep_target_min / 60} hint="Antara 4 dan 12 jam." onChange={(e) => { const n = Number(e.target.value); if (n >= 4 && n <= 12) set({ sleep_target_min: Math.round(n * 60) }) }} onBlur={(e) => { const n = Number(e.target.value); if (!(n >= 4 && n <= 12)) e.target.value = String(s.sleep_target_min / 60) }} />
        </div>
        <p className="text-[14px] text-ink2">Waktu ini dijaga dari tugas dan rutinitas. Kalau jadwal kerja membuatnya tidak muat, tidurnya dipendekkan dan kamu diberi tahu. Setelah shift malam, tidurnya digeser ke pagi.</p>
      </Section>
      <Section title="Tampilan dan uang">
        <div className="grid grid-cols-2 gap-4">
          <Select label="Tema" value={s.theme} onChange={(e) => set({ theme: e.target.value as UserSettings['theme'] })}><option value="auto">Ikut perangkat</option><option value="light">Terang</option><option value="dark">Gelap</option></Select>
          <Select label="Mata uang utama" value={s.base_currency} onChange={(e) => set({ base_currency: e.target.value as UserSettings['base_currency'] })}><option>JPY</option><option>IDR</option><option>USD</option></Select>
        </div>
      </Section>
      <Section title="Akun dan sinkronisasi">{supabase ? <Account waiting={waiting ?? 0} last={last?.value as string | undefined} /> : <p>Semua data tersimpan di perangkat ini saja. Sinkronisasi menyala setelah alamat Supabase diisi di berkas <code>.env</code>; langkahnya ada di README.</p>}</Section>
      <Section title="AI">
        <Toggle label="Pakai AI untuk membaca cerita dan struk" hint={supabase ? 'Hanya teks atau foto yang sedang dibaca yang dikirim. Hasilnya selalu menunggu pengesahanmu.' : 'Perlu Supabase. Tanpa AI, cerita dibaca oleh aturan sederhana di perangkat ini.'} checked={s.ai_enabled && !!supabase} onChange={(v) => set({ ai_enabled: v && !!supabase })} />
      </Section>
      <Section title="Data">
        <div className="flex flex-wrap items-center gap-3">
          <Btn tone="line" onClick={exportAll}>Unduh cadangan</Btn>
          <label className="inline-grid min-h-11 cursor-pointer place-items-center border-2 border-ink px-5 text-[15px] font-bold focus-within:outline-3 focus-within:outline-offset-2">Pulihkan cadangan<input type="file" accept=".json,application/json" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) void importAll(f); e.target.value = '' }} /></label>
          {demo ? <Btn tone="line" onClick={() => setUndemo(true)}>Hapus data contoh</Btn> : <Btn tone="text" onClick={async () => { await loadDemo(); toast('Data contoh dimuat') }}>Muat data contoh</Btn>}
        </div>
        <div className="mt-8"><Btn tone="danger" onClick={() => setWipe(true)}>Hapus semua data di perangkat ini</Btn></div>
      </Section>
      <Sheet open={undemo} onClose={() => setUndemo(false)} title="Hapus data contoh?">
        <p className="mb-5">Semua baris contoh hilang permanen, termasuk yang sudah kamu ubah. Jadwal kerja yang kamu isi memakai jenis shift contoh dan centang di kebiasaan contoh ikut terhapus. Cerita dan transaksi yang kamu tulis sendiri tetap ada.</p>
        <div className="flex gap-3"><Btn tone="danger" onClick={async () => { await clearDemo(); setUndemo(false); toast('Data contoh dihapus') }}>Hapus data contoh</Btn><Btn tone="line" onClick={() => setUndemo(false)}>Batal</Btn></div>
      </Sheet>
      <Sheet open={wipe} onClose={() => setWipe(false)} title="Hapus semua data di perangkat ini?">
        <p className="mb-5">Semua rencana, jurnal, dan transaksi di perangkat ini hilang permanen, termasuk draf yang belum disimpan. {supabase && last ? `Kamu juga keluar dari akun di perangkat ini. Salinan di Supabase tidak ikut terhapus${waiting ? `, tetapi ${waiting} perubahan belum sempat terkirim ke sana` : ''}.` : 'Tidak ada salinan di tempat lain, jadi unduh cadangannya dulu kalau masih perlu.'}</p>
        <div className="flex gap-3"><Btn tone="danger" onClick={async () => { await clearDraft(); await supabase?.auth.signOut({ scope: 'local' }).catch(() => {}); await db.delete(); location.href = '/' }}>Hapus permanen</Btn><Btn tone="line" onClick={() => setWipe(false)}>Batal</Btn></div>
      </Sheet>
    </Page>
  )
}
const toDataUrl = (b: Blob) => new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result as string); r.onerror = () => no(r.error); r.readAsDataURL(b) })

function Account({ waiting, last }: { waiting: number; last?: string }) {
  const toast = useToast()
  const user = useLiveUser()
  const [email, setEmail] = useState(''), [sent, setSent] = useState(false), [busy, setBusy] = useState(false)
  if (user === undefined) return null
  if (!user) return sent ? <p>Tautan masuk sudah dikirim ke {email}. Buka di perangkat ini.</p> : (
    <form onSubmit={async (e) => { e.preventDefault(); setBusy(true); const { error } = await supabase!.auth.signInWithOtp({ email, options: { emailRedirectTo: location.origin + '/pengaturan' } }); setBusy(false); if (error) toast(error.message); else setSent(true) }}>
      <Field label="Email" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} hint="Kamu masuk lewat tautan di email, tanpa kata sandi." /><Btn type="submit" disabled={busy}>Kirim tautan masuk</Btn>
    </form>)
  return <>
    <p className="mb-3">Masuk sebagai {user}. {waiting ? `${waiting} perubahan menunggu dikirim.` : 'Semua perubahan sudah terkirim.'}{last ? ` Terakhir disinkronkan ${new Date(last).toLocaleString('id-ID')}.` : ''}</p>
    <div className="flex gap-3"><Btn tone="line" disabled={busy} onClick={async () => { setBusy(true); const r = await syncNow(); setBusy(false); toast(r.error ? `Belum semua terkirim: ${r.error}` : `${r.pushed} terkirim, ${r.pulled} diterima`) }}>Sinkronkan sekarang</Btn><Btn tone="text" onClick={() => supabase!.auth.signOut()}>Keluar</Btn></div>
  </>
}
function useLiveUser() {
  const [u, set] = useState<string | null | undefined>(undefined)
  useState(() => { supabase!.auth.getSession().then(({ data }) => set(data.session?.user.email ?? null)); supabase!.auth.onAuthStateChange((_e, s) => set(s?.user.email ?? null)) })
  return u
}
