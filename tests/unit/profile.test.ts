import { describe, expect, it } from 'vitest'
import { elevationProfile } from '~/lib/profile'

// Di khatulistiwa, satu derajat bujur panjangnya 111,19493 km.
const at = (km: number, ele: number | null) => ({ lat: 0, lon: km / 111.19493, ele })

describe('elevationProfile', () => {
  it('mengikuti ketinggian menurut jarak, bukan menurut jumlah titik garis', () => {
    // Titiknya rapat di awal. Puncaknya tetap harus ada di km 8.
    const profile = elevationProfile([at(0, 100), at(0.1, 100), at(0.2, 100), at(8, 500), at(10, 100)], 10.2)!
    // Jarak di patok datang dari server. Ujung grafiknya harus menyebut angka yang sama.
    expect(profile.points[0]!.km).toBe(0)
    expect(profile.points.at(-1)!.km).toBe(10.2)
    const peak = profile.points.reduce((a, b) => b.ele > a.ele ? b : a)
    expect(peak.km / 1.02).toBeCloseTo(8, 0)
    expect(peak.lon).toBeCloseTo(peak.km / 1.02 / 111.19493, 5)
    expect(peak.ele).toBeGreaterThan(470)
    expect(profile.floor).toBeCloseTo(100, -1)
    expect(profile.ceiling).toBeCloseTo(peak.ele, 5)
  })

  it('tidak membuat jalan datar tampak berbukit', () => {
    const profile = elevationProfile([at(0, 3), at(1, 9), at(2, 2), at(3, 8)], 3)!
    expect(profile.ceiling - profile.floor).toBe(50)
  })

  it('meredam lonjakan sempit, yang biasanya bangunan', () => {
    const profile = elevationProfile([at(0, 10), at(1, 10), at(1.01, 60), at(1.02, 10), at(2, 10)], 2)!
    expect(Math.max(...profile.points.map(p => p.ele))).toBeLessThan(30)
  })

  it('melewati titik tanpa data ketinggian', () => {
    const profile = elevationProfile([at(0, 100), at(1, null), at(2, 200)], 2)!
    expect(profile.points.find(p => p.km >= 1)!.ele).toBeCloseTo(150, -1)
  })

  it.each([
    ['tidak ada data ketinggian', [at(0, null), at(1, null)]],
    ['garisnya tidak punya panjang', [at(1, 5), at(1, 5)]],
    ['garisnya kosong', []],
  ])('tidak ada grafik kalau %s', (_, line) => {
    expect(elevationProfile(line, 1)).toBeNull()
  })
})
