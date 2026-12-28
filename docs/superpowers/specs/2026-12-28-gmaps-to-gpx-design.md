# GMaps ke GPX: Design Spec

Tanggal: 2026-12-28
Status: disetujui. Fase 1 sampai 3 selesai, Fase 0 dan Fase 4 belum. Nama situs: Patok.

## Tujuan

Website untuk mengubah link rute Google Maps menjadi file GPX, dengan preview peta OpenStreetMap dan tampilan neo brutalism.

Alasannya: converter yang ada sering mengubah rute menjadi rute mobil tanpa memberi tahu. Karena itu tiga aturan ini mengikat semua keputusan lain:

1. Mode di GPX selalu sama dengan mode di link, atau dengan mode yang dipilih user sendiri.
2. Kalau mode tidak terbaca dari link, situs bertanya. Tidak ada mode default.
3. Kalau rute gagal dihitung, situs menampilkan sebabnya. Situs tidak pernah mencoba ulang dengan mode lain.

## Kenapa converter lain berubah jadi rute mobil

| # | Penyebab | Bukti | Penanganan di sini |
| - | -------- | ----- | ------------------ |
| 1 | Mode di link dibuang, lalu dipakai default mobil | Kode `gmaps2gpx` 1.0.0 tidak membaca mode dari link, dan opsi `--mode` default-nya `driving` | Mode dibaca dari link |
| 2 | Link memang tidak membawa mode | Dokumentasi Google: tanpa `travelmode`, Google Maps memilih sendiri berdasarkan rute dan preferensi user | Situs bertanya |
| 3 | API Google tidak punya rute sepeda untuk Indonesia | Tabel cakupan resmi: kolom Biking Directions untuk Indonesia berisi "—" | Pakai mesin rute berbasis OSM |
| 4 | Titik hasil geser hilang di selatan khatulistiwa | Regex titik geser di `gmaps2gpx` tidak menerima angka negatif, jadi `-6.1754` terlewat | Tes khusus lintang negatif |
| 5 | Motor dirutekan lewat tol | Profil motor bawaan Valhalla: Jakarta-Bandung 162,8 km lewat tol | Tol dihindari, lalu hasilnya dicek lagi |

Nomor 3 adalah fakta tentang API Google. Hubungannya dengan converter tertentu masih dugaan.

## Pendekatan

| | A. Hitung ulang di mesin OSM | B. Google Routes API | C. Ambil garis dari halaman Google Maps |
| - | - | - | - |
| Kemiripan dengan garis Google | Mirip, tidak dijamin identik | Paling mirip | Identik |
| Mode sepeda di Indonesia | Ada | Tidak ada | Tergantung Google |
| Boleh diekspor jadi GPX | Ya, dengan atribusi OSM | Tidak, ketentuan Google melarang ekspor ke luar layanan | Tidak, ini scraping |
| Boleh tampil di peta OSM | Ya | Tidak, dilarang dipakai bersama peta non-Google | Tidak relevan, sudah gugur di baris atas |
| Biaya | Gratis untuk skala kecil | Perlu API key dan akun billing | Gratis, tapi rusak tiap Google mengubah format internalnya |

**Dipilih: A.** B dan C gugur karena GPX dan preview OSM, dua fitur inti di sini, sama-sama bertabrakan dengan ketentuan Google.

### Yang dijamin dan yang tidak

- **Dijamin:** modenya benar, dan rute melewati titik awal, tujuan, semua persinggahan, serta titik geser yang ada di link. Tiap titik menempel ke jalan terdekat yang boleh dilewati mode itu.
- **Tidak dijamin:** garis di antara titik-titik itu identik dengan Google. Link Google hanya menyimpan titik, bukan bentuk garis.
- **Cara mendekatkan:** geser garis di preview. Bisa juga geser rutenya dulu di Google Maps desktop sebelum menyalin link, karena titik geser ikut terbawa.

## Alur

1. User menempel link, atau seluruh teks yang dibagikan aplikasi Google Maps. Situs mengambil link-nya dan langsung membacanya.
2. Mode dan titik tampil, rute digambar di peta beserta jarak dan perkiraan total tanjakan.
3. Kalau perlu, user mengganti mode atau menggeser garis, melihat grafik elevasi, atau membuka tipe dan permukaan jalannya.
4. User mengunduh GPX.

