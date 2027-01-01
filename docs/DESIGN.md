# Desain: setiap hari selembar kain

Life OS lain berbentuk dasbor kartu. Yang ini berbentuk kain indigo, karena satu hari memang dijahit dulu baru dicelup.

| Kejadian | Di kain |
|---|---|
| Direncanakan | jahitan putus-putus (sashiko), kain belum berwarna |
| Dijalani | tercelup penuh, motif ranahnya muncul |
| Terlewat | dibiarkan polos bergaris |
| Dipindah | dilipat, tinggal garis tepi |
| Di luar rencana | tambalan boro, menonjol keluar tepi |
| Disahkan pengguna | cap hanko merah 済 |
| Sekarang | jarum menarik benang |

Kelas dan komponen: `.cl` + `data-domain` + `data-status` (styles/cloth.css), `DayCloth`, `Swatch` (cloth/DayCloth.tsx), komponen `src/ui`.

## Aturan
1. **Kain adalah satu-satunya ornamen.** Sisanya tenang: teks, garis, ruang kosong.
2. **Tidak ada kartu.** Jangan bungkus isi dengan kotak bersudut bulat, border, atau bayangan. Pakai `Section`, garis `border-line`, dan spasi. Sudut selalu siku (kain dipotong lurus). Satu-satunya lingkaran: hanko.
3. **Merah (`hanko`) hanya untuk pengesahan dan hapus.** Bukan untuk aksen, peringatan, atau pengeluaran.
4. **Kertas (`bg-paper`) + `font-serif` hanya untuk tulisan jurnal.** UI selalu `font-sans`. Jangan pakai monospace.
5. Warna ranah selalu datang bersama motif dan teks. Jangan mengandalkan warna saja.
6. Tanpa: gradien, emoji, ikon hias, label HURUF BESAR, pemisah titik tengah (A · B), tanda pisah panjang, panah → di tombol, angka raksasa dengan label kecil, grid kartu statistik, donut chart.
7. Grafik = kain: batang dari `.cl`, garis-garis `Swatch`, panjang potongan. Selalu beri angka teksnya.
8. Teks minimal 13px, target sentuh minimal 44px, mobile dulu (390px) tanpa gulir samping.
9. Bahasa Indonesia santai dan langsung, memakai "kamu". Tombol menyebut hasilnya ("Sahkan", "Simpan waktu"). Layar kosong mengajak berbuat.
10. Gerak hanya menjawab tindakan: `.soak` saat dijalani, `.stamped` saat disahkan.
11. Warna hanya lewat token (`bg-ground`, `text-ink2`, `.cl`), supaya tema gelap ikut benar.
