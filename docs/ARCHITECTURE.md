# Arsitektur

**Lokal dulu.** UI membaca dan menulis IndexedDB (Dexie). Perubahan masuk `outbox`, lalu `lib/sync.ts` mengirimnya ke Supabase dan menarik yang baru. Tanpa Supabase, aplikasi tetap utuh.

- `lib/types.ts`: kontrak data. Nama field = nama kolom Postgres.
- `lib/db.ts`: `add`, `patch`, `remove` (hapus lunak), `all`, `between`. Jangan menulis tabel langsung, supaya outbox selalu terisi.
- Setiap tabel server punya `user_id uuid`, kolom `Base` (termasuk `is_demo`), dan `synced_at timestamptz` yang diisi trigger dengan `clock_timestamp()`; itulah kursor tarik.
- `user_settings` berkunci `user_id`; tabel lain `id uuid`.
- Blob tidak masuk tabel. Ia diunggah ke bucket privat `private/<user_id>/…` dan dicatat di `storage_path`.

## Kejujuran data
- `origin`: asal isi. `verification`: sudah disahkan atau belum. Analitik hanya menghitung `verified`.
- `original_text` tidak pernah diubah.
- Rencana yang lewat tetap `planned` sampai pengguna menjawab.
- AI mengusulkan, pengguna mengesahkan. Uang tidak pernah tercatat otomatis.

## Temuan audit (1 Januari 2027)
| Repo | Kenyataan | Keputusan |
|---|---|---|
| `sevntracker` | Aplikasi **keuangan**, bukan habit tracker. Satu blob JSON per pengguna di `user_sync`, di proyek Supabase lain. | Jadi sumber Keuangan lewat impor cadangan JSON. Kebiasaan disimpan di Life OS. |
| `sevnquest` | Produksi dengan ribuan pemain, tabel di skema `public`. | Tidak dipindah. Baca `user_activity` milik sendiri lewat konektor. |
| `sevnlifeos` (lama) | PWA vanilla, data di localStorage, tabel Supabase masih kosong. | Kode lama di `legacy/`. Datanya diimpor. |