```
┌────────────────────────────────────────────────────────────┐
│ Patok  [ Tempel link rute lain              ] [Baca link]  │
├──────────────────────┬─────────────────────────────────────┤
│  ╭──────╮            │                                     │
│  │  km  │ Jalan kaki │        A ━━━━━━━┓                   │
│  │ 5,63 │ Sesuai mode│                 ┗━━━●━━━━ B         │
│  └──────┘ di link    │                                     │
│                      │      garis tebal warna mode,        │
│ [jalan][sepeda]      │      tepi hitam, bisa digeser       │
│ [motor][mobil]       │                                     │
│                      │                                     │
│ A  Monas             │                                     │
│ ● Titik geser [Hapus]│                                     │
│ B  Kota Tua          │                                     │
│                      │                                     │
│ ┌──────────────────┐ │                                     │
│ │    Unduh GPX     │ │  © OpenFreeMap © OpenMapTiles       │
│ └──────────────────┘ │  Data from OpenStreetMap            │
└──────────────────────┴─────────────────────────────────────┘
```

Di HP susunannya jadi satu kolom: input, peta, lalu panel mode, dengan tombol unduh yang menempel di bawah layar. Petanya hanya mengisi sisa layar, supaya jarak, pilihan mode, dan tombol unduh terlihat tanpa menggulir. HP adalah layar utama karena link biasanya dibagikan dari aplikasi Google Maps.

### Keadaan yang harus ditangani

| Keadaan | Yang ditampilkan |
| ------- | ---------------- |
| Mode terbaca dan semua titik punya koordinat | Rute langsung dihitung, dengan keterangan "Sesuai mode di link" |
| Mode kosong atau kodenya tidak dikenal | Modal berisi empat pilihan mode, di atas halaman yang sedang terbuka. Rute belum dihitung sampai user memilih |
| Modal pilihan mode ditutup tanpa memilih | Tidak ada yang berubah. Rute lama tetap tampil, dan link barunya masih terisi di kolom |
| Mode transit atau pesawat | Modal yang sama, dengan penjelasan bahwa mode ini tidak didukung |
| Mode diganti user | Rute dihitung ulang dengan titik yang sama, dengan keterangan "Diganti dari jalan kaki" |
| Titik awal kosong (`/maps/dir//Tujuan`) | Patok diam di tengah layar. User menggeser peta di bawahnya, atau memakai tombol "Ke lokasi saya", lalu menekan "Sudah pas" |
| Titik tanpa koordinat, tapi ada ID fitur Google | Sama, tapi petanya dibuka di lokasi perkiraan, dengan peringatan bahwa lokasinya bisa meleset |
| Titik hanya berupa nama | Sama, dengan nama titik itu tertulis |
| Peta masih terlalu jauh untuk menandai titik (zoom di bawah 13) | Tombolnya berbunyi "Perbesar peta dulu" dan belum bisa ditekan |
| Link memilih rute alternatif Google (`!5i1` ke atas) | Peringatan bahwa bentuk rute alternatif tidak ada di link, sarankan menggeser garis |
| Bukan link rute (tempat, My Maps, situs lain) | Penjelasan singkat dan cara menyalin link rute |
| Short link gagal dibuka | Minta user menempel link panjang dari address bar |
| Mesin rute gagal, jarak melewati batas, atau titik terlalu banyak | Sebabnya, dan mode tetap seperti semula. Kalau penyebabnya suntingan terakhir, "Urungkan" mengembalikan rute sebelumnya |
| Rute motor masih lewat tol | Peringatan, tombol unduh tetap aktif |
| Server tidak memberi data ketinggian | Bagian elevasi tidak ditampilkan |
| Data tipe jalan gagal dimuat | Sebabnya dan tombol "Coba lagi". Rute dan unduhannya tidak terpengaruh |
| Link baru dibaca saat rute lama masih dihitung | Jawaban lama diabaikan. Unduhan ditahan sampai garis di peta sudah yang terbaru |

## Arsitektur

