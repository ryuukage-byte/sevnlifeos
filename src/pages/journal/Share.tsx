import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { fullDate, iso, longDate } from '@/lib/dates'
import { createShare, join, logShare, revokeShare, sensitive, sharesOf, shareUrl, snapshot, type Piece } from '@/lib/journal/share'
import { supabase } from '@/lib/supabase'
import type { DailyJournal, JournalInsight, SharingPermission } from '@/lib/types'
import { Btn, Select, Sheet, Toggle, useToast } from '@/ui'

export function Share({ j, insights, onClose }: { j: DailyJournal; insights: JournalInsight[]; onClose: () => void }) {
  const toast = useToast()
  const [pieces, setPieces] = useState<Piece[]>(() => snapshot(j.narrative, insights)), [text, setText] = useState(() => join(pieces))
  const [sure, setSure] = useState(false), [days, setDays] = useState(7), [busy, setBusy] = useState(false)
  const shares = useLiveQuery(() => sharesOf(j.id), [j.id]) ?? []
  const warn = useMemo(() => sensitive(text), [text])
  const set = (t: string) => { setText(t); setSure(false) }
  const back = (i: number) => { const next = pieces.map((p, k) => (k === i ? { ...p, out: false } : p)); set(text === join(pieces) ? join(next) : `${text.trim()} ${pieces[i].text}`.trim()); setPieces(next) }
  const ok = sure && Boolean(text.trim())
  const copy = async (s: string, msg: string) => { try { await navigator.clipboard.writeText(s); toast(msg); return true } catch { toast('Peramban menolak menyalin. Tandai teksnya lalu salin sendiri.'); return false } }
  const download = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([`${longDate(j.date)}\n\n${text.trim()}\n`], { type: 'text/plain;charset=utf-8' })); a.download = `jurnal-${j.date}.txt`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); void logShare(j, 'Diunduh') }
  const native = async () => { try { await navigator.share({ title: longDate(j.date), text: text.trim() }); void logShare(j, 'Lembar bagikan perangkat') } catch (e) { if ((e as Error).name !== 'AbortError') toast('Tidak bisa dibagikan dari sini. Coba salin teksnya.') } }
  const link = async () => {
    setBusy(true)
    try { const r = await createShare(j, text.trim(), days); if (r.live) await copy(shareUrl(r.share.token), 'Tautan dibuat dan disalin'); else toast('Tautan dibuat, tetapi baru bisa dibuka setelah perangkat ini tersambung.'); setSure(false) }
    catch (e) { toast((e as Error).message) } finally { setBusy(false) }
  }
  const revoke = async (s: SharingPermission) => { setBusy(true); try { toast(await revokeShare(s) ? 'Tautan dicabut dan tidak bisa dibuka lagi' : 'Pencabutan belum terkirim. Tautan masih bisa dibuka sampai perangkat ini tersambung.') } catch (e) { toast((e as Error).message) } finally { setBusy(false) } }
  const removed = pieces.map((p, i) => ({ p, i })).filter((x) => x.p.out)
  return (
    <Sheet open onClose={onClose} title="Bagikan cerita">
      <p className="mb-3">Ini salinannya. Ubah sesukamu, cerita aslimu tidak ikut berubah.</p>
      <textarea aria-label="Salinan yang dibagikan" value={text} onChange={(e) => set(e.target.value)} rows={8} className="mb-4 w-full border-0 bg-paper px-4 py-3 font-serif text-[17px] leading-[1.75] text-ink" />
      {removed.length > 0 && <div className="mb-5"><p className="font-bold">{removed.length} kalimat dikeluarkan karena menyangkut pekerjaan atau orang lain</p><ul>{removed.map(({ p, i }) => <li key={i} className="border-b border-line py-2"><p className="font-serif text-ink2">{p.text}</p><Btn tone="text" onClick={() => back(i)}>Kembalikan</Btn></li>)}</ul></div>}
      {warn.length > 0 && <div className="mb-4 border-l-4 border-ink pl-4" role="status"><p className="font-bold">Periksa lagi sebelum dibagikan</p><ul>{warn.map((w) => <li key={w.label}>{w.label.charAt(0).toUpperCase() + w.label.slice(1)}: {w.found}</li>)}</ul></div>}
      <Toggle label="Aku sudah membacanya dan mau membagikannya" checked={sure} onChange={setSure} />
      <div className="my-3 flex flex-wrap items-center gap-x-5 gap-y-2">
        {typeof navigator.share === 'function' && <Btn disabled={!ok} onClick={native}>Bagikan dari perangkat</Btn>}
        <Btn tone="line" disabled={!ok} onClick={async () => { if (await copy(text.trim(), 'Teks disalin')) void logShare(j, 'Disalin') }}>Salin teks</Btn><Btn tone="text" disabled={!ok} onClick={download}>Unduh teks</Btn>
      </div>
      {supabase ? <div className="mt-6 border-t border-line pt-4">
        <Select label="Tautan berlaku selama" value={days} onChange={(e) => setDays(Number(e.target.value))}><option value={1}>1 hari</option><option value={7}>7 hari</option><option value={30}>30 hari</option></Select>
        <p className="mb-3 text-[14px] text-ink2">Siapa pun yang memegang tautannya bisa membaca salinan ini tanpa masuk akun.</p>
        <Btn tone="line" disabled={!ok || busy || j.is_demo} onClick={link}>Buat tautan</Btn>
        {j.is_demo && <p className="mt-2 text-[14px] text-ink2">Data contoh tidak dikirim ke server, jadi tidak punya tautan.</p>}
      </div> : <p className="text-[14px] text-ink2">Tautan baca tersedia setelah Supabase disetel. Sementara ini, bagikan teksnya.</p>}
      {shares.length > 0 && <div className="mt-6"><h3 className="border-b-2 border-ink pb-1">Tautan yang pernah dibuat</h3><ul>{shares.map((s) => { const dead = s.revoked_at ? 'Dicabut' : s.expires_at && Date.parse(s.expires_at) < Date.now() ? 'Sudah kedaluwarsa' : ''
        return <li key={s.id} className="border-b border-line py-2"><p>{dead || `Berlaku sampai ${s.expires_at ? fullDate(iso(new Date(s.expires_at))) : 'dicabut'}`}</p>{!dead && <div className="flex gap-6"><Btn tone="text" onClick={() => void copy(shareUrl(s.token), 'Tautan disalin')}>Salin tautan</Btn><Btn tone="text" className="text-hanko" disabled={busy} onClick={() => void revoke(s)}>Cabut</Btn></div>}</li> })}</ul></div>}
    </Sheet>
  )
}
