// Link asli dari sumber publik, disalin persis seperti hasil membuka short link-nya.

/** Contoh di halaman mapstogpx.com: jalan kaki, tiga titik geser. */
export const PARIS_WALK = 'https://www.google.fr/maps/dir/Tour+Eiffel/Place+de+la+Concorde,+75008+Paris/@48.8610272,2.2976892,15z/data=!4m29!4m28!1m20!1m1!1s0x0:0x8ddca9ee380ef7e0!2m2!1d2.2944813!2d48.8583701!3m4!1m2!1d2.3006785!2d48.8622221!3s0x47e66fe0aab82c67:0x499693758ea7b14b!3m4!1m2!1d2.3085378!2d48.8645685!3s0x47e66fdb01a6ebeb:0xf85081fe18632fb7!3m4!1m2!1d2.3101692!2d48.868824!3s0x47e66fc50df8630d:0xec6886dd1a0596b0!1m5!1m1!1s0x47e66fcd61ae0a01:0x18030de10e25ab2c!2m2!1d2.3212357!2d48.8656331!3e2?hl=en&shorturl=1'

/** Contoh di README gmaps2gpx: mobil, satu titik geser, tujuan hanya koordinat di path (`!1m0`). */
export const GOA_DRIVE = 'https://www.google.com/maps/dir/Club+Mahindra+Resort+-+Assonora,+Goa,+Survey+No+16,+Assonora+Resorts,+0+%26+7%2F0,+near+Water+treatment+plant,+Bardez,+Goa,+Asnode,+Goa+403503/15.7079393,73.710957/@15.642051,73.7610689,35582m/am=t/data=!3m1!1e3!4m14!4m13!1m10!1m1!1s0x3bbf95a10951e01d:0x14b6e197e0af3410!2m2!1d73.9063846!2d15.6301!3m4!1m2!1d73.799708!2d15.6181539!3s0x3bbfeb74f461e315:0x66d9ee5d5897e98b!1m0!3e0?entry=tts'

/** Contoh di tes GeoShare: titik awal kosong, tujuan hanya ID fitur tanpa koordinat. */
export const PERTH_NO_COORDS = 'https://www.google.com/maps/dir//The+Station,+1+Mends+St,+South+Perth+WA+6151/@-31.9614112,115.8523381,14z/data=!4m6!4m5!1m0!1m2!1m1!1s0x2a32a529928d7447%3A0x4a1084749ffdee05!3e0!11m1!6b1?entry=ml&utm_campaign=ml-navnp-dr&coh=230964'

/** Contoh di tes ehparkleh: transit, dan `data=` terpotong sehingga jumlah tokennya kurang. */
export const SINGAPORE_TRANSIT_CUT = 'https://www.google.com/maps/dir/Jewel+Changi+Airport/Bras+Basah+Road,+Carlton+Hotel+Singapore,+Singapore/@1.3571262,103.9870761,17.92z/am=t/data=!4m14!4m13!1m5!1m1!1s0x31da17be147e79c3:0xb809d0f172526ac3!2m2!1d103.9897598!2d1.3602094!3e3?entry=tts'

// Struktur link iPhone di bawah sama persis dengan link asli, termasuk `dirflg=wf` dan ID fitur
// di dalam `geocode`. Lokasinya diganti supaya repo ini tidak memuat alamat orang.

/** iPhone: jalan kaki dari Monas ke Kota Tua, tujuan berupa koordinat. */
export const IPHONE_WALK = 'https://www.google.com/maps?geocode=FVjFof8dwA1eBiktsWTn0vVpLjHIvOng4dYqPQ%3D%3D;FWBiov8ddNddBg%3D%3D&daddr=-6.1352000,106.8133000&saddr=Monumen+Nasional,+Gambir,+Jakarta+Pusat&dirflg=wf&ftid=0x2e69f5d2e764b12d:0x3d2ad6e1e0e9bcc8&g_st=ic'

/** iPhone: dua tujuan berurutan, semuanya berupa nama. */
export const IPHONE_TWO_DESTINATIONS = 'https://maps.google.com/?geocode=FVjFof8dwA1eBg%3D%3D;FWAdof8d7KpdBg%3D%3D;FWBiov8ddNddBg%3D%3D&daddr=Gelora+Bung+Karno+to:Museum+Fatahillah&saddr=Monas&dirflg=b&g_st=ic'