Nuxt 4, Vue 3, TypeScript, Tailwind 4, dan npm. Nuxt adalah pilihan pemilik project, menggantikan Next.js di usulan awal. Tambahannya MapLibre GL untuk peta, Vitest dan Playwright untuk tes. Tidak ada database.

```
Browser ──(hanya short link)──> /api/resolve ──> maps.app.goo.gl
   │
   ├── membaca link dan membuat GPX, semua di browser
   ├──(titik + mode)──> mesin rute Valhalla
   └──(peta)──────────> OpenFreeMap
```

Server hanya dibutuhkan untuk short link, karena Google tidak mengizinkan browser membacanya dari situs lain. Valhalla dan OpenFreeMap mengizinkan panggilan langsung dari browser (sudah dites).

| File | Tugas |
| ---- | ----- |
| `app/lib/planner.ts` | Semua keputusan antara link dan garis rute, termasuk tiga aturan di atas. Tidak bergantung pada tampilan |
| `app/lib/gmaps/extract.ts` | Mengambil link Google Maps dari teks yang ditempel |
| `app/lib/gmaps/parse.ts` | Link panjang menjadi `ParsedLink` |
| `app/lib/gmaps/data-param.ts` | Membaca token `data=!4m...` sebagai pohon |
| `app/lib/gmaps/geocode-param.ts` | Membaca koordinat dari `geocode=` di link iPhone |
| `app/lib/gmaps/feature-id.ts` | ID fitur Google menjadi lokasi perkiraan |
| `app/lib/routing/request.ts` | Mode dan titik menjadi `RouteRequest`, atau `null` kalau ada yang belum pasti |
| `app/lib/routing/server.ts` | Mengirim permintaan ke Valhalla dengan profil tiap mode |
| `app/lib/routing/valhalla.ts` | `RouteRequest` menjadi `RouteResult` |
| `app/lib/routing/roads.ts` | Tipe dan permukaan jalan di sepanjang rute |
| `app/lib/profile.ts` | Grafik elevasi dari garis rute |
| `app/lib/gpx/build.ts` | `Route` menjadi teks GPX 1.1 |
| `app/lib/map-style.ts` | Style peta |
| `app/components/` | Halaman awal, modal pilihan mode, penanda titik, peta, panel rute |
| `server/api/resolve.post.ts` | Membuka short link |
| `shared/google-links.ts` | Mengenali link Google. Dipakai browser, dan dipakai server untuk membatasi alamat yang boleh dibuka |
| `app/composables/useSiteMeta.ts` | Judul, deskripsi, dan gambar untuk mesin pencari dan link yang dibagikan |
| `shared/site-origin.ts` | Alamat resmi situs. Dipakai tag di atas, `robots.txt`, dan `sitemap.xml` |

```ts
type Mode = 'jalan' | 'sepeda' | 'motor' | 'mobil'

interface Stop {
  name: string
  via: boolean          // true: titik hasil geser
  pos: LatLon | null    // koordinat pasti, dari link atau dari user
  guess: LatLon | null  // perkiraan dari ID fitur, hanya untuk menaruh pin
}

interface ParsedLink {
  mode: Mode | null     // null: tanya user, jangan diisi default
  modeIssue: 'missing' | 'unknown' | 'unsupported' | null
  stops: Stop[]
  pickedAlternative: boolean
  view: LatLon | null   // pusat peta di link
}

// Satu-satunya masukan yang diterima mesin rute.
// Mode dan semua koordinatnya wajib ada, jadi rute tidak bisa dihitung dengan mode tebakan.
interface RouteRequest { mode: Mode, stops: { pos: LatLon, via: boolean }[] }

interface Route {
  mode: Mode
  distanceKm: number
  ascentM: number | null
  descentM: number | null
  hasToll: boolean
  line: { lat: number, lon: number, ele: number | null }[]
  legEnds: number[]     // indeks titik terakhir tiap ruas, untuk tahu ruas mana yang digeser
}

type RouteResult =
  | { ok: true, route: Route }
  | { ok: false, reason: 'too-far', limitKm?: number }
  | { ok: false, reason: 'too-many-stops', maxStops?: number }
  | { ok: false, reason: 'no-path' | 'no-road-nearby' | 'rate-limited' | 'network' }
```

