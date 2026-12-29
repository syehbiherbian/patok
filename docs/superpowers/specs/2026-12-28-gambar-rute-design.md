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

[Jarak rutenya](#jarak-rute) bisa diketik, misalnya 200 km. Semua gambar bisa digeser, diputar, dibesarkan, diurungkan, dan diulangi. Gambar satu garis bisa diperbaiki sebagian dengan menimpanya. Setelah jadi rute, "Ubah gambar" membuka lagi gambar yang sama.

## Alur

1. Kartu "Gambar rute sendiri" di halaman awal, atau alamat `/#gambar`, menanyakan modenya.
2. User mencari tempatnya: lokasi sendiri, nama tempat, atau menggeser peta. Dua cara pertama sekaligus menancapkan patok A sebagai [tempat mulai](#tempat-mulai). Pensilnya baru bisa dipakai dari zoom 11,5, karena dari lebih jauh jalan kecilnya tidak terlihat. Bentuk dan Tulisan bisa dari zoom berapa pun.
3. Selama jari bergerak, rutenya langsung mengikuti di bawah gambar, dengan panjang dan persentase kemiripannya.
4. "Cari posisi pas" mencari tempat di sekitar situ yang jalannya paling cocok, lalu menawarkan sampai lima posisi. Bentuk siap pakai langsung dicarikan posisi begitu ditaruh.
5. "Jadikan rute" memeriksanya di server rute dan membuka halaman rute yang biasa.

## Tempat mulai

Landmark yang dicari jadi patok A, dan rutenya berangkat dari jalan di dekat situ.

| Cara menggambar | Yang terjadi |
| --------------- | ------------ |
| Bentuk dan Tulisan | Langsung dipasang di patok A, lalu dicarikan arah dan ukuran yang jalannya paling cocok |
| Pensil | Goresan yang mulai atau berakhir di patoknya menyatu dengan patok itu |
| Gambar di tempat lain | Dibiarkan. "Pindah ke patok A" memindahkannya, dan menggesernya sampai dekat patok juga membuatnya menempel |

- Garis tertutup boleh berangkat dari bagian mana pun, jadi pencarian posisi memilih bagian yang paling cocok. Garis terbuka selalu dari ujungnya, dan tulisan selalu dari huruf pertama.
- Tempat berangkatnya dipilih dari paling banyak tiga jalan yang berbeda di sekitar patoknya. Jalan yang searah dengan gambarnya didahulukan, dan jalan tol hanya dipakai kalau tidak ada yang lain.
- Jalan yang tidak bisa dipakai untuk pergi lalu pulang kalah dari jalan lain yang paling banyak 150 m lebih jauh. Contohnya di Monas: jalur di dalam tamannya yang boleh dilewati sepeda, sekitar 205 m dari tugunya, terpotong-potong dan searah. Dari sana hati 9 km hanya 14% mirip karena rutenya tidak bisa pulang, jadi rute sepeda berangkat dari jalan di luar taman, sekitar 320 m.
- Kalau jalan terdekatnya ada di seberang sungai atau rel, jalan di sebelahnya ikut dicoba selama bentuknya belum jadi.
- Kalau rute tertutupnya tidak berbentuk karena jalan pulangnya tidak ada atau terlalu jauh, dipakai rute terbuka, asal kemiripannya naik paling sedikit 10 poin.
- Tempat yang lebarnya lebih dari sekitar 7 km, misalnya kota, hanya menggeser petanya. Lokasi perangkat yang melesetnya lebih dari 250 m juga begitu.
- Nama tempatnya ikut ke judul dan nama file GPX, dan tempatnya jadi waypoint. Lokasi perangkat tidak ditulis di GPX.
- Di 19 percobaan berukuran 2 sampai 12 km dengan jalan sungguhan, kemiripannya paling banyak 4 poin di bawah posisi bebas, dan biasanya paling banyak 2 poin.

## Jarak rute

"Pilih bentuk" punya kolom "Jarak rute". Kalau diisi, gambarnya dibesarkan atau dikecilkan sampai rutenya sepanjang itu. Kalau kosong, gambarnya sebesar layar. Untuk gambar yang sudah ada, termasuk gambar tangan dan tulisan, jaraknya diubah dengan mengetuk patok km-nya.

- Panjang rute tidak bisa dihitung dari ukuran gambarnya saja, karena jalannya berbelok. Jadi di tiap posisi gambarnya dicocokkan sampai lima kali dengan ukuran yang berbeda, sampai selisihnya di bawah 3%. Posisi yang selisihnya lebih dari 5% hanya dipakai kalau tidak ada yang lain, dan panelnya mengatakan jaraknya belum pas.
- Jaraknya 1 sampai 200 km. Server rute menolak garis yang lebih panjang, dan situs tidak memecah rutenya diam-diam.
- Kalau gambarnya digeser atau modenya diganti, ukurannya dipaskan lagi, juga saat modenya diganti di halaman rute. Kalau user sendiri mengubah ukurannya lebih dari 8%, jarak yang tadi diminta tidak berlaku lagi.
- Posisi pertama yang jaraknya sesuai langsung ditampilkan, dan sudah bisa dijadikan rute. Sesudah itu gambarnya hanya pindah kalau ada posisi yang lebih mirip paling sedikit 3 poin.
- Di 27 percobaan 10 sampai 200 km dengan jalan sungguhan, kemiripannya 80 sampai 92%, kecuali Makassar 200 km yang 71%. Jaraknya meleset paling banyak 4%. Di laptop, posisi pertamanya muncul setelah 0,4 sampai 6 detik dan seluruh pencariannya selesai dalam 14 detik. Yang diunduh 1 sampai 12 MB.

## Kenapa dicocokkan di browser

| | A. Titik gambar dikirim sebagai titik lewat | B. Garis gambar dikirim sebagai jejak GPS | C. Dicocokkan sendiri di browser |
| - | - | - | - |
| Bentuk | Kasar, server gratis menerima paling banyak 10 titik | Pencocokan GPS mengandaikan garisnya sudah menempel di jalan, padahal gambar tangan bisa meleset ratusan meter | Mengikuti seluruh garis |
| Selama jari bergerak | Tidak bisa, tiap gerakan satu permintaan | Tidak bisa, sama | Bisa, tanpa server |
| Beban server gratis | Besar | Besar | 1 sampai 3 permintaan per rute jadi, atau sampai 7 untuk rute panjang yang terputus-putus |

**Dipilih: C**, dengan server sebagai pemeriksa terakhir. Petak peta tidak memuat larangan belok, jadi hasil di browser belum tentu boleh dilewati.

## Cara kerja

1. **Jalan.** Diambil dari petak OpenFreeMap, sumber yang sama dengan peta dasarnya. Zoomnya 14 untuk rute sampai 30 km, 13 sampai 75 km, dan 12 untuk yang lebih panjang. Tiap zoom yang lebih kasar menutupi daerah empat kali lebih luas dengan petak sebanyak itu juga. Di zoom 12 jalan perumahan masih ada, dan yang hilang hanya jalan servis dan jalan setapak. Tiap mode punya jaringannya sendiri menurut kelas jalan, arah, dan larangan yang tercatat. Contohnya, tol tidak pernah masuk jaringan motor.
2. **Pencocokan.** Gambar dan rute ditelusuri bersamaan (dynamic time warping) di potongan jalan sekitar 20 m. Biayanya panjang jalan, simpangan dari gambar, belokan, dan putar balik. Simpangan yang ditoleransi 2,5% dari ukuran gambar, antara 20 dan 300 m, atau sampai 1,2 km di petak yang lebih kasar. Dengan batas 120 m, hati 12 km di Jakarta gagal karena memutari bandara jadi terlalu mahal. Kalau bentuknya belum jadi, dicoba lagi dengan pencarian yang lebih lebar. Selama gambarnya digeser, yang dicari hanya jalan di sekitar rute sebelumnya, asal kemiripannya dengan gambar yang baru turun paling banyak 10 poin. Kalau lebih, mencari dari awal lebih cepat. Di gambar 200 km, mengikuti rute yang sudah jauh pernah butuh 6,6 detik dan 1,2 GB memori, sedangkan mencari dari awal 0,3 detik.
3. **Kemiripan.** Dihitung dua arah dari jarak rata-rata rute dan gambar, dibanding ukuran gambarnya. Di bawah 55% bentuknya sulit dikenali, dan situs mengatakannya.
4. **Pemeriksaan server.** Garisnya dikirim ke `/trace_route` dengan satu titik tiap 100 m, atau sampai 250 m untuk rute panjang. Kalau server memutusnya di jalan yang terlarang, jalan itu dihindari dan gambarnya dicocokkan sekali lagi. Celah yang masih tersisa disambung lewat jalan terpendek dalam satu permintaan, jadi paling banyak tiga. Di rute di atas 30 km tiap celah ditanyakan sendiri, paling banyak lima, karena server ikut menghitung jarak di antara celahnya. Semua permintaannya dengan mode yang sama.
5. **Mencari posisi.** Ribuan geseran, putaran kecil, dan ukuran dinilai dengan peta jarak ke jalan terdekat yang searah, dibuat dari petak zoom 12 atau lebih kasar. 14 yang terbaik dicocokkan sungguhan, dan posisi sekarang ikut dibandingkan. Kalau posisi sekarang jelas lebih buruk, misalnya di laut, gilirannya paling akhir. Pencariannya berhenti setelah enam detik, atau dua belas detik untuk rute di atas 30 km, dengan posisi yang sudah didapat.

Semua ini berjalan di Web Worker. Worker dan petak jalannya baru dimuat saat dipakai, jadi halaman awal tetap ringan.

| File | Tugas |
| ---- | ----- |
| `app/lib/sketch/drawing.ts` | Isi gambar: goresan, menutup ujung, menimpa sebagian, menggeser dan memutar |
| `app/lib/sketch/shapes.ts`, `letters.ts` | Bentuk siap pakai dan huruf |
| `app/lib/sketch/tiles.ts`, `roads.ts`, `road-graph.ts` | Petak peta menjadi jaringan jalan untuk satu mode |
| `app/lib/sketch/match.ts`, `snap.ts`, `similarity.ts` | Mencari jalur yang mengikuti gambar, dan menilai kemiripannya |
| `app/lib/sketch/spots.ts` | Menilai posisi-posisi di sekitar gambarnya |
| `app/lib/sketch/distance.ts` | Jarak yang diminta: batasnya, dan ukuran gambar yang menghasilkannya |
| `app/lib/sketch/sketcher.ts` | Mengambil petak, mencocokkan, dan mencari posisi |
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
| Gambarnya tidak berada di patok A | "Pindah ke patok A" |
| Jalannya terlalu jarang untuk bentuknya | Disebutkan, dengan saran untuk mengubah jaraknya. Rutenya tetap boleh dipakai |
| Tidak ada jalan sama sekali, atau rutenya lebih dari 200 km | Disebutkan, dan "Jadikan rute" tidak bisa ditekan |
| Jarak yang diketik tidak bisa dipakai | "Isi 1 sampai 200 km.", dan bentuknya belum bisa dipilih |
| Setengah detik setelah gambarnya diam, rute barunya belum ada | "Mencari jalannya". Rute dan angka yang lama hilang, dan "Jadikan rute" menunggu |
| Ukurannya masih dicari | "Mencari rute 200 km", dan "Jadikan rute" menunggu sampai ada satu yang jaraknya sesuai |
| Tidak ada posisi yang jaraknya sesuai | Yang terdekat, dengan "jaraknya belum pas" |
| Data jalan gagal diunduh | Disebutkan, dengan tombol "Coba lagi". Jarak yang diminta tidak hilang |
| Server menolak rutenya | Sebabnya, dengan mode yang sama. Gambarnya masih ada dan bisa diubah |
| Gambar diubah saat pencarian posisi masih jalan | Hasil pencarian itu dibuang |
| Tombol kembali di browser | Dari rute ke gambarnya, lalu ke halaman awal |

## Gerakan jari

- Pensil: satu jari menggambar, dua jari menggeser dan memperbesar peta. Goresan yang ternyata awal cubitan dibatalkan.
- Geser: jari di dalam kotak memindahkan gambarnya, pegangan di sudut memutar dan membesarkan, dan jari di luar kotak menggeser peta. Gambar yang terpasang diputar dan dibesarkan dengan patok A sebagai porosnya.
- Tinggi panel alatnya tetap apa pun pesannya. MapLibre membatalkan cubitan yang sedang berjalan kalau ukuran petanya berubah.

## Batas

- Rutenya paling panjang 200 km. Untuk hati, lebarnya sekitar 40 km.
- Paling banyak 90 petak per gambar dan per pencarian posisi, supaya memorinya cukup di HP.
- Huruf tingginya minimal 700 m. Lebih kecil dari itu, bentuknya kalah oleh ukuran blok jalan.
- Server rute punya batas jaraknya sendiri. Kalau terlewati, halaman rute menyarankan jaraknya dikurangi.
- Nama tempat dicari di Photon milik komoot, server gratis untuk pemakaian wajar. Pencarian hanya dikirim saat user menekan tombolnya, bukan di tiap huruf.

## Privasi

Gambarnya tidak pernah dikirim ke server situs ini. Saat dijadikan rute, garisnya dikirim ke FOSSGIS seperti rute dari link. Saat mencari tempat, nama yang diketik dan perkiraan posisi peta (dibulatkan ke sekitar 1 km) dikirim ke Photon. Keduanya tertulis di footer. Lokasi perangkat hanya dipakai di browser.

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
11. Gambar yang terpasang di patok A berangkat dari jalan di dekatnya, juga di posisi lain hasil pencarian dan setelah "Ubah gambar".
12. Rute yang jaraknya diminta selisihnya paling banyak 5%, juga setelah modenya diganti. Kalau tidak bisa, situs mengatakannya.

## Belum dikerjakan

- Memindahkan gambar dengan keyboard.
- Membagikan rute sebagai gambar atau link.
