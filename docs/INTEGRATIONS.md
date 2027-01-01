# Integrasi

Aplikasi lain tetap menjadi sumber utama datanya sendiri. Life OS menerima salinannya sebagai **kejadian**, lewat berkas (sekarang) atau lewat `rpc ingest_event` (nanti). Kedua jalur memakai mesin yang sama: `src/lib/integrations/`.

| Aplikasi | Sumber utama untuk | Jalur sekarang |
|---|---|---|
| `sevntracker` | kantong, transaksi, anggaran bulanan | cadangan JSON (`_app: "SevnTracker"`) |
| `sevnquest` | hari belajar, jumlah latihan, durasi | CSV/JSON `user_activity`, atau simpanan `nihongo_quest_player_stats_v2` |
| `sevnlifeos` (lama) | tidak lagi; dipindahkan sekali | cadangan JSON (`_app: "SevnLifeOS"`) atau localStorage di alamat yang sama |

Tidak ada sambungan langsung. Life OS tidak pernah membuka proyek Supabase SevnQuest.

## Aturan mesin
1. **Satu kejadian, satu kali.** `event_id` unik per aplikasi. Yang sudah `applied` atau `skipped` tidak diterapkan lagi.
2. **Satu catatan asal, satu baris lokal.** `external_id_mappings` menghubungkan `(app, entity, entity_id)` ke id lokal. Catatan yang berubah memperbarui baris itu.
3. **Satu kejadian = satu transaksi basis data.** Yang gagal tidak meninggalkan data setengah jadi, dicatat `failed` beserta alasannya, dan bisa dicoba lagi dari Aplikasi, Riwayat impor.
4. **Yang dihapus pengguna tidak muncul lagi.**
5. **Uang dari luar selalu `pending`** sampai pengguna mengesahkan. Nominal atau tanggal yang berubah kembali `pending`.
6. **Durasi yang tidak dicatat tidak dikarang.** Nilainya 0, `origin: estimate`, `pending`.

## Kontrak kejadian v1
```sql
select ingest_event(
  app        => 'sevnquest',
  event_id   => '6f0c…',                         -- kunci idempotensi, dibuat pengirim, tetap sama saat dikirim ulang
  entity     => 'learning_session',
  entity_id  => 'sesi-8812',                     -- id catatan di aplikasi asal
  event_type => 'learning_session.completed',    -- <entity>.<kata kerja>; akhiran .deleted menghapus
  event_at   => '2027-01-02T12:30:00Z',
  payload    => '{"v":1,"date":"2027-01-02","subject":"Kanji N2","duration_seconds":900,"items":20}'
);
```
Server menyimpan dengan status `received` untuk pemilik sesi (`auth.uid()`). Kiriman ulang dengan `(user, app, event_id)` yang sama tidak menambah baris. Klien menariknya lewat sinkronisasi, lalu `applyReceived()` menerapkannya saat halaman Aplikasi dibuka.

**Mengubah kontrak:** menambah kolom opsional boleh di v1. Mengubah arti atau membuang kolom berarti `"v": 2`. Klien yang belum mengenal `v: 2` mencatatnya sebagai `failed`, tidak menebak.

### `learning_session` (SevnQuest)
| Kolom | Jenis | Catatan |
|---|---|---|
| `v` | 1 | |
| `date` | `YYYY-MM-DD` | tanggal **lokal** pemain, bukan UTC |
| `subject` | teks | contoh: `Kanji N2` |
| `duration_seconds` | angka atau `null` | `null` bila tidak diukur. Jangan kirim tebakan |
| `items` | bulat atau `null` | jumlah soal, kartu, atau huruf |

Kirim satu kejadian per sesi, bukan per jawaban. Hari yang sudah masuk dari impor berkas dilewati (`skipped`) supaya tidak terhitung dua kali; begitu pula sebaliknya.

### `account` dan `transaction` (SevnTracker)
`account`: `v, name, currency (JPY|IDR|USD), opening_balance`.

`transaction`: `v, date, kind (income|expense|transfer), amount (> 0, mata uang asli), currency, category, merchant, note, account, to_account, received, estimate`.
- `account` dan `to_account` = `entity_id` rekening di aplikasi asal. Rekening yang belum dikenal membuat kejadian `failed`; kirim rekeningnya, lalu coba lagi.
- `received` = `{amount, currency, estimate}` untuk pindah antar mata uang. Disimpan sebagai dua baris supaya mata uang tidak tercampur.
- `estimate: true` bila nominal dihitung dari kurs.

Kejadian lain yang dikenal (dipakai pengimpor berkas): `budget, project, task, habit, habit_log, activity, journal, learning_day`. Skemanya di `handlers.ts`.

## Arti data di berkas
**SevnTracker.** `amount` selalu rupiah; angka asli ada di `origAmount` dan `origCurrency`. Catatan lama tanpa keduanya dihitung balik dengan kurs di berkas, seperti yang dilakukan SevnTracker sendiri, lalu ditandai perkiraan. Kategori `Konsumsi` menjadi Makan dan `Jualan` menjadi Usaha; yang tidak punya padanan masuk Lainnya dengan nama aslinya di catatan. Anggaran harian tidak dipindahkan.

**SevnLife OS lama.** Kegiatan tidak punya tanda "sudah dijalani", jadi masuk sebagai rencana yang belum dijawab, kecuali semua subtugasnya dicentang. Kalori adalah perkiraan dan menunggu. `timelog` tidak dipindahkan karena tidak menyimpan jam mulai.

**SevnQuest.** `user_activity` direkap menjadi satu sesi per hari lokal dan digabung per `id`, jadi berkas yang tumpang tindih aman. Bila berkas memuat lebih dari satu `user_id`, pengguna wajib memasukkan id-nya sendiri. Dari simpanan, hanya `todayStudySeconds` pada `lastStudyDate` yang punya tanggal; total seumur hidup ditampilkan tetapi tidak dimasukkan.

## Batasan
- Mengimpor berkas yang sama di dua perangkat **sebelum** keduanya tersinkron bisa menghasilkan catatan dobel. Sinkronkan dulu. Yang lolos muncul di Uang, Mungkin dobel.
- Impor tidak punya tombol batal sekali tekan.