### Format link

| Sumber | Bentuk | Mode | Koordinat | Status |
| ------ | ------ | ---- | --------- | ------ |
| Desktop | `/maps/dir/A/B/@.../data=!4m...!3e2` | `!3e`: 0 mobil, 1 sepeda, 2 jalan, 3 transit, 4 pesawat | `!2m2!1d<lon>!2d<lat>`, titik geser `!3m4!1m2!1d<lon>!2d<lat>`. `!1m0` berarti koordinatnya ada di path | Terbaca di 2 link asli |
| Aplikasi Android | Kemungkinan `/maps/dir/...`, bisa didahului teks petunjuk arah | Sama dengan desktop | Mungkin kosong. Link *tempat* dari Android hanya membawa nama dan ID fitur | **Belum ada contoh rute asli** |
| iPhone | `?saddr=&daddr=A to:B&geocode=...;...&dirflg=w` | Huruf pertama `dirflg`: d mobil, w jalan, b sepeda, r transit. Bisa ada huruf tambahan, misalnya `wf` | `geocode` berisi base64url per titik: byte `0x15` lalu lintang, `0x1d` lalu bujur, masing-masing int32 little-endian bertanda, dibagi 1.000.000 | Terbaca di 1 link asli |
| Format resmi | `?api=1&origin=&destination=&waypoints=A\|B&travelmode=` | `driving`, `walking`, `bicycling`, `two-wheeler`, `transit` | Hanya kalau ditulis sebagai angka | Dari dokumentasi. Link buatan sendiri sudah dicoba sampai jadi GPX |

Kode mode **motor** untuk `!3e` dan `dirflg` belum terkonfirmasi. Sampai ada link motor asli, kode yang tidak dikenal diperlakukan sebagai "tanya user".

Titik awal bisa kosong (`/maps/dir//Tujuan`). Segmen kosong itu harus tetap dihitung sebagai titik, supaya urutan titik di path cocok dengan urutan di `data=`.

Format `data=` tidak didokumentasikan Google dan bisa berubah. Karena itu pembacanya terisolasi di satu folder, dan setiap format punya link asli sebagai fixture tes.

### Titik tanpa koordinat

Sebagian link hanya menyimpan ID fitur, misalnya `!1s0x2a32a529928d7447:0x4a10...`. Paruh pertama ID itu bisa dibaca sebagai sel S2, yaitu kode lokasi, tanpa memanggil API apa pun.

Ketelitiannya kasar. Dari 12 titik yang diuji, selisih mediannya sekitar 200 m, sepuluh di antaranya di bawah 500 m, dan yang terburuk 5,6 km. Karena itu hasilnya hanya dipakai untuk menaruh pin perkiraan, dan tidak pernah masuk ke rute tanpa konfirmasi user.

### `/api/resolve`

- `POST` dengan body `{ url }`, supaya link tidak tercatat di log akses.
- Input hanya boleh `https://maps.app.goo.gl/*` atau `https://goo.gl/maps/*`.
- Redirect diikuti manual, maksimal 5 kali. Hanya alamat short link yang dibuka. Halaman Google Maps di ujungnya cukup dibaca alamatnya, dan tujuan lain ditolak.
- Pakai User-Agent sendiri. Dengan User-Agent Chrome, Google membalas halaman HTML 200 tanpa redirect (sudah dites).
- Link tidak dicatat, karena bisa berisi alamat rumah.

### Mesin rute

Valhalla di server publik FOSSGIS. Alamatnya bisa diganti lewat `NUXT_PUBLIC_ROUTING_URL`. Valhalla dipilih karena keempat mode tersedia di satu server, elevasi ikut dalam satu permintaan, dan kegagalan dibalas dengan error yang jelas (semuanya sudah diuji). Server OSRM milik FOSSGIS hanya punya mobil, sepeda, dan jalan kaki.

| Mode | `costing` | Opsi | Batas jarak server publik |
| ---- | --------- | ---- | ------------------------- |
| Jalan | `pedestrian` | | 100 km |
| Sepeda | `bicycle` | | 150 km |
| Motor | `motorcycle` | `use_tolls: 0` | Jakarta-Denpasar (1.187 km) berhasil |
| Mobil | `auto` | | Jakarta-Denpasar (1.189 km) berhasil |

