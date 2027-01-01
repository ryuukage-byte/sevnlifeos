import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import type { AppId } from '@/lib/types'
import { all } from '@/lib/db'
import { ENTITY_LABEL } from '@/lib/integrations/handlers'
import { parseJson, parseOldLife, parseSevnQuest, parseSevnTracker, readOldStorage, readSevnQuest, type QuestFile } from '@/lib/integrations/parse'
import type { Plan } from '@/lib/integrations/engine'
import type { Currency } from '@/lib/types'
import { Btn, Section, useToast } from '@/ui'
import { FileBtn } from '../money/bits'
import { ImportSheet, PlayerSheet } from './ImportSheet'

/** Satu impor yang sedang diperiksa. `build` dipanggil ulang bila pilihan rekening berubah. */
export interface Job { app: AppId; file: string; build: (accounts: Partial<Record<Currency, string>>) => Plan }
const MAX = 50 * 1024 * 1024

export function Sources() {
  const toast = useToast(), [job, setJob] = useState<Job | null>(null), [quest, setQuest] = useState<{ file: string; data: QuestFile } | null>(null), [error, setError] = useState<{ app: AppId; text: string } | null>(null)
  const d = useLiveQuery(async () => ({ apps: await all('apps'), maps: await all('id_maps'), events: await all('int_events') }))
  if (!d) return null
  const open = async (app: AppId, file: File) => {
    setError(null)
    try {
      if (file.size > MAX) throw new Error('Berkasnya lebih dari 50 MB. Ekspor rentang yang lebih pendek.')
      const text = await file.text()
      if (app === 'sevnquest') {
        const data = readSevnQuest(text)
        if (data.players.length > 1) setQuest({ file: file.name, data }); else setJob({ app, file: file.name, build: () => parseSevnQuest(data) })
        return
      }
      const raw = parseJson(text), build: Job['build'] = app === 'sevntracker' ? (a) => parseSevnTracker(raw, a) : () => parseOldLife(raw)
      build({}); setJob({ app, file: file.name, build })
    } catch (e) { setError({ app, text: (e as Error).message }) }
  }
  const old = readOldStorage(localStorage)
  const info = (app: AppId, truth: string, steps: ReactNode[], action: ReactNode) => {
    const row = d.apps.find((a) => a.app === app), failed = d.events.filter((e) => e.app === app && e.status === 'failed').length, direct = row?.status === 'connected'
    const counts = new Map<string, number>(); for (const m of d.maps) if (m.app === app && ENTITY_LABEL[m.entity]) counts.set(m.entity, (counts.get(m.entity) ?? 0) + 1)
    return <>
      <p className="mb-3">{truth}</p>
      <p className="mb-4 border-l-4 border-ink pl-3"><b>{direct ? 'Terhubung' : 'Belum terhubung'}.</b> {row?.last_sync_at ? `Impor berkas terakhir ${new Date(row.last_sync_at).toLocaleString('id-ID', { dateStyle: 'long', timeStyle: 'short' })}${typeof row.config.last_file === 'string' ? `, ${row.config.last_file}` : ''}.` : 'Belum pernah diimpor.'}{counts.size ? ` Sudah masuk: ${[...counts].map(([e, n]) => `${n} ${ENTITY_LABEL[e]}`).join(', ')}.` : ''}{failed ? <> <Link to="/aplikasi/kejadian" className="font-bold underline">{failed} gagal, lihat</Link></> : ''}</p>
      <h3 className="mb-1">Cara mengambil berkasnya</h3>
      <ol className="mb-4 list-decimal pl-5">{steps.map((s, i) => <li key={i} className="py-1 pl-1">{s}</li>)}</ol>
      {error?.app === app && <p role="alert" className="mb-3 font-bold">{error.text}</p>}
      <div className="flex flex-wrap gap-3">{action}</div>
    </>
  }
  return <>
    <p className="mb-8 max-w-[60ch]">Data dari aplikasi lain masuk lewat berkas yang kamu pilih sendiri. Kamu melihat isinya dulu, dan berkas yang sama tidak akan tercatat dua kali.</p>
    <Section title="SevnTracker">{info('sevntracker', 'Sumber utama untuk uang selama kamu masih mencatat di sana: kantong, transaksi, dan anggaran bulanan.', [<>Buka SevnTracker, lalu masuk ke <b>Setelan</b>.</>, <>Di bagian <b>Kelola Data</b>, tekan <b>Export Backup</b>.</>, <>Pilih berkas .json yang terunduh di sini. Namanya seperti 2026svn0601.json.</>],
      <FileBtn accept=".json,application/json" onFile={(f) => void open('sevntracker', f)}>Pilih cadangan SevnTracker</FileBtn>)}</Section>
    <Section title="SevnQuest">{info('sevnquest', 'Sumber utama untuk belajar bahasa Jepang: hari belajar, jumlah latihan, dan lamanya kalau tercatat.', [
      <>SevnQuest belum punya tombol ekspor, jadi berkasnya diambil lewat komputer.</>,
      <>Untuk riwayat harian: di dasbor Supabase milik SevnQuest, buka tabel <b>user_activity</b>, saring <b>user_id</b> ke id kamu sendiri, lalu ekspor sebagai CSV.</>,
      <>Untuk waktu belajar hari terakhir: buka SevnQuest di peramban komputer, tekan F12, dan di tab Application buka Local Storage. Salin isi <b className="break-all">nihongo_quest_player_stats_v2</b> ke berkas .json.</>],
      <FileBtn accept=".json,.csv,application/json,text/csv" onFile={(f) => void open('sevnquest', f)}>Pilih berkas SevnQuest</FileBtn>)}</Section>
    <Section title="SevnLife OS lama">{info('sevnlifeos', 'Tugas, proyek, kebiasaan, kegiatan, dan jurnal dari versi sebelum ini. Setelah dipindahkan, Life OS inilah sumber utamanya.', [<>Buka aplikasi lama, lalu masuk ke <b>Setelan</b>.</>, <>Di bagian <b>Local Data Rescue</b>, tekan tombol unduh di <b>Ekspor Cadangan</b>.</>, <>Pilih berkas .json yang terunduh di sini. Namanya diawali sevnlife-.</>],
      <><FileBtn accept=".json,application/json" onFile={(f) => void open('sevnlifeos', f)}>Pilih cadangan lama</FileBtn>{old && <Btn onClick={() => { try { const p = parseOldLife(old); setJob({ app: 'sevnlifeos', file: 'data di peramban ini', build: () => p }) } catch (e) { toast((e as Error).message) } }}>Baca dari peramban ini</Btn>}</>)}{old && <p className="mt-3 text-[14px] text-ink2">Data aplikasi lama ditemukan di peramban ini. Membacanya tidak menghapus apa pun.</p>}</Section>
    {quest && <PlayerSheet players={quest.data.players} onClose={() => setQuest(null)} onPick={(id) => { const { file, data } = quest; setQuest(null); setJob({ app: 'sevnquest', file, build: () => parseSevnQuest(data, id) }) }} />}
    {job && <ImportSheet job={job} onClose={() => setJob(null)} />}
  </>
}
