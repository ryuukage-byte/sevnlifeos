# Database

Aplikasi jalan penuh tanpa server. Langkah di bawah hanya perlu bila data mau tersinkron antarperangkat atau AI mau dipakai.

## Isi
- `supabase/migrations/`: tabel, keamanan, bucket, lalu fungsi. Semuanya masuk skema `core`, `planning`, `journal`, `learning`, `tracking`, `finance`, `health`, `analytics`, `integration`. Tabel lama di `public` tidak disentuh.
- `supabase/functions/ai/`: Edge Function AI.
- `supabase/tests/run.sh`: uji migrasi di PostgreSQL sementara, tidak butuh Supabase.

## Memasang
Butuh Supabase CLI dan proyek dengan PostgreSQL 15 ke atas.

1. **Pilih proyek.** Proyek baru paling aman. Memakai proyek Life OS lama juga bisa, tetapi cadangkan dulu. Jangan pakai proyek produksi SevnQuest.
2. Sambungkan dan lihat dulu apa yang akan dijalankan:
   ```sh
   supabase login
   supabase link --project-ref <ref-proyek>
   supabase db push --dry-run
   ```
   Bila CLI mengeluh ada riwayat migrasi yang tidak dikenal, proyek itu sudah dipakai aplikasi lain. Berhenti dan periksa `supabase migration list` sebelum memperbaiki riwayatnya.
3. `supabase db push`
4. **Buka skema ke API.** Dashboard → Project Settings → Data API → Exposed schemas. *Tambahkan* kesembilan skema di atas, jangan hapus yang sudah ada. Tanpa langkah ini sinkronisasi gagal dengan pesan `Invalid schema`.
5. Auth → URL Configuration: isi alamat aplikasi.
6. Isi `.env` (dan pengaturan hosting), lalu bangun ulang:
   ```
   VITE_SUPABASE_URL=https://<ref>.supabase.co
   VITE_SUPABASE_PUBLISHABLE_KEY=<publishable key>
   ```

## AI (opsional)
```sh
supabase secrets set --env-file supabase/.env.local
supabase functions deploy ai
```
Isi `supabase/.env.local` (sudah diabaikan git):

| Nama | Isi |
|---|---|
| `AI_PROVIDER` | `gemini`, `openai`, atau `anthropic` |
| `AI_MODEL` | nama model; untuk struk, model itu harus bisa membaca gambar |
| `AI_API_KEY` | kunci dari penyedia |
| `ALLOWED_ORIGIN` | alamat aplikasi, pisahkan dengan koma. Kosong = semua browser ditolak |
| `AI_DAILY_LIMIT` | panggilan per pengguna per hari, bawaan 50 (hari UTC) |
| `AI_BASE_URL` | hanya untuk layanan yang meniru API OpenAI |

Setelah itu nyalakan AI di Pengaturan aplikasi.

## Aturan sinkronisasi
- Yang `updated_at`-nya lebih baru menang. Tulisan yang lebih lama dilewati tanpa error, lalu klien mengambil versi server.
- `synced_at` diisi server dan jadi kursor tarikan.
- Struk dikirim sebelum transaksi karena transaksi menunjuk struk.
- Data contoh tidak pernah dikirim. Kaitan opsional ke data contoh dikosongkan di server; kaitan wajib dilaporkan sebagai gagal.
- Baris dihapus lunak. Hapus sungguhan hanya lewat `delete_my_data`.

## Fungsi
| `supabase.rpc(...)` | Siapa | Guna |
|---|---|---|
| `get_shared_journal({ token })` | publik | `[{ date, snapshot_text }]`, kosong bila tidak berlaku |
| `ingest_event({ app, event_id, entity, entity_id, event_type, event_at, payload })` | masuk | `{ id, created }`, aman diulang |
| `export_my_data()` | masuk | `{ exported_at, tables }` |
| `delete_my_data({ confirm: 'HAPUS SEMUA DATA SAYA' })` | masuk | jumlah baris terhapus per tabel |
| `ai_consume_quota({ daily_limit })` | dipakai Edge Function | `true` bila jatah masih ada |

## Mengubah tabel
Ubah `types.ts` dan `TABLES` di `db.ts`, tambah berkas migrasi **baru** (jangan menyunting yang sudah dijalankan), tambahkan tabel baru ke `core.user_tables()` beserta RLS-nya, lalu `bash supabase/tests/run.sh`. Kolom atau pilihan nilai yang tidak cocok membuat uji gagal.

Keempat migrasi awal aman dijalankan dua kali, tetapi `create table if not exists` tidak memperbarui tabel yang sudah ada.