- Untuk motor jangan tambahkan `use_highways: 0`. Rutenya jadi memutar: Jakarta-Bandung 225 km, padahal `use_tolls: 0` saja sudah 176 km tanpa tol.
- `use_tolls: 0` adalah preferensi, bukan larangan. Karena itu `has_toll` di hasil tetap dicek.
- Paling banyak 10 titik per permintaan, termasuk titik geser (dites untuk jalan kaki, motor, dan mobil). Situs menampilkan batas ini sebagai sebab kegagalan. Permintaannya sengaja tidak dipecah otomatis, karena itu mengakali batas server gratis.
- Titik utama dikirim sebagai `break`, titik geser sebagai `break_through`: tidak boleh putar balik di sana, tapi batas ruasnya tetap ada untuk mengedit.
- `directions_type: none`, karena petunjuk belokan tidak dipakai.
- `elevation_interval: 30` memberi elevasi tiap 30 m. Nilai untuk tiap titik garis dihitung dengan interpolasi menurut jarak.
- Saat garis digeser, rute dihitung ulang hanya ketika jari atau mouse dilepas.

### Elevasi, tipe jalan, dan permukaan

- Grafik elevasi dibuat dari ketinggian yang sudah ikut di jawaban rute, jadi tidak menambah permintaan.
- Ketinggiannya dirata-rata sepanjang 150 m, dan rentang grafiknya minimal 50 m. Datanya ikut menghitung bangunan, jadi tanpa itu Jakarta tampak berbukit. Kemiringan diukur sepanjang 300 m karena alasan yang sama: dari data mentah, Monas ke Kota Tua terbaca sampai 11%.
- Tipe dan permukaan jalan butuh satu permintaan `/trace_attributes`, dengan garis dan mode yang sama. Karena kuota server gratisnya kecil, permintaan itu baru dikirim saat user membukanya, dan datanya dibuang begitu rutenya berubah.
- `shape_match: walk_or_snap`, karena `edge_walk` saja ditolak untuk rute yang punya titik di tengah. Kalau yang dikenali kurang dari 90% jarak rute, hasilnya tidak ditampilkan.
- Permukaan yang belum dicatat di OpenStreetMap ditebak Valhalla dari kelas jalannya, dan ini tertulis di halaman. Trotoar dan batas kecepatan tidak ditampilkan karena datanya hampir kosong di Jakarta.

### Peta

MapLibre GL dengan tile OpenFreeMap: gratis, tanpa API key, boleh komersial, tanpa jaminan SLA. Style peta ditulis sendiri di `app/lib/map-style.ts` supaya warnanya mengikuti tema. Atribusi selalu terlihat di peta. Sumber data dan link "Laporkan kesalahan peta" ke `openstreetmap.org/fixthemap` ada di footer semua halaman.

### GPX

- GPX 1.1 dengan `<metadata>` (nama dan lisensi ODbL), `<wpt>` untuk titik utama, dan satu `<trk>` berisi `<trkpt>` dengan `<ele>`. Struktur ini sudah lolos validasi terhadap skema resmi.
- Tanpa `<time>`, karena ini rencana rute, bukan rekaman aktivitas. Di Garmin Connect filenya diimpor lewat menu Courses, bukan Import Data.
- Nama file: `monas-ke-kota-tua-jalan.gpx`. Nama titik dipotong di koma pertama, maksimal 40 karakter. Titik tanpa nama memakai "titik-awal" dan "tujuan".

### Mesin pencari dan link yang dibagikan

- Judulnya `Google Maps ke GPX tanpa berubah jadi rute mobil | Patok`: yang dicari orang, lalu yang membedakan situs ini.
- Semua tag sudah ada di HTML dari server, karena aplikasi chat tidak menjalankan JavaScript.
- Gambar untuk link yang dibagikan ada di `public/share.png`, 1200 × 630, di bawah 300 kB supaya tampil di WhatsApp. Gambar ini dibuat `npm run images` dari peta contoh, huruf, dan warna mode yang sama dengan situsnya.
- Alamat resmi diambil dari `NUXT_PUBLIC_SITE_URL`. Kalau kosong, dipakai alamat yang sedang dibuka. Parameter di belakang alamat tidak pernah ikut.
- Situs hanya punya satu halaman, dan alamat lain dibalas 404. Kalau semua alamat membalas halaman awal, mesin pencari menganggapnya isi ganda.

