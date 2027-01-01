import { Route, Routes } from 'react-router-dom'
import { Page } from '@/ui'
import { SubNav } from './money/bits'
import { PeriodView } from './progress/PeriodView'
import { Reviews } from './progress/Reviews'
import { Waiting } from './progress/Waiting'
import { Metrics } from './progress/Metrics'

export default function Progress() {
  return (
    <Page title="Progres">
      <SubNav label="Bagian progres" items={[['/progres', 'Kain'], ['/progres/tinjauan', 'Tinjauan'], ['/progres/pengesahan', 'Pengesahan']]} />
      <Routes>
        <Route path="tinjauan" element={<Reviews />} />
        <Route path="pengesahan" element={<Waiting />} />
        <Route path="ukuran" element={<Metrics />} />
        <Route path="*" element={<PeriodView />} />
      </Routes>
    </Page>
  )
}
