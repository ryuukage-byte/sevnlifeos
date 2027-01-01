import { useEffect, useState } from 'react'
import { Link, Navigate, useParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { between, getSettings, patch } from '@/lib/db'
import { addDays, hm, longDate, parse, today } from '@/lib/dates'
import { openQuestions } from '@/lib/journal/compile'
import { compileDay, dayData, pickJournal, processEntry } from '@/lib/journal/store'
import { supabase } from '@/lib/supabase'
import type { DailyJournal } from '@/lib/types'
import { Swatch } from '@/cloth/DayCloth'
import { Area, Btn, Hanko, Scrap, Section, Sheet, useToast } from '@/ui'
import { Entry } from './Entry'
import { Insights } from './Insights'
import { Share } from './Share'

export default function Day() {
  const { date = '' } = useParams()
  const ok = /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(parse(date).getTime()) && date <= today()
  return ok ? <DayPage key={date} date={date} /> : <Navigate to="/jurnal" replace />
}
const primary = 'inline-grid min-h-11 place-items-center bg-ink px-5 text-[15px] font-bold text-ground'

function DayPage({ date }: { date: string }) {
  const toast = useToast()
  const d = useLiveQuery(() => dayData(date), [date]), rows = useLiveQuery(() => between('journals', date, date), [date]), before = useLiveQuery(() => between('blocks', addDays(date, -1), addDays(date, -1)), [date]), settings = useLiveQuery(getSettings)
  const [editing, setEditing] = useState(false), [asking, setAsking] = useState(false), [sharing, setSharing] = useState(false), [busy, setBusy] = useState(false), [fresh, setFresh] = useState(false)
  useEffect(() => { document.title = `${longDate(date)} | SevnSoul` }, [date])
  // Catatan yang belum sempat dibaca (aplikasi tertutup sesaat sesudah menyimpan) dibaca sekarang.
  const unread = d?.entries.filter((e) => e.status === 'saved').map((e) => e.id).join(',') ?? ''
  useEffect(() => { for (const id of unread.split(',').filter(Boolean)) void processEntry(id).then((r) => { if (r.aiFailed) toast('AI tidak menjawab, jadi dibaca di perangkat ini saja.') }).catch((e: Error) => toast(`Belum terbaca: ${e.message}`)) }, [unread, toast])
  if (!d || !rows || !before || !settings) return null

  const j = pickJournal(rows), entries = [...d.entries].sort((a, b) => a.at_min - b.at_min || a.created_at.localeCompare(b.created_at))
  const insights = d.insights.filter((i) => entries.some((e) => e.id === i.entry_id)), written = entries.some((e) => e.original_text.trim())
  const newer = j && [...entries, ...d.feedback].some((x) => x.updated_at > j.updated_at)
  const canAi = Boolean(supabase && settings.ai_enabled)
  const compile = async (force = false) => {
    setAsking(false); setBusy(true)
    try {
      const r = await compileDay(date, force)
      if (r.status === 'protected') setAsking(true)
      else if (r.status === 'empty') toast('Belum ada tulisan untuk disusun')
      else toast(r.aiFailed ? 'AI tidak menjawab. Cerita disusun di perangkat ini.' : 'Cerita tersusun. Baca dulu, lalu sahkan.', r.undo ? () => void r.undo!() : undefined)
    } catch (e) { toast((e as Error).message) } finally { setBusy(false) }
  }
  const sign = async () => {
    if (!j) return
    if (j.approved_at) { const at = j.approved_at; await patch('journals', j.id, { approved_at: null }); toast('Pengesahan cerita dibatalkan', () => void patch('journals', j.id, { approved_at: at })); return }
    await patch('journals', j.id, { approved_at: new Date().toISOString() }); setFresh(true); toast('Cerita ini disahkan', () => void patch('journals', j.id, { approved_at: null }))
  }
  const lived = d.blocks.filter((b) => (b.status === 'done' || b.status === 'unplanned') && b.kind !== 'commute')
  const line = [...lived.map((b) => ({ at: b.start_min, key: b.id, text: b.title, d: b.domain })), ...entries.map((e) => ({ at: e.at_min, key: e.id, text: e.original_text.trim() ? 'Menulis catatan' : 'Menyimpan foto', d: 'creation' as const }))].sort((a, b) => a.at - b.at)
  const questions = j ? j.open_questions : openQuestions({ ...d, entries: [] })

  return (
    <main className="mx-auto w-full max-w-4xl px-4 pb-32 pt-5 md:pb-12">
      <nav aria-label="Hari" className="mb-1 flex items-center justify-between text-[15px] font-bold"><Link to="/jurnal" className="grid min-h-11 place-items-center underline underline-offset-4">Buku kain</Link>
        <span className="flex"><Link aria-label={`Ke ${longDate(addDays(date, -1))}`} to={`/jurnal/${addDays(date, -1)}`} className="grid h-11 w-11 place-items-center text-2xl text-ink2">‹</Link>{date < today() && <Link aria-label={`Ke ${longDate(addDays(date, 1))}`} to={`/jurnal/${addDays(date, 1)}`} className="grid h-11 w-11 place-items-center text-2xl text-ink2">›</Link>}</span></nav>
      <h1 className="mb-4">{longDate(date)}</h1>

      <div className="mb-3 grid grid-cols-[2.75rem_minmax(0,1fr)] md:grid-cols-[7rem_minmax(0,1fr)]">
        <Link to={`/?hari=${date}`} aria-label={`Buka kain ${longDate(date)}`} className="block"><Swatch blocks={d.blocks} yesterday={before} className={`h-full ${j ? 'min-h-72' : 'min-h-44'}`} /></Link>
        <div className="relative min-w-0 bg-paper px-5 pb-16 pt-6 font-serif md:px-10 md:pt-9">
          {j && editing ? <Editor j={j} onClose={() => setEditing(false)} /> : j ? <>
            <div className="whitespace-pre-wrap text-[18px] leading-[1.9] [overflow-wrap:anywhere] md:max-w-[34em]">{j.narrative}</div>
            <List title="Kejadian" items={j.key_events} /><List title="Renungan" items={j.reflections} />
            <span className="absolute bottom-3 right-4 flex items-center gap-1 font-sans text-[14px] text-ink2">{j.approved_at ? 'Disahkan' : 'Belum disahkan'}<Hanko v={j.approved_at ? 'verified' : 'pending'} fresh={fresh} onClick={() => void sign()} /></span>
          </> : <p className="text-[18px] leading-[1.9] text-ink2">{written ? 'Catatannya sudah ada, ceritanya belum disusun.' : entries.length ? 'Ada foto, tetapi belum ada tulisan.' : `Hari ${date === today() ? 'ini' : 'itu'} belum punya cerita.`}</p>}
        </div>
      </div>
      {!editing && <div className="mb-10 flex flex-wrap items-center gap-x-5 gap-y-2">
        {!j && written && <Btn disabled={busy} onClick={() => void compile()}>{busy ? 'Menyusun…' : 'Susun ceritanya'}</Btn>}
        {j?.approved_at && <Btn onClick={() => setSharing(true)}>Bagikan</Btn>}
        {j && <Btn tone="line" onClick={() => setEditing(true)}>Ubah cerita</Btn>}
        {j && written && <Btn tone="text" disabled={busy} onClick={() => void compile()}>{busy ? 'Menyusun…' : 'Susun ulang'}</Btn>}
        {written || j ? <Link to={`/jurnal/tulis?hari=${date}`} className="grid min-h-11 place-items-center px-1 text-[15px] font-bold underline decoration-2 underline-offset-4">Tambah catatan</Link> : <Link to={`/jurnal/tulis?hari=${date}`} className={primary}>Tulis ceritanya</Link>}
        {newer && written && <p className="w-full text-[14px] text-ink2">Catatannya berubah sejak cerita ini disusun.</p>}
      </div>}

      {unread && <p role="status" className="mb-6 text-ink2">Sedang membaca ceritamu…</p>}
      <Insights insights={insights} entries={entries} />
      {questions.length > 0 && <Section title="Masih terbuka"><ul>{questions.map((q) => <li key={q} className="border-b border-line py-2.5 last:border-0">{q}</li>)}</ul></Section>}
      {entries.length > 0 && <Section title="Catatan asli">{entries.map((e) => <Entry key={e.id} e={e} fb={d.feedback.find((f) => f.entry_id === e.id)} canAi={canAi} />)}</Section>}
      {line.length > 0 && <Section title="Jejak hari"><ol className="gap-10 md:columns-2">{line.map((x) => <li key={x.key} className="flex break-inside-avoid items-center gap-3 border-b border-line py-2"><span className="w-12 text-ink2">{hm(x.at)}</span><Scrap d={x.d} /><span className="min-w-0 flex-1 truncate">{x.text}</span></li>)}</ol></Section>}

      <Sheet open={asking} onClose={() => setAsking(false)} title="Ganti cerita yang ini?">
        <p className="mb-5">{j?.edited ? 'Cerita ini sudah kamu ubah sendiri.' : 'Cerita ini sudah kamu sahkan.'} Menyusun ulang akan menggantinya dan melepas cap pengesahannya.</p>
        <div className="flex flex-wrap gap-4"><Btn tone="line" onClick={() => setAsking(false)}>Biarkan</Btn><Btn tone="danger" onClick={() => void compile(true)}>Ganti dengan susunan baru</Btn></div>
      </Sheet>
      {sharing && j?.approved_at && <Share j={j} insights={insights} onClose={() => setSharing(false)} />}
    </main>
  )
}
const List = ({ title, items }: { title: string; items: string[] }) => items.length ? <div className="mt-7"><h2 className="text-[15px] text-ink2">{title}</h2><ul>{items.map((x) => <li key={x} className="border-b border-line py-1.5 last:border-0">{x}</li>)}</ul></div> : null

function Editor({ j, onClose }: { j: DailyJournal; onClose: () => void }) {
  const toast = useToast()
  const [t, setT] = useState(j.narrative), [k, setK] = useState(j.key_events.join('\n')), [r, setR] = useState(j.reflections.join('\n')), [q, setQ] = useState(j.open_questions.join('\n'))
  const lines = (s: string) => s.split('\n').map((x) => x.trim()).filter(Boolean)
  const save = async () => { await patch('journals', j.id, { narrative: t.trim(), key_events: lines(k), reflections: lines(r), open_questions: lines(q), edited: true }); toast('Ceritamu disimpan'); onClose() }
  return <div>
    <textarea autoFocus aria-label="Cerita" value={t} onChange={(e) => setT(e.target.value)} rows={12} className="mb-5 block w-full resize-y border-0 border-b-2 border-line bg-transparent text-[18px] leading-[1.9] outline-none focus:border-ink" />
    <div className="font-sans"><Area label="Kejadian" value={k} onChange={(e) => setK(e.target.value)} hint="Satu baris satu kejadian." /><Area label="Renungan" value={r} onChange={(e) => setR(e.target.value)} /><Area label="Masih terbuka" value={q} onChange={(e) => setQ(e.target.value)} /></div>
    <div className="flex flex-wrap gap-5 font-sans"><Btn disabled={!t.trim()} onClick={save}>Simpan cerita</Btn><Btn tone="text" onClick={onClose}>Batal</Btn></div>
  </div>
}