### Privasi

Situs tidak menyimpan link, gambar, maupun rute. Titik rute dikirim ke server FOSSGIS, yang mencatat permintaan di log servernya. Nama tempat yang dicari di papan gambar dikirim ke Photon. Ini ditulis singkat di footer.

## Tampilan

Layar utamanya HP, dan harus nyaman dilihat. Gayanya tetap neo brutalism: ink `#0A0A0A`, garis tepi hitam 2 px, sudut siku, Archivo Black untuk judul, dan Space Grotesk untuk teks. Bayangan keras hanya dipakai pada tombol utama, kartu yang bisa ditekan, dan modal.

Dasar semua halaman adalah **krem `#FBF5E6`**, dan warna cerah hanya dipakai di tempat yang berarti sesuatu. Versi pertama mewarnai seluruh halaman, dan hasilnya terlalu menyilaukan di layar HP.

Ciri khasnya adalah **warna mode**. Bilah atas, pilihan mode yang aktif, garis rute, dan tombol utama memakai satu warna sesuai mode yang aktif. Kalau mode berubah, semuanya berganti bersamaan. Nama modenya juga tertulis besar di samping jarak, jadi perubahan mode sulit terlewat.

| Mode | Warna | Kontras teks hitam |
| ---- | ----- | ------------------ |
| Belum ada mode | `#FFD84D` | 14,3:1 |
| Jalan | `#A3EB87` | 13,9:1 |
| Sepeda | `#86D2F9` | 11,9:1 |
| Motor | `#FF9C6E` | 9,6:1 |
| Mobil | `#F9A9DC` | 11,1:1 |

- Bentuk khasnya **patok kilometer**: kepala kuning membulat, badan putih. Dipakai untuk jarak, penanda titik di peta, langkah menyalin link, dan logo.
- Halaman awal berisi judul, janji situs dalam satu kalimat, kolom link, kartu rute contoh dengan gambar peta Monas ke Kota Tua, dan tiga langkah menyalin link.
- Gambar peta itu ada di `app/assets/contoh-rute.svg`, dibuat dari data OpenStreetMap. Warna garis dan patoknya tertulis di file itu, jadi ikut diganti kalau warna tema berubah.
- Grafik elevasi diwarnai menurut kemiringan, dan tiap tipe jalan serta permukaan punya warna tetap (`app/lib/chart-colors.ts`). Nama dan angkanya selalu tertulis di sampingnya, jadi tidak bergantung pada warna saja. Titik yang ditunjuk di grafik ikut tampil di peta.
- Tiap mode juga punya ikon dan teks, jadi tidak bergantung pada warna saja.
- Garis rute berwarna mode dengan tepi hitam tebal.
- Peta memakai warna datar: daratan krem, jalan putih bertepi cokelat muda, label seperlunya. Tepi jalan kecil lebih samar kalau dilihat dari jauh. Garis rute harus jadi elemen paling menonjol.
- Pergantian halaman hanya memudar sekejap, dan tempat peta sudah tersedia sebelum petanya selesai dimuat, supaya isinya tidak melompat.
- Selama hurufnya belum selesai dimuat, yang tampil huruf bawaan perangkat yang lebarnya sudah disamakan: Arial, atau Roboto di Android. Persentasenya di `main.css` dipilih dengan mengukur halaman awal di lebar layar 320 sampai 1920 px.
- Target sentuh minimal 44 px, fokus keyboard terlihat, dan gerakan modal serta tombol mati saat `prefers-reduced-motion`.
- Bahasa antarmuka: Indonesia.

## Tahapan

**Fase 0. Uji dengan link asli. Belum.** Butuh sekitar 10 link milik pemilik project. Ada dua pertanyaan yang belum terjawab:

