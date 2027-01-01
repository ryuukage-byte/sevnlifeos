import { useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { add, db, table, uid } from '@/lib/db'
import { fromTimeInput, longDate, nowMin, today, toTimeInput } from '@/lib/dates'
import { clearDraft, loadDraft, loadFiles, saveDraft, saveFiles, shrink, sizeText, type Draft, type DraftFile } from '@/lib/journal/draft'
import { processEntry } from '@/lib/journal/store'
import { Btn, Field, Toggle, useToast } from '@/ui'
import { usePreview } from './Attachment'

interface Recog { lang: string; continuous: boolean; interimResults: boolean; start(): void; stop(): void; abort(): void; onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null; onerror: ((e: { error: string }) => void) | null; onend: (() => void) | null }
const win = window as unknown as Record<string, (new () => Recog) | undefined>
const Speech = win.SpeechRecognition ?? win.webkitSpeechRecognition
const blank = (date: string): Draft => ({ id: uid(), text: '', tags: '', date, time: '', voice: false, receipt: false })
const MAX = 20_000_000

export default function Write() {
  const [sp] = useSearchParams(), nav = useNavigate(), toast = useToast()
  const asked = /^\d{4}-\d{2}-\d{2}$/.test(sp.get('hari') ?? '') && sp.get('hari')! <= today() ? sp.get('hari')! : ''
  const [d, setD] = useState<Draft>(() => { const old = loadDraft(); return old ? { ...old, date: asked || old.date } : blank(asked) })
  const [files, setFiles] = useState<DraftFile[]>([]), [ready, setReady] = useState(false)
  const [kept, setKept] = useState(true), [listening, setListening] = useState<'' | 'id-ID' | 'ja-JP'>(''), [interim, setInterim] = useState(''), [working, setWorking] = useState(false)
  const area = useRef<HTMLTextAreaElement>(null), rec = useRef<Recog | null>(null), saving = useRef(false)
  const set = (c: Partial<Draft>) => setD((p) => ({ ...p, ...c }))

  useEffect(() => { document.title = 'Tulis | SevnSoul'; void loadFiles().then((f) => { setFiles((p) => [...f, ...p.filter((x) => !f.some((y) => y.id === x.id))]); setReady(true) }); const el = area.current; if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length) } return () => rec.current?.abort() }, [])
  // Disimpan tiap huruf: menutup aplikasi kapan pun tidak menghilangkan tulisan.
  useEffect(() => { if (saving.current) return; if (d.text || d.tags) setKept(saveDraft(d)); else if (loadDraft()) saveDraft(d) }, [d])
  useEffect(() => { if (ready && !saving.current) void saveFiles(files) }, [files, ready])
  useEffect(() => { const el = area.current; if (el) { el.style.height = 'auto'; el.style.height = `${el.scrollHeight}px` } }, [d.text])

  const dictate = (lang: 'id-ID' | 'ja-JP') => {
    if (listening) { rec.current?.stop(); return }
    if (!Speech) return
    const r = new Speech(); rec.current = r
    r.lang = lang; r.continuous = true; r.interimResults = true
    r.onresult = (e) => {
      let soft = ''
      for (let i = e.resultIndex; i < e.results.length; i++) { const t = e.results[i][0].transcript; if (e.results[i].isFinal) setD((p) => ({ ...p, voice: true, text: p.text + (p.text && !/\s$/.test(p.text) && lang === 'id-ID' ? ' ' : '') + t.trim() })); else soft += t }
      setInterim(soft)
    }
    r.onerror = (e) => { if (e.error !== 'aborted') toast(({ 'not-allowed': 'Mikrofon belum diizinkan. Buka izin situs di peramban.', network: 'Dikte butuh internet.', 'no-speech': 'Tidak ada suara yang terdengar.' } as Record<string, string>)[e.error] ?? 'Dikte berhenti. Tulisanmu aman.') }
    r.onend = () => { setListening(''); setInterim(''); rec.current = null }
    try { r.start(); setListening(lang) } catch { toast('Dikte tidak bisa dimulai di peramban ini.') }
  }
  const attach = async (list: File[]) => {
    if (!list.length) return
    setWorking(true)
    for (const f of list) {
      const blob = await shrink(f)
      if (blob.size > MAX) { toast(`${f.name} terlalu besar (${sizeText(blob.size)}). Batasnya 20 MB.`); continue }
      setFiles((p) => [...p, { id: uid(), name: f.name, blob }])
    }
    setWorking(false)
  }
  const can = Boolean(d.text.trim() || files.length)
  const save = async () => {
    if (!can || saving.current) return
    saving.current = true; rec.current?.stop()
    const date = d.date || today(), image = files.some((f) => f.blob.type.startsWith('image/'))
    try {
      await db.transaction('rw', [db.table('entries'), db.table('attachments'), db.outbox], async () => {
        // id sudah ditentukan sejak draf: simpan dua kali tidak membuat dua catatan.
        if (await table('entries').get(d.id)) return
        await add('entries', { id: d.id, date, at_min: d.time ? fromTimeInput(d.time) : nowMin(), original_text: d.text, input_kind: d.receipt && image ? 'receipt' : d.voice ? 'voice' : image && !d.text.trim() ? 'image' : 'text', tags: [...new Set(d.tags.split(/[,#\n]/).map((t) => t.trim()).filter(Boolean))], status: 'saved' })
        for (const f of files) await add('attachments', { id: f.id, entry_id: d.id, name: f.name, mime: f.blob.type || 'application/octet-stream', size: f.blob.size, blob: f.blob, storage_path: null })
      })
      void clearDraft()
      void processEntry(d.id).catch(() => undefined)
      toast('Ceritamu tersimpan'); nav(`/jurnal/${date}`)
    } catch (e) { saving.current = false; toast(`Belum tersimpan: ${(e as Error).message}. Tulisanmu masih di sini.`) }
  }
  const n = d.text.trim() ? d.text.trim().split(/\s+/).length : 0

  return (
    <main className="mx-auto w-full max-w-3xl px-4 pb-32 pt-5 md:pb-12">
      <header className="mb-3 flex items-baseline justify-between gap-4"><h1 className="text-[1.375rem]">{longDate(d.date || today())}</h1><span className="text-right text-[13px] text-ink2" role="status">{!kept ? 'Draf tidak bisa disimpan di perangkat ini' : n ? `${n} kata, draf tersimpan` : ''}</span></header>
      <div className="cursor-text bg-paper px-5 pb-8 pt-6 md:px-10 md:pt-9" onClick={() => area.current?.focus()}>
        <textarea ref={area} autoFocus aria-label="Cerita hari ini" value={d.text} onChange={(e) => set({ text: e.target.value })} placeholder="Apa yang terjadi hari ini?" spellCheck={false}
          className="block min-h-[54dvh] w-full resize-none overflow-hidden border-0 bg-transparent p-0 font-serif text-[19px] leading-[1.85] text-ink outline-none placeholder:text-ink2" />
        {interim && <p className="font-serif text-[19px] text-ink2" aria-live="polite">{interim}</p>}
        {files.length > 0 && <ul className="mt-5 flex flex-wrap gap-4">{files.map((f) => <FileItem key={f.id} f={f} onRemove={() => setFiles((p) => p.filter((x) => x.id !== f.id))} />)}</ul>}
      </div>
      <div className="sticky bottom-[calc(59px+env(safe-area-inset-bottom))] z-10 flex flex-wrap items-center gap-x-5 gap-y-1 bg-ground py-3 md:bottom-0">
        <Btn disabled={!can || working} onClick={save}>Simpan cerita</Btn>
        {Speech && (listening ? <Btn tone="line" onClick={() => dictate(listening)}>Berhenti mendikte</Btn> : <Btn tone="text" onClick={() => dictate('id-ID')}>Dikte</Btn>)}
        <label className="relative grid min-h-11 cursor-pointer place-items-center px-1 text-[15px] font-bold underline decoration-2 underline-offset-4 focus-within:outline-3 focus-within:outline-ai">{working ? 'Menyiapkan…' : 'Foto atau berkas'}<input type="file" multiple accept="image/*,application/pdf,audio/*" className="absolute inset-0 w-full cursor-pointer opacity-0" aria-label="Tambah foto atau berkas" onChange={(e) => { void attach(Array.from(e.target.files ?? [])); e.target.value = '' }} /></label>
      </div>
      <details className="border-t border-line">
        <summary className="flex min-h-11 cursor-pointer items-center font-bold text-ink2">Tanggal, jam, dan tanda</summary>
        <div className="pt-3">
          <div className="grid grid-cols-2 gap-5"><Field label="Tanggal" type="date" max={today()} value={d.date || today()} onChange={(e) => set({ date: e.target.value })} /><Field label="Jam" type="time" value={d.time || toTimeInput(nowMin())} onChange={(e) => set({ time: e.target.value })} /></div>
          <Field label="Tanda" value={d.tags} onChange={(e) => set({ tags: e.target.value })} placeholder="kerja, keluarga" hint="Pisahkan dengan koma." />
          {files.some((f) => f.blob.type.startsWith('image/')) && <Toggle label="Fotonya struk belanja" checked={d.receipt} onChange={(v) => set({ receipt: v })} />}
          {Speech && <><Btn tone="text" disabled={Boolean(listening)} onClick={() => dictate('ja-JP')}>Dikte bahasa Jepang</Btn><p className="mt-1 text-[13px] text-ink2">Suara diubah jadi teks oleh layanan perambanmu, bukan oleh aplikasi ini.</p></>}
        </div>
      </details>
    </main>
  )
}
function FileItem({ f, onRemove }: { f: DraftFile; onRemove: () => void }) {
  const url = usePreview(f.blob, null)
  return <li className="w-32">{f.blob.type.startsWith('image/') && url ? <img src={url} alt={f.name} className="h-24 w-32 object-cover" /> : <span className="grid h-24 w-32 place-items-center border border-line px-2 text-center text-[13px] [overflow-wrap:anywhere]">{f.name}</span>}
    <span className="flex items-center justify-between text-[13px] text-ink2">{sizeText(f.blob.size)}<button type="button" onClick={(e) => { e.stopPropagation(); onRemove() }} aria-label={`Lepas ${f.name}`} className="min-h-11 px-1 font-bold text-ink underline underline-offset-4">Lepas</button></span></li>
}
