import { NavLink, Route, Routes } from 'react-router-dom'
import { Page } from '@/ui'
import { GoalDetail, Goals } from './plan/Goals'
import Horizon from './plan/Horizon'
import Tasks from './plan/Tasks'
import Roster from './plan/Roster'
import Routines from './plan/Routines'
import Agenda from './plan/Agenda'

const TABS = [['/rencana', 'Tujuan'], ['/rencana/kalender', 'Kalender'], ['/rencana/tugas', 'Tugas'], ['/rencana/kerja', 'Jadwal kerja'], ['/rencana/rutin', 'Kebiasaan'], ['/rencana/agenda', 'Agenda']] as const

export default function Plan() {
  return (
    <Page title="Rencana">
      <nav aria-label="Bagian rencana" className="mb-8 grid grid-cols-3 md:flex md:gap-7">
        {TABS.map(([to, label]) => <NavLink key={to} to={to} end={to === '/rencana'} className={({ isActive }) => `flex min-h-11 items-center text-[15px] ${isActive ? 'font-bold' : 'text-ink2'}`}>{({ isActive }) => <span className={`border-b-4 py-1 ${isActive ? 'border-ink' : 'border-transparent'}`}>{label}</span>}</NavLink>)}
      </nav>
      <Routes>
        <Route index element={<Goals />} />
        <Route path="tujuan/:id" element={<GoalDetail />} />
        <Route path="kalender" element={<Horizon />} />
        <Route path="tugas" element={<Tasks />} />
        <Route path="kerja" element={<Roster />} />
        <Route path="rutin" element={<Routines />} />
        <Route path="agenda" element={<Agenda />} />
        <Route path="*" element={<Goals />} />
      </Routes>
    </Page>
  )
}