- *Apakah link rute dari aplikasi Android membawa koordinat?* Kalau tidak, pencarian nama tempat naik dari daftar "Nanti", karena user harus menandai titik di hampir setiap link.
- *Seberapa mirip rutenya dengan Google?* Lolos kalau tidak ada mode yang salah baca, dan minimal 8 dari 10 rute selisih jaraknya paling banyak 10% dari angka di Google Maps. Kalau tidak lolos, opsi mesin rute disetel dulu.

**Fase 1. Inti tanpa tampilan. Selesai.** Pembaca link, `/api/resolve`, mesin rute, pembuat GPX, dan tesnya.

**Fase 2. Halaman. Selesai.** Input, pemilih mode, peta, semua keadaan di tabel atas, dan unduh GPX. Alurnya lolos tes otomatis di ukuran HP dan desktop, di Chrome, mesin Safari (WebKit), dan Firefox. Alur lengkapnya belum dicoba di HP sungguhan.

**Fase 3. Edit rute. Selesai.** Geser garis untuk menambah titik (di HP: ketuk garis, lalu geser titiknya), hapus titik geser, urungkan, dan kembali ke rute asli dari link. Hasil unduhan selalu sama dengan garis yang terlihat di peta.

**Fase 4. Rilis. Belum.** Deploy, alamat resmi di `NUXT_PUBLIC_SITE_URL`, email kontak di footer, header `X-Client-Id` ke Valhalla, dan pemberitahuan ke pengelola Valhalla sesuai permintaan mereka.
Tampilan link di WhatsApp dan di hasil pencarian baru bisa dicek setelah situsnya punya alamat publik.
Selesai kalau GPX berhasil diimpor ke aplikasi yang benar-benar dipakai pemilik project.

**Fase 5. Menggambar rute. Selesai.** User menggambar bentuk apa saja, lalu situs mencarikan jalan yang mengikutinya. Rancangannya di [spec tersendiri](2026-12-28-gambar-rute-design.md).

**Nanti, kalau terbukti perlu:** server Valhalla sendiri, tombol Share langsung dari HP, pencarian nama tempat, dan opsi hindari tol untuk mobil.

## Tes wajib

1. Link `!3e2` menghasilkan permintaan `pedestrian`, dan begitu juga untuk tiap mode lain.
2. Link tanpa mode menghasilkan pertanyaan ke user, bukan permintaan rute.
3. Kode mode yang tidak dikenal juga menghasilkan pertanyaan.
4. Mesin rute gagal: hasilnya error, dan tidak ada permintaan kedua dengan mode lain.
5. Titik yang baru berupa perkiraan tidak bisa masuk ke permintaan rute sebelum dikonfirmasi.
6. Titik geser dengan lintang negatif tetap terbaca, dan urutannya benar pada rute dengan persinggahan.
7. `dirflg=wf` terbaca sebagai jalan.
8. `geocode=` iPhone dengan lintang negatif menghasilkan koordinat yang benar.
9. `/maps/dir//Tujuan` menghasilkan titik awal kosong, dan ID fitur yang ditulis dengan `%3A` tetap terbaca.
10. Link di ujung teks petunjuk arah dari Android tetap ditemukan.
11. Rute motor mengirim `use_tolls: 0`, dan `has_toll: true` diteruskan sebagai peringatan.
12. GPX valid terhadap skema resmi GPX 1.1.
13. Alur lengkap di browser, dengan Valhalla tiruan supaya tes tidak membebani server publik.
14. Titik yang melebihi batas server dijelaskan sebagai titik terlalu banyak, bukan sebagai gangguan jaringan.
15. Tipe dan nama di GPX sesuai dengan mode rutenya, untuk keempat mode.
16. Modal pilihan mode yang ditutup tanpa memilih tidak mengubah rute yang sedang tampil dan tidak menghitung apa pun.
17. Di layar seukuran iPhone 15, jarak, pilihan mode, tombol unduh, dan petunjuk menandai titik terlihat tanpa menggulir.
18. Isi halaman rute tidak melompat saat petanya selesai dimuat, dan isi halaman awal tidak melompat saat huruf dan gambarnya selesai dimuat.
19. Judul, deskripsi, alamat resmi, dan gambar untuk link yang dibagikan terbaca tanpa JavaScript, dengan alamat lengkap.
20. Alamat yang tidak ada dibalas 404, bukan halaman awal.
21. Tipe jalan diminta dengan mode rutenya, hanya saat dibuka, dan jawaban untuk rute lama tidak pernah tampil di rute baru.
22. Grafik elevasi bisa dibaca dengan mouse, jari, dan keyboard, dan jalan datar tidak tampak berbukit.

