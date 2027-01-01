import '@fontsource/zen-kaku-gothic-new/400.css'
import '@fontsource/zen-kaku-gothic-new/500.css'
import '@fontsource/zen-kaku-gothic-new/700.css'
import '@fontsource/shippori-mincho/400.css'
import '@fontsource/shippori-mincho/600.css'
import './styles/index.css'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import { ToastHost } from './ui'
// Versi baru terpasang saat aplikasi terbuka: potongan halaman lama sudah tidak ada. Muat ulang sekali, jangan tampilkan layar kosong.
addEventListener('vite:preloadError', (e) => { const k = 'sevlife:muat-ulang', last = Number(sessionStorage.getItem(k)); if (Date.now() - last < 30_000) return; e.preventDefault(); sessionStorage.setItem(k, String(Date.now())); location.reload() })
createRoot(document.getElementById('root')!).render(<BrowserRouter><ToastHost><App /></ToastHost></BrowserRouter>)
