import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { longDate } from '@/lib/dates'
import { supabase } from '@/lib/supabase'

type State = { s: 'load' } | { s: 'none' } | { s: 'fail' } | { s: 'ok'; text: string; date: string }
/** Halaman baca publik. Hanya menerima salinan yang dipilih penulisnya, tidak ada data lain. */
export default function Shared() {
  const { token = '' } = useParams()
  const [st, setSt] = useState<State>({ s: 'load' }), [n, setN] = useState(0)
  useEffect(() => {
    document.title = 'Cerita satu hari | SevnSoul'
    const tags = [['robots', 'noindex, nofollow'], ['referrer', 'no-referrer']].map(([name, content]) => { const m = document.createElement('meta'); m.name = name; m.content = content; document.head.append(m); return m })
    return () => tags.forEach((m) => m.remove())
  }, [])
  useEffect(() => {
    let on = true
    if (!supabase || !/^[\w-]{32,}$/.test(token)) { setSt({ s: 'none' }); return }
    setSt({ s: 'load' })
    void supabase.rpc('get_shared_journal', { token }).then(({ data, error }) => {
      if (!on) return
      const r = (Array.isArray(data) ? data[0] : data) as { snapshot_text: string; date: string } | null | undefined
      setSt(error ? { s: 'fail' } : r?.snapshot_text ? { s: 'ok', text: r.snapshot_text, date: r.date } : { s: 'none' })
    }, () => on && setSt({ s: 'fail' }))
    return () => { on = false }
  }, [token, n])
  return (
    <main className="mx-auto grid min-h-dvh w-full max-w-2xl content-start px-4 py-8 md:py-16">
      <div aria-hidden className="grid h-9 grid-cols-7">{(['deen', 'health', 'knowledge', 'career', 'creation', 'finance', 'social'] as const).map((d) => <i key={d} className="cl" data-domain={d} data-status="done" />)}</div>
      <article className="min-h-[50dvh] bg-paper px-6 py-8 font-serif md:px-12 md:py-12" aria-busy={st.s === 'load'}>
        {st.s === 'ok' && <><h1 className="mb-6 text-[1.375rem]">{longDate(st.date)}</h1><div className="whitespace-pre-wrap text-[18px] leading-[1.95] [overflow-wrap:anywhere]">{st.text}</div></>}
        {st.s === 'load' && <p className="text-ink2" role="status">Membuka cerita…</p>}
        {st.s === 'none' && <><h1 className="mb-3 text-[1.375rem]">Cerita ini tidak bisa dibuka</h1><p>Tautannya salah, sudah kedaluwarsa, atau sudah dicabut oleh penulisnya. Minta tautan baru kepadanya.</p></>}
        {st.s === 'fail' && <><h1 className="mb-3 text-[1.375rem]">Sambungan terputus</h1><p className="mb-4">Ceritanya belum terambil. Periksa internetmu, lalu coba lagi.</p><button type="button" onClick={() => setN(n + 1)} className="min-h-11 bg-ink px-5 font-sans font-bold text-ground">Coba lagi</button></>}
      </article>
    </main>
  )
}
