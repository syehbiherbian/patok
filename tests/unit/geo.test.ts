import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { distanceMeters, nearestOnRoute } from '~/lib/geo'
import { climbMeters, elevationAlong } from '~/lib/routing/elevation'
import { decodePolyline, encodePolyline } from '~/lib/routing/polyline'

describe('distanceMeters', () => {
  it.each([
    ['satu derajat lintang', { lat: 0, lon: 0 }, { lat: 1, lon: 0 }, 111194.9],
    ['Monas ke Museum Fatahillah', { lat: -6.1754, lon: 106.8272 }, { lat: -6.1352, lon: 106.8133 }, 4726.8],
  ])('mengukur %s', (_, a, b, meters) => {
    expect(distanceMeters(a, b)).toBeCloseTo(meters, 0)
  })
})

describe('decodePolyline', () => {
  it('membaca contoh resmi Google dengan ketelitian enam angka milik Valhalla', () => {
    expect(decodePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@')).toEqual([
      { lat: 3.85, lon: -12.02 }, { lat: 4.07, lon: -12.095 }, { lat: 4.3252, lon: -12.6453 },
    ])
  })
})

describe('encodePolyline', () => {
  it('menghasilkan teks yang sama dengan kiriman Valhalla', () => {
    const shape = JSON.parse(readFileSync(new URL('../fixtures/valhalla-roads.json', import.meta.url), 'utf8')).shape
    expect(encodePolyline(decodePolyline(shape))).toBe(shape)
  })
})

describe('elevationAlong', () => {
  // Di khatulistiwa, satu derajat bujur panjangnya 111194,93 m.
  const at = (meters: number) => ({ lat: 0, lon: meters / 111194.93 })

  it('memberi elevasi tiap titik dari sampel berjarak tetap', () => {
    const result = elevationAlong([at(0), at(15), at(30), at(45)], [100, 130, 160], 30)
    expect(result.map(e => Math.round(e!))).toEqual([100, 115, 130, 160])
  })

  it('memperlakukan sampel terakhir sebagai ujung ruas, bukan kelipatan interval', () => {
    const result = elevationAlong([at(0), at(60), at(70)], [0, 0, 0, 100], 30)
    expect(result.map(e => Math.round(e!))).toEqual([0, 0, 100])
  })

  it('tidak menganggap penanda "tidak ada data" dari Valhalla sebagai ketinggian', () => {
    expect(elevationAlong([at(0), at(30)], [32768, 32768], 30)).toEqual([null, null])
    expect(climbMeters([5, 32768, 5])).toBe(0)
  })

  it('mengembalikan null kalau server tidak memberi elevasi', () => {
    expect(elevationAlong([at(0), at(30)], undefined, 30)).toEqual([null, null])
  })
})

describe('climbMeters', () => {
  it.each([
    ['menjumlahkan satu tanjakan penuh', [0, 50, 100], 100],
    ['mengabaikan naik turun kecil di jalan datar', [5, 8, 3, 9, 4, 7, 2], 0],
    ['mengabaikan cekungan kecil di tengah tanjakan', [0, 50, 45, 100], 100],
    ['menghitung dua tanjakan yang terpisah', [0, 50, 30, 80], 100],
    ['tidak menghitung turunan', [100, 50, 0], 0],
  ])('%s', (_, samples, meters) => {
    expect(climbMeters(samples)).toBe(meters)
  })

  it('mengembalikan null kalau tidak ada data elevasi', () => {
    expect(climbMeters([null, null])).toBeNull()
  })
})

describe('nearestOnRoute', () => {
  const at = (lat: number, lon: number) => ({ lat, lon, ele: null })
  // Dua ruas: ke timur sampai bujur 2, lalu ke utara.
  const route = { line: [at(0, 0), at(0, 1), at(0, 2), at(1, 2)], legEnds: [2, 3] }

  it.each([
    ['di tengah garis lurus', { lat: 0.1, lon: 0.25 }, 0, { lat: 0, lon: 0.25 }],
    ['di potongan kedua ruas yang sama', { lat: -0.1, lon: 1.5 }, 0, { lat: 0, lon: 1.5 }],
    ['di ruas kedua', { lat: 0.5, lon: 2.1 }, 1, { lat: 0.5, lon: 2 }],
    ['lewat dari ujung garis', { lat: 3, lon: 2 }, 1, { lat: 1, lon: 2 }],
  ])('menempelkan titik %s', (_, pos, leg, expected) => {
    const hit = nearestOnRoute(route, pos)
    expect(hit.leg).toBe(leg)
    expect(hit.pos.lat).toBeCloseTo(expected.lat, 3)
    expect(hit.pos.lon).toBeCloseTo(expected.lon, 3)
  })

  it('membandingkan jarak sebenarnya, bukan selisih derajat', () => {
    // Di lintang 60, 0,10 derajat bujur (5,6 km) lebih dekat daripada 0,08 derajat lintang (8,9 km).
    const north = { line: [at(60.08, 9), at(60.08, 10), at(60.08, 10.1), at(59, 10.1)], legEnds: [1, 3] }
    const hit = nearestOnRoute(north, { lat: 60, lon: 10 })
    expect(hit.leg).toBe(1)
    expect(hit.pos.lon).toBeCloseTo(10.1, 5)
  })

  it('tetap bekerja kalau dua titik berurutan sama persis', () => {
    const still = { line: [at(0, 0), at(0, 0), at(0, 1)], legEnds: [2] }
    expect(nearestOnRoute(still, { lat: 0, lon: 0.5 })).toEqual({ leg: 0, pos: { lat: 0, lon: 0.5 } })
  })
})
