# Patok

![Peta rute jalan kaki dari Monas ke Kota Tua, dengan tulisan Rute Google Maps jadi GPX](public/share.png)

Mengubah link rute Google Maps jadi file GPX tanpa mengubah mode perjalanannya. Jalan kaki tetap jalan kaki, motor tetap motor.

Rutenya juga bisa digambar sendiri. Coretan bebas, bentuk siap pakai, dan tulisan dicarikan jalan yang mengikutinya, mulai dari landmark yang Anda cari. Jaraknya bisa ditentukan, sampai 200 km.

## Menjalankan

Butuh Node 22 (minimal 22.22.3) atau 24 (minimal 24.15).

```bash
npm install
npm run dev
```

Buka http://localhost:3000.

Untuk mencobanya di HP yang satu Wi-Fi, jalankan `npm run dev -- --host`, lalu buka alamat Network yang muncul. Tombol "Ke lokasi saya" tidak berfungsi lewat alamat itu, karena browser hanya memberi lokasi ke situs HTTPS.

## Cara kerja

Link Google Maps hanya menyimpan titik dan mode, bukan bentuk garisnya. Situs ini membaca keduanya, lalu menghitung ulang rutenya di data OpenStreetMap lewat Valhalla. Garisnya bisa sedikit berbeda dari Google, dan bisa digeser di peta sebelum diunduh.

Untuk rute yang digambar, situs mengambil data jalan dari petak peta, mencari jalur yang paling mirip dengan gambarnya di browser, lalu memeriksanya di Valhalla. `/#gambar` langsung membuka papan gambarnya.

Tiga aturan ini tidak boleh dilanggar, dan masing-masing dijaga oleh tes:

1. Mode di GPX selalu sama dengan mode di link, atau dengan mode yang dipilih user sendiri.
2. Kalau mode tidak terbaca dari link, situs bertanya. Tidak ada mode default.
3. Kalau rute gagal dihitung, situs menampilkan sebabnya. Situs tidak pernah mencoba ulang dengan mode lain.

| Bagian | Lokasi |
| ------ | ------ |
| Membaca link | `app/lib/gmaps/` |
| Menghitung rute | `app/lib/routing/` |
| Tipe dan permukaan jalan | `app/lib/routing/roads.ts` |
| Grafik elevasi | `app/lib/profile.ts`, `app/components/ElevationChart.vue` |
| Mencocokkan gambar dengan jalan | `app/lib/sketch/` |
| Papan gambar | `app/components/Sketch*.vue`, `app/lib/sketch/board.ts` |
| Mencari nama tempat | `app/lib/places.ts` |
| Menulis GPX | `app/lib/gpx/build.ts` |
| Alur dari link sampai rute, termasuk tiga aturan di atas | `app/lib/planner.ts` |
| Membuka short link | `server/api/resolve.post.ts` |
| Judul, deskripsi, dan gambar untuk mesin pencari dan link yang dibagikan | `app/composables/useSiteMeta.ts` |

Rancangan lengkap dan alasannya, termasuk yang belum teruji, ada di [docs/superpowers/specs](docs/superpowers/specs/2026-12-28-gmaps-to-gpx-design.md). Menggambar rute punya [rancangan sendiri](docs/superpowers/specs/2026-12-28-gambar-rute-design.md).

## Pengaturan

Salin `.env.example` ke `.env`. Untuk development, semuanya boleh dibiarkan.

| Variabel | Isi |
| -------- | --- |
| `NUXT_PUBLIC_SITE_URL` | Alamat resmi situs, misalnya `https://patok.example`. Kalau kosong, dipakai alamat yang sedang dibuka |
| `NUXT_PUBLIC_CONTACT_EMAIL` | Email pengelola, tampil di footer |
| `NUXT_PUBLIC_ROUTING_CLIENT_ID` | Alamat situs, dikirim ke server rute sebagai `X-Client-Id` |
| `NUXT_PUBLIC_ROUTING_URL` | Server Valhalla. Bawaannya server publik FOSSGIS |

## Tes

```bash
npm test            # logika, beberapa detik
npm run typecheck
npm run test:e2e    # alur di browser, sekitar dua menit
```

- `npm test` memeriksa GPX terhadap skema resmi dengan `xmllint`. Alat ini sudah ada di macOS. Di Debian dan Ubuntu, pasang `libxml2-utils`.
- `npm run test:e2e` memakai Google Chrome yang terpasang di komputer. Semua server luar diganti tiruan, jadi tes tidak membebani server publik.

## Gambar saat link dibagikan

`npm run images` menggambar ulang `public/share.png`, `public/apple-touch-icon.png`, dan `public/favicon.ico` dari peta, huruf, dan warna mode yang dipakai situs. Jalankan setelah salah satunya berubah. Perintah ini juga memakai Google Chrome yang terpasang.

## Batas server rute gratis

Server publik FOSSGIS cukup untuk dipakai sendiri dan teman. Batasnya:

- Paling banyak 10 titik per rute, termasuk titik awal, tujuan, dan titik geser.
- Rute dari link: jalan kaki sampai 100 km, sepeda sampai 150 km. Rute dari gambar: sampai 200 km untuk semua mode.
- Rata-rata 10 permintaan per menit untuk seluruh pengunjung situs. Tiap geseran garis adalah satu permintaan, begitu juga tiap kali tipe jalan dibuka. Rute dari gambar butuh satu sampai tiga permintaan, atau sampai tujuh kalau panjangnya di atas 30 km dan terputus-putus. Menggambarnya sendiri tidak memakai server ini.
- Tidak untuk situs yang ramai, dan tidak boleh jadi bagian utama layanan komersial. [Aturan lengkapnya](https://www.fossgis.de/arbeitsgruppen/osm-server/nutzungsbedingungen/).

Di server Valhalla sendiri, batas-batas itu bisa diatur. Di situs ini cukup ganti `NUXT_PUBLIC_ROUTING_URL`.

## Sebelum dibuka untuk umum

1. Isi `NUXT_PUBLIC_SITE_URL` dengan alamat HTTPS-nya, supaya mesin pencari dan aplikasi chat selalu memakai satu alamat yang sama.
2. Isi `NUXT_PUBLIC_CONTACT_EMAIL`. Server FOSSGIS mewajibkan email pengelola yang mudah ditemukan.
3. Isi `NUXT_PUBLIC_ROUTING_CLIENT_ID`, dan beri tahu pengelola Valhalla lewat [GitHub Discussions](https://github.com/valhalla/valhalla/discussions). Keduanya mereka minta dari situs yang dipakai umum.
4. Setelah situsnya bisa dibuka, kirim link-nya ke diri sendiri di WhatsApp untuk melihat tampilannya, lalu daftarkan `sitemap.xml` di [Google Search Console](https://search.google.com/search-console). Properti jenis Domain diverifikasi lewat catatan TXT di DNS. Properti jenis URL prefix bisa lewat kode di `app/composables/useSiteMeta.ts`.
