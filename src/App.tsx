import { lazy, Suspense, useEffect, useState } from 'react'
import { NavLink, Route, Routes, useLocation } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, getSettings } from './lib/db'
import { syncNow } from './lib/sync'
import { supabase } from './lib/supabase'
import { applyReceived } from './lib/integrations/engine'
import { Sheet } from './ui'
import Today from './pages/Today'

const Plan = lazy(() => import('./pages/Plan')), Journal = lazy(() => import('./pages/Journal')), Progress = lazy(() => import('./pages/Progress'))
const Money = lazy(() => import('./pages/Money')), Apps = lazy(() => import('./pages/Apps')), Settings = lazy(() => import('./pages/Settings')), Shared = lazy(() => import('./pages/Shared'))
const MAIN = [['/', 'Hari ini'], ['/rencana', 'Rencana'], ['/jurnal/tulis', 'Tulis'], ['/jurnal', 'Jurnal']] as const
const MORE = [['/progres', 'Progres', 'Yang terjadi, minggu demi minggu'], ['/uang', 'Uang', 'Transaksi, struk, anggaran, tabungan'], ['/aplikasi', 'Aplikasi', 'SevnQuest, SevnTracker, dan data lama'], ['/pengaturan', 'Pengaturan', 'Waktu salat, tidur, data, akun']] as const

export default function App() {
  const settings = useLiveQuery(getSettings)
  const [more, setMore] = useState(false)
  const { pathname } = useLocation()
  useEffect(() => { setMore(false); window.scrollTo(0, 0) }, [pathname])
  useEffect(() => { const t = settings?.theme; if (!t) return; if (t === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t }, [settings?.theme])
  // Satu-satunya salinan mungkin ada di sini: minta peramban tidak membuangnya saat ruang menipis.
  const used = useLiveQuery(() => db.outbox.limit(1).count())
  useEffect(() => { if (used) void navigator.storage?.persisted?.().then((ok) => ok || navigator.storage.persist()).catch(() => {}) }, [used])
  useEffect(() => {
    if (!supabase) return
    const go = () => { if (navigator.onLine && document.visibilityState === 'visible') void syncNow().then(() => applyReceived()).catch(() => {}) }
    go(); const t = setInterval(go, 60_000); addEventListener('online', go); document.addEventListener('visibilitychange', go)
    return () => { clearInterval(t); removeEventListener('online', go); document.removeEventListener('visibilitychange', go) }
  }, [])
  const on = (to: string) => (to === '/' ? pathname === '/' : to === '/jurnal' ? pathname.startsWith('/jurnal') && pathname !== '/jurnal/tulis' : pathname.startsWith(to))
  // Halaman publik untuk penerima tautan: tanpa navigasi, tanpa data lokal.
  if (pathname.startsWith('/bagikan/')) return <Suspense fallback={null}><Routes><Route path="/bagikan/:token" element={<Shared />} /></Routes></Suspense>
  const inMore = MORE.some(([to]) => on(to))
  // Navigasi = noren: tirai kain berbelah. Lembar yang aktif tercelup lebih tua.
  const flap = (active: boolean) => `grid min-h-14 place-items-center px-1 text-center text-[14px] font-bold ${active ? 'bg-[#161f33] text-white shadow-[inset_0_4px_0_#dfe8ea]' : 'bg-[#2b3a55] text-[#dfe8ea]'}`
  return (
    <div className="md:flex">
      <nav aria-label="Utama" className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 gap-[3px] bg-ground pt-[3px] pb-[env(safe-area-inset-bottom)] md:hidden">
        {MAIN.map(([to, label]) => <NavLink key={to} to={to} aria-current={on(to) ? 'page' : undefined} className={flap(on(to))}>{label}</NavLink>)}
        <button onClick={() => setMore(true)} aria-haspopup="dialog" className={flap(inMore)}>Lainnya</button>
      </nav>
      <nav aria-label="Utama" className="sticky top-0 hidden h-dvh w-44 shrink-0 flex-col gap-[3px] pr-[3px] md:flex">
        {[...MAIN, ...MORE].map(([to, label]) => <NavLink key={to} to={to} aria-current={on(to) ? 'page' : undefined} className={`flex flex-1 items-end p-4 text-[16px] font-bold ${on(to) ? 'bg-[#161f33] text-white' : 'bg-[#2b3a55] text-[#dfe8ea] hover:bg-[#223049]'}`}>{label}</NavLink>)}
      </nav>
      <Sheet open={more} onClose={() => setMore(false)} title="Lainnya">
        <ul>{MORE.map(([to, label, hint]) => <li key={to} className="border-b border-line last:border-0"><NavLink to={to} onClick={() => setMore(false)} className="block py-3"><span className="block text-[17px] font-bold">{label}</span><span className="text-[14px] text-ink2">{hint}</span></NavLink></li>)}</ul>
      </Sheet>
      <div className="min-w-0 flex-1">
        <Suspense fallback={null}>
          <Routes>
            <Route path="/" element={<Today />} />
            <Route path="/rencana/*" element={<Plan />} />
            <Route path="/jurnal/*" element={<Journal />} />
            <Route path="/progres/*" element={<Progress />} />
            <Route path="/uang/*" element={<Money />} />
            <Route path="/aplikasi/*" element={<Apps />} />
            <Route path="/pengaturan/*" element={<Settings />} />
            <Route path="*" element={<Today />} />
          </Routes>
        </Suspense>
      </div>
    </div>
  )
}
