import { Navigate, Route, Routes } from 'react-router-dom'
import Archive from './journal/Archive'
import Write from './journal/Write'
import Day from './journal/Day'
export default function Journal() {
  return <Routes><Route index element={<Archive />} /><Route path="tulis" element={<Write />} /><Route path=":date" element={<Day />} /><Route path="*" element={<Navigate to="/jurnal" replace />} /></Routes>
}
