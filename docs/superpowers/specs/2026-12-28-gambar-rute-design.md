# Menggambar rute: Design Spec

Tanggal: 2026-12-28
Status: selesai dibuat, belum dicoba di HP sungguhan. Pelengkap [spec utama](2026-12-28-gmaps-to-gpx-design.md).

## Tujuan

User menggambar apa saja di atas peta, lalu situs mencarikan rute di jalan sungguhan yang bentuknya mengikuti gambar itu. Hasilnya rute biasa: bisa dilihat elevasi dan tipe jalannya, lalu diunduh sebagai GPX. Acuannya RouteDoodle.

Tiga aturan mode di spec utama tetap berlaku. Modenya ditanyakan sebelum menggambar, dan dipakai di semua langkah sesudahnya.

## Yang bisa digambar

| Cara | Isi |
| ---- | --- |
| Pensil | Garis bebas, satu atau beberapa goresan. Ujung yang bertemu pangkalnya jadi rute tertutup |
| Bentuk | 12 bentuk siap pakai, dari hati sampai dino dan Monas |
| Tulisan | Sampai 10 huruf: A sampai Z, angka, dan ♥ |

Semua gambar bisa digeser, diputar, dibesarkan, diurungkan, dan diulangi. Gambar satu garis bisa diperbaiki sebagian dengan menimpanya. Setelah jadi rute, "Ubah gambar" membuka lagi gambar yang sama.

## Alur

1. Kartu "Gambar rute sendiri" di halaman awal, atau alamat `/#gambar`, menanyakan modenya.
2. User mencari tempatnya: lokasi sendiri, nama tempat, atau menggeser peta. Menggambar baru bisa dari zoom 11,5, karena dari lebih jauh jalan kecilnya tidak terlihat.
3. Selama jari bergerak, rutenya langsung mengikuti di bawah gambar, dengan panjang dan persentase kemiripannya.
4. "Cari posisi pas" mencari tempat di sekitar situ yang jalannya paling cocok, lalu menawarkan sampai lima posisi. Bentuk siap pakai langsung dicarikan posisi begitu ditaruh.
5. "Jadikan rute" memeriksanya di server rute dan membuka halaman rute yang biasa.

## Kenapa dicocokkan di browser

| | A. Titik gambar dikirim sebagai titik lewat | B. Garis gambar dikirim sebagai jejak GPS | C. Dicocokkan sendiri di browser |
| - | - | - | - |
| Bentuk | Kasar, server gratis menerima paling banyak 10 titik | Pencocokan GPS mengandaikan garisnya sudah menempel di jalan, padahal gambar tangan bisa meleset ratusan meter | Mengikuti seluruh garis |
| Selama jari bergerak | Tidak bisa, tiap gerakan satu permintaan | Tidak bisa, sama | Bisa, tanpa server |
| Beban server gratis | Besar | Besar | 1 sampai 3 permintaan per rute jadi |

**Dipilih: C**, dengan server sebagai pemeriksa terakhir. Petak peta tidak memuat larangan belok, jadi hasil di browser belum tentu boleh dilewati.

## Cara kerja

1. **Jalan.** Diambil dari petak zoom 14 OpenFreeMap, sumber yang sama dengan peta dasarnya. Tiap mode punya jaringannya sendiri menurut kelas jalan, arah, dan larangan yang tercatat. Contohnya, tol tidak pernah masuk jaringan motor.
2. **Pencocokan.** Gambar dan rute ditelusuri bersamaan (dynamic time warping) di potongan jalan sekitar 20 m. Biayanya panjang jalan, simpangan dari gambar, belokan, dan putar balik. Simpangan yang ditoleransi 2,5% dari ukuran gambar, antara 20 dan 300 m. Dengan batas 120 m, hati 12 km di Jakarta gagal karena memutari bandara jadi terlalu mahal. Kalau bentuknya belum jadi, dicoba lagi dengan pencarian yang lebih lebar.
3. **Kemiripan.** Dihitung dua arah dari jarak rata-rata rute dan gambar, dibanding ukuran gambarnya. Di bawah 55% bentuknya sulit dikenali, dan situs mengatakannya.
4. **Pemeriksaan server.** Garisnya dikirim ke `/trace_route` dengan satu titik tiap 100 m. Kalau server memutusnya di jalan yang terlarang, jalan itu dihindari dan gambarnya dicocokkan sekali lagi. Celah yang masih tersisa disambung lewat jalan terpendek dalam satu permintaan. Paling banyak tiga permintaan, semuanya dengan mode yang sama.
5. **Mencari posisi.** Ribuan geseran, putaran kecil, dan ukuran dinilai dengan peta jarak ke jalan terdekat yang searah. 14 yang terbaik dicocokkan sungguhan, dan posisi sekarang ikut dibandingkan supaya hasilnya tidak pernah lebih buruk. Di HP yang lambat, pencariannya berhenti setelah enam detik dengan posisi yang sudah didapat.

Semua ini berjalan di Web Worker. Worker dan petak jalannya baru dimuat saat dipakai, jadi halaman awal tetap ringan.

