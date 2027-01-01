import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { patch, remove, restore, table } from '@/lib/db'
import { hm } from '@/lib/dates'
import { adopted, apply, isStyle, locate, STYLE, type Mark } from '@/lib/journal/coach'
import { processEntry } from '@/lib/journal/store'
import type { DailyEntry, WritingFeedback } from '@/lib/types'
import { Btn, useToast } from '@/ui'
import { Attachment } from './Attachment'

type View = 'asli' | 'coretan' | 'rapi'
const KIND = { text: 'Ditulis', voice: 'Didikte', image: 'Foto', receipt: 'Struk' } as const

/** Satu catatan di atas kertas: tulisan asli, coretan guru, dan hasil rapinya. */
export function Entry({ e, fb, canAi }: { e: DailyEntry; fb?: WritingFeedback; canAi: boolean }) {
  const toast = useToast()
  const files = useLiveQuery(() => table('attachments').where('entry_id').equals(e.id).filter((a) => !a.deleted_at).toArray(), [e.id])
  const marks = useMemo(() => (fb ? locate(e.original_text, fb.notes) : []), [e.original_text, fb])
  const used = useMemo(() => (fb ? adopted(e.original_text, marks, fb.corrected_text) : null), [e.original_text, marks, fb])
  const [view, setView] = useState<View | null>(null), [busy, setBusy] = useState(false), [all, setAll] = useState(false)
  const errors = marks.filter((m) => !isStyle(m)).length, v: View = view ?? (errors ? 'coretan' : 'asli')
  const use = (f: (i: number) => boolean) => fb && void patch('feedback', fb.id, { corrected_text: apply(e.original_text, marks, f) })
  const reread = async () => { setBusy(true); try { const r = await processEntry(e.id); toast(r.aiFailed ? 'AI tidak menjawab. Dibaca di perangkat ini saja.' : 'Selesai dibaca') } catch (x) { toast((x as Error).message) } finally { setBusy(false) } }
  const text = e.original_text.trim()
  const order = marks.map((m, i) => ({ m, i })).sort((a, b) => Number(isStyle(a.m)) - Number(isStyle(b.m)))

  return (
    <article className="mb-8">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-x-4"><p className="text-[14px] text-ink2">{KIND[e.input_kind]} pukul {hm(e.at_min)}{e.tags.length ? `, ${e.tags.join(', ')}` : ''}</p>
        {marks.length > 0 && <div role="group" aria-label="Tampilan catatan" className="flex gap-4">{(['asli', 'coretan', 'rapi'] as const).map((x) => <button key={x} type="button" aria-pressed={v === x} onClick={() => setView(x)} className={`min-h-11 px-1 text-[15px] ${v === x ? 'border-b-2 border-ink font-bold' : 'text-ink2'}`}>{{ asli: 'Asli', coretan: 'Coretan', rapi: 'Rapi' }[x]}</button>)}</div>}
      </div>
      <div className="bg-paper px-5 py-5 font-serif md:px-8">
        {text && <div className={`whitespace-pre-wrap text-[17px] [overflow-wrap:anywhere] ${v === 'coretan' && marks.length ? 'leading-[2.5]' : 'leading-[1.85]'}`}>
          {v === 'coretan' && marks.length ? <Marked text={e.original_text} marks={marks} used={used} /> : v === 'rapi' && fb ? fb.corrected_text : e.original_text}</div>}
        {files && files.length > 0 && <ul className="mt-4 flex flex-wrap gap-4 first:mt-0">{files.map((a) => <Attachment key={a.id} a={a} />)}</ul>}
      </div>

      {v === 'coretan' && marks.length > 0 && <div className="mt-3">
        <p className="text-[15px]">{errors ? `${errors} perbaikan, kata aslimu tetap tersimpan.` : 'Tidak ada yang salah. Ini hanya pilihan gaya.'}</p>
        <ul>{order.slice(0, all ? undefined : 4).map(({ m, i }) => <li key={i} className="border-b border-line"><label className="flex min-h-11 cursor-pointer gap-3 py-3">
          <input type="checkbox" className="mt-0.5 h-6 w-6 shrink-0 accent-[var(--ai)]" checked={used?.[i] ?? false} disabled={!used} onChange={(ev) => use((k) => (k === i ? ev.target.checked : used![k]))} />
          <span className="min-w-0"><span className="block font-bold">{m.from.trim() || 'spasi'} menjadi {m.to.trim() || 'dihapus'}</span><span className="block text-[14px] text-ink2">{isStyle(m) ? `Pilihan gaya, bukan kesalahan. ${m.why.slice(STYLE.length, STYLE.length + 1).toUpperCase()}${m.why.slice(STYLE.length + 1)}` : m.why}</span></span></label></li>)}</ul>
        <div className="flex flex-wrap gap-x-6">
          {order.length > 4 && <Btn tone="text" onClick={() => setAll(!all)}>{all ? 'Ringkas' : `Lihat ${order.length - 4} lagi`}</Btn>}
          {used && errors > 0 && (used.some((u, i) => !u && !isStyle(marks[i])) ? <Btn tone="text" onClick={() => use((i) => used[i] || !isStyle(marks[i]))}>Pakai semua perbaikan</Btn> : <Btn tone="text" onClick={() => use(() => false)}>Pakai tulisan asli</Btn>)}
        </div>
      </div>}
      <div className="-mx-1 flex flex-wrap items-center gap-x-6 text-[14px] text-ink2">
        {fb && marks.length === 0 && text && <span className="py-2">Tidak ada yang perlu diperbaiki.</span>}
        {e.status === 'failed' && <span className="py-2">AI tidak menjawab, jadi catatan ini dibaca di perangkatmu saja.</span>}
        {text && !fb && e.status !== 'saved' && <Btn tone="text" disabled={busy} onClick={reread}>Periksa tulisannya</Btn>}
        {canAi && fb?.engine === 'local' && <Btn tone="text" disabled={busy} onClick={reread}>{busy ? 'Membaca…' : 'Baca lagi dengan AI'}</Btn>}
        <Btn tone="text" className="ml-auto text-hanko" onClick={async () => { await remove('entries', e.id); toast('Catatan dihapus', () => void restore('entries', e.id)) }}>Hapus catatan</Btn>
      </div>
    </article>
  )
}
/** Seperti dikoreksi guru: yang dicoret tetap terbaca, gantinya ditulis di atasnya. */
function Marked({ text, marks, used }: { text: string; marks: Mark[]; used: boolean[] | null }) {
  let at = 0
  return <>{marks.map((m, i) => { const gap = text.slice(at, m.start); at = m.end
    return <span key={i}>{gap}{!used || used[i] ? <ruby className="[ruby-align:center]"><del className="text-ink2 decoration-ai decoration-1">{m.from}</del><rt className="text-[14px] font-bold leading-none text-ai"><span className="sr-only">menjadi </span>{m.to}</rt></ruby> : <span className="underline decoration-ai decoration-dotted decoration-2 underline-offset-4">{m.from}</span>}</span> })}{text.slice(at)}</>
}