## Batas server gratis

Aturan FOSSGIS untuk server rutenya: rata-rata paling banyak 10 permintaan per menit untuk seluruh aplikasi, bukan untuk situs ramai, dan tidak boleh jadi bagian utama layanan komersial. Situs juga wajib mencantumkan atribusi, link lapor kesalahan peta, dan email pengelola.

Itu cukup untuk dipakai sendiri dan teman. Kalau situs dibuka untuk umum secara serius atau dipasangi iklan, pasang Valhalla sendiri dengan data Indonesia dari Geofabrik (1,75 GB). Yang berubah hanya `NUXT_PUBLIC_ROUTING_URL`, dan batas jumlah titik serta jarak jalan kaki dan sepeda bisa dinaikkan.

## Di luar cakupan

Akun, riwayat rute, navigasi belokan, transit, dan waktu tempuh.

## Risiko

| Risiko | Penanganan |
| ------ | ---------- |
| Link rute dari aplikasi Android tidak membawa koordinat | Dijawab di Fase 0. Sementara itu ada pin perkiraan yang dikonfirmasi user |
| Garis berbeda dari Google di ruas tertentu | Fase 0, preview, geser garis, jarak ditampilkan jelas |
| Google mengubah format link | Pembaca terisolasi, fixture link asli, dan pesan error yang memberi jalan keluar |
| Google memblokir pembukaan short link | User tetap bisa menempel link panjang |
| Server FOSSGIS penuh atau mati | Pesan jelas, dan alamat mesin bisa diganti lewat konfigurasi |
| Data tol di OSM tidak lengkap | `has_toll` dicek, tapi tol yang belum ditandai di OSM bisa lolos |

## Yang dibutuhkan dari pemilik project

1. Sekitar 10 link rute asli beserta jaraknya di Google Maps. Yang paling penting adalah link yang dibagikan dari aplikasi Google Maps di HP Android. Sertakan minimal satu rute motor, dan satu dari iPhone kalau ada.
2. Skala pemakaian: pribadi atau umum. Sebelum dijawab, rancangan ini menganggap pribadi dan skala kecil.

## Sumber

- [Google Maps Platform Terms of Service](https://cloud.google.com/maps-platform/terms), pasal No Scraping dan No Use With Non-Google Maps
- [Maps Service Specific Terms](https://cloud.google.com/maps-platform/terms/maps-service-terms), pasal 20 Routes API
- [Cakupan Google Maps Platform](https://developers.google.com/maps/coverage)
- [Dokumentasi Maps URLs](https://developers.google.com/maps/documentation/urls/get-started)
- [Kode mode `!3e` dan rute alternatif `!5i`](https://mstickles.wordpress.com/2015/06/18/gmaps-urls-diropt1/)
- [Format link iPhone](https://github.com/zoltanandrasi/ihike/pull/6)
- [Teks share rute dari Android, laporan OsmAnd](https://github.com/osmandapp/OsmAnd/issues/22191)
- [Contoh link tempat dari Android tanpa koordinat](https://github.com/jaegerbobomb/escale/issues/20)
- [Contoh link rute tanpa koordinat, tes GeoShare](https://github.com/jakubvalenta/geoshare)
- [gmaps2gpx](https://pypi.org/project/gmaps2gpx/)
- [Aturan server FOSSGIS](https://www.fossgis.de/arbeitsgruppen/osm-server/nutzungsbedingungen/)
- [Valhalla](https://github.com/valhalla/valhalla)
- [OpenFreeMap](https://openfreemap.org/)
- [Data OSM Indonesia, Geofabrik](https://download.geofabrik.de/asia/indonesia.html)
- [Diskusi impor Courses di Garmin](https://forums.garmin.com/apps-software/mobile-apps-web/f/garmin-connect-web/91470/how-to-import-courses-into-garmin-connect)
