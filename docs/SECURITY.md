# Keamanan

## Yang dilindungi
- **Data per pengguna.** RLS aktif dan dipaksa di semua tabel. Pengguna hanya bisa membaca dan menulis barisnya sendiri; pengunjung tanpa akun tidak punya akses ke satu tabel pun.
- **Kaitan antarbaris.** Foreign key membawa `user_id`, jadi baris tidak bisa ditempelkan ke tujuan, catatan, atau rekening orang lain.
- **Teks asli.** `daily_entries.original_text` dikunci di database.
- **Log audit.** Pengguna hanya bisa menambah. Isinya dikirim klien, jadi log ini catatan pribadi, bukan bukti forensik.
- **Lampiran.** Bucket `private`, hanya folder `<user_id>/`.
- **Jurnal yang dibagikan.** Publik hanya mendapat cuplikan dan tanggal lewat token minimal 32 karakter yang belum dicabut dan belum kedaluwarsa.
- **AI.** Kunci penyedia hanya ada di server. Setiap permintaan diperiksa sesi, asal, bentuk, dan jatah hariannya. Log hanya memuat kode error. Insight tanpa kutipan persis dibuang oleh kode. Fungsi tidak memakai service role.

## Yang belum
- **Tidak ada enkripsi ujung ke ujung.** Pemilik proyek Supabase (peran `postgres` dan service role) bisa membaca semua isi.
- **Data di perangkat tidak dienkripsi** oleh aplikasi. Siapa pun yang membuka profil browser itu bisa membacanya. Kunci perangkatmu.
- **Saat AI dipakai, teks atau foto struk dikirim ke penyedia AI.** Penyimpanan di sana mengikuti kebijakan mereka.
- **Token berbagi disimpan apa adanya** supaya pemilik bisa menyalin ulang tautan. Siapa pun yang memegang tautan bisa membacanya sampai dicabut. Percobaan menebak hanya dibatasi oleh panjang token.
- **`delete_my_data` tidak menghapus** berkas di Storage, akun masuk, hitungan jatah AI, atau salinan di perangkat lain. Hapus berkas lewat Storage API dulu.
- **Ekspor tidak memuat berkas lampiran**, hanya path-nya.
- Jam perangkat yang tertinggal bisa membuat suntingan kalah dari versi server yang lebih baru.
- Kutipan persis tidak menjamin tafsiran AI benar. Karena itu hasilnya tetap menunggu pengesahan.

## Kebiasaan
- Jangan menaruh service role key atau `AI_API_KEY` di variabel `VITE_*`; semua `VITE_*` ikut terkirim ke browser.
- Matikan pendaftaran akun baru di Auth bila aplikasi hanya untukmu sendiri.
- Sesudah mengubah database, jalankan `bash supabase/tests/run.sh` dan lihat Security Advisor di Dashboard. Peringatan soal fungsi `SECURITY DEFINER` untuk `get_shared_journal`, `delete_my_data`, dan `ai_consume_quota` memang disengaja.
- Kunci bocor: ganti di penyedia, lalu `supabase secrets set` lagi.
