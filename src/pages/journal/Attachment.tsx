import { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { sizeText } from '@/lib/journal/draft'
import type { JournalAttachment } from '@/lib/types'
/** Alamat pratinjau: dari perangkat bila ada, kalau tidak tautan sementara dari bucket privat. */
export function usePreview(blob: Blob | null, path: string | null) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    if (blob) { const u = URL.createObjectURL(blob); setUrl(u); return () => URL.revokeObjectURL(u) }
    let on = true
    if (path && supabase) void supabase.storage.from('private').createSignedUrl(path, 600).then((r) => { if (on) setUrl(r.data?.signedUrl ?? null) })
    return () => { on = false }
  }, [blob, path])
  return url
}
export function Attachment({ a }: { a: JournalAttachment }) {
  const url = usePreview(a.blob ?? null, a.storage_path)
  if (!url) return <li className="text-[14px] text-ink2">{a.name} belum terunduh</li>
  return <li><a href={url} target="_blank" rel="noreferrer" className="block">{a.mime.startsWith('image/') ? <img src={url} alt={a.name} className="max-h-56 max-w-full" /> : <span className="inline-grid min-h-11 place-items-center underline underline-offset-4">{a.name}, {sizeText(a.size)}</span>}</a></li>
}
