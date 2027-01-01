# SevnSoul Life OS

Rencanakan, jalani, catat, pahami. Setiap hari di aplikasi ini adalah selembar kain indigo: rencana dijahit, yang dijalani tercelup, yang di luar rencana jadi tambalan.

## Menjalankan
```bash
npm install
npm run dev
```
Tanpa pengaturan apa pun aplikasi jalan penuh dalam **mode lokal**: data tersimpan di perangkat. Untuk sinkronisasi dan AI, ikuti [docs/DATABASE.md](docs/DATABASE.md), lalu isi `.env` dari `.env.example`.

| Perintah | Guna |
|---|---|
| `npm run typecheck` | periksa tipe |
| `npm test` | uji unit |
| `npm run build` | build produksi ke `dist/` |

## Deploy
Netlify, Vercel, dan Cloudflare Pages bisa langsung memakai repo ini (`npm run build`, folder `dist`).

## Dokumen
- [Desain](docs/DESIGN.md): bahasa kain dan aturannya
- [Arsitektur](docs/ARCHITECTURE.md): lokal dulu, kontrak data, temuan audit
- [Database](docs/DATABASE.md), [Keamanan](docs/SECURITY.md), [Integrasi](docs/INTEGRATIONS.md)

Aplikasi versi lama ada di `legacy/`. Datanya bisa dipindahkan lewat menu Aplikasi.