| File | Tugas |
| ---- | ----- |
| `app/lib/sketch/drawing.ts` | Isi gambar: goresan, menutup ujung, menimpa sebagian, menggeser dan memutar |
| `app/lib/sketch/shapes.ts`, `letters.ts` | Bentuk siap pakai dan huruf |
| `app/lib/sketch/tiles.ts`, `roads.ts`, `road-graph.ts` | Petak peta menjadi jaringan jalan untuk satu mode |
| `app/lib/sketch/match.ts`, `snap.ts`, `similarity.ts` | Mencari jalur yang mengikuti gambar, dan menilai kemiripannya |
| `app/lib/sketch/spots.ts` | Mencari posisi yang lebih cocok |
| `app/lib/sketch/worker.ts`, `client.ts` | Menjalankan semuanya di luar halaman |
| `app/lib/sketch/board.ts` | Gambar yang sekarang, riwayatnya, dan rute yang mengikutinya. Tidak bergantung pada tampilan |
| `app/lib/sketch/to-route.ts`, `app/lib/routing/trace.ts` | Gambar menjadi rute dari server |
| `app/lib/places.ts` | Mencari nama tempat |
| `app/components/Sketch*.vue` | Bilah atas, lapisan gambar di atas peta, dan panel alatnya |

## Keadaan yang harus ditangani

| Keadaan | Yang ditampilkan |
| ------- | ---------------- |
| Mode belum dipilih | Modal pilihan mode. Kalau ditutup, user tetap di halaman awal |
| Peta terlalu jauh | "Mau gambar di mana?" dengan tombol lokasi. Kalau gambarnya sudah ada, "Perbesar peta untuk menggambar" |
| Lokasi tidak diizinkan | Cara lainnya: mencari nama tempat |
| Jalannya terlalu jarang untuk bentuknya | Disebutkan, dan rutenya tetap boleh dipakai |
| Tidak ada jalan sama sekali, atau gambarnya terlalu besar | Disebutkan, dan "Jadikan rute" tidak bisa ditekan |
| Data jalan gagal diunduh | Disebutkan, dengan tombol "Coba lagi" |
| Server menolak rutenya | Sebabnya, dengan mode yang sama. Gambarnya masih ada dan bisa diubah |
| Gambar diubah saat pencarian posisi masih jalan | Hasil pencarian itu dibuang |
| Tombol kembali di browser | Dari rute ke gambarnya, lalu ke halaman awal |

## Gerakan jari

- Pensil: satu jari menggambar, dua jari menggeser dan memperbesar peta. Goresan yang ternyata awal cubitan dibatalkan.
- Geser: jari di dalam kotak memindahkan gambarnya, pegangan di sudut memutar dan membesarkan, dan jari di luar kotak menggeser peta.
- Tinggi panel alatnya tetap apa pun pesannya. MapLibre membatalkan cubitan yang sedang berjalan kalau ukuran petanya berubah.

## Batas

- Paling banyak 90 petak per gambar, supaya memorinya cukup di HP. Bentuk seperti hati bisa sampai sekitar 40 km. Pencarian posisi butuh petak di sekelilingnya juga, jadi jangkauannya menyempit untuk gambar besar dan berhenti di sekitar 14 km.
- Huruf tingginya minimal 700 m. Lebih kecil dari itu, bentuknya kalah oleh ukuran blok jalan.
- Server rute punya batas jaraknya sendiri. Kalau terlewati, halaman rute menyarankan gambarnya diperkecil.
- Nama tempat dicari di Photon milik komoot, server gratis untuk pemakaian wajar. Pencarian hanya dikirim saat user menekan tombolnya, bukan di tiap huruf.

## Privasi

Gambarnya tidak pernah dikirim ke server situs ini. Saat dijadikan rute, garisnya dikirim ke FOSSGIS seperti rute dari link. Saat mencari tempat, nama yang diketik dan perkiraan posisi peta (dibulatkan ke sekitar 1 km) dikirim ke Photon. Keduanya tertulis di footer.

## Tes wajib

1. Semua permintaan ke server memakai mode yang dipilih user, dan kegagalan tidak pernah dicoba ulang dengan mode lain.
2. Tidak ada yang dicocokkan sebelum modenya dipilih, termasuk lewat `/#gambar`.
3. Rute di browser hanya memakai jalan yang boleh dilewati mode itu, dengan arah yang benar.
4. Jejak di GPX sama persis dengan garis dari server.
5. Rute tidak pernah melompat di celah yang terputus.
6. Satu tarikan jari adalah satu langkah di riwayat, dan gerakan yang batal tidak meninggalkan jejak.
7. Jawaban untuk gambar atau mode yang lama tidak pernah tampil.
8. Dua jari menggerakkan peta tanpa meninggalkan coretan, juga tepat setelah menggambar.
9. Di layar 360 × 560 semua alat terlihat tanpa menggulir.
10. Nama tempat tidak dikirim sebelum user memintanya.

## Belum dikerjakan

- Memindahkan gambar dengan keyboard.
- Membagikan rute sebagai gambar atau link.
