import { useEffect } from 'react'
import { Route, Routes } from 'react-router-dom'
import { applyReceived } from '@/lib/integrations/engine'
import { Page, useToast } from '@/ui'
import { SubNav } from './money/bits'
import { Sources } from './apps/Sources'
import { EventLog } from './apps/EventLog'

export default function Apps() {
  const toast = useToast()
  // Kejadian kiriman aplikasi lain yang sudah ditarik sinkronisasi diterapkan saat halaman ini dibuka.
  useEffect(() => { void applyReceived().then((o) => { if (o.applied + o.failed) toast(`${o.applied} kiriman baru masuk${o.failed ? `, ${o.failed} gagal` : ''}`) }) }, [toast])
  return <Page title="Aplikasi"><SubNav label="Bagian aplikasi" items={[['/aplikasi', 'Sumber'], ['/aplikasi/kejadian', 'Riwayat impor']]} /><Routes><Route path="kejadian" element={<EventLog />} /><Route path="*" element={<Sources />} /></Routes></Page>
}
