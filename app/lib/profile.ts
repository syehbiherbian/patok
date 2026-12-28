import type { LatLon, TrackPoint } from './types'
import { distanceMeters } from './geo'

export interface ProfilePoint extends LatLon {
  km: number
  ele: number
  /** Kemiringan dalam persen. Negatif berarti turun. */
  slope: number
}

export interface ElevationProfile {
  points: ProfilePoint[]
  /** Batas bawah dan atas grafik, dalam meter. */
  floor: number
  ceiling: number
}

// Lebih rapat dari ini tidak terlihat di layar HP.
const STEPS = 160
// Data ketinggian ikut menghitung bangunan dan pohon. Rata-rata sepanjang ini meredam lonjakannya.
const SMOOTHING_M = 150
// Kemiringan diukur sejauh ini ke depan dan ke belakang. Lebih pendek dari ini, deraunya ikut terbaca.
const SLOPE_REACH_M = 150
// Jalan datar harus tampak datar, jadi grafiknya tidak pernah diperbesar melewati rentang ini.
const MIN_RANGE_M = 50

/**
 * Ketinggian di titik-titik berjarak sama sepanjang rute. null kalau tidak ada yang bisa digambar.
 * `distanceKm` adalah jarak dari server, supaya angka di grafik sama dengan angka di patok.
 */
export function elevationProfile(line: TrackPoint[], distanceKm: number): ElevationProfile | null {
  let travelled = 0
  const known = line.flatMap((point, i) => {
    if (i > 0) travelled += distanceMeters(line[i - 1]!, point)
    return point.ele === null ? [] : [{ lat: point.lat, lon: point.lon, ele: point.ele, meters: travelled }]
  })
  if (known.length < 2 || travelled === 0) return null

  const first = known[0]!.meters
  const last = known.at(-1)!.meters
  if (last === first) return null

  /** Titik di garis pada jarak tertentu dari awal rute. */
  const at = (meters: number) => {
    const here = Math.min(Math.max(meters, first), last)
    let low = 0
    let high = known.length - 1
    while (high - low > 1) {
      const middle = (low + high) >> 1
      if (known[middle]!.meters <= here) low = middle
      else high = middle
    }
    const [a, b] = [known[low]!, known[high]!]
    const share = b.meters > a.meters ? (here - a.meters) / (b.meters - a.meters) : 0
    const mix = (from: number, to: number) => from + (to - from) * share
    return { lat: mix(a.lat, b.lat), lon: mix(a.lon, b.lon), ele: mix(a.ele, b.ele) }
  }

  const spacing = (last - first) / STEPS
  const reach = Math.max(spacing, SMOOTHING_M) / 2
  const smooth = Array.from({ length: STEPS + 1 }, (_, i) => {
    const meters = first + i * spacing
    const nearby = [-1, -0.5, 0, 0.5, 1].map(share => at(meters + share * reach).ele)
    const { lat, lon } = at(meters)
    return { lat, lon, km: meters / travelled * distanceKm, ele: nearby.reduce((sum, ele) => sum + ele, 0) / nearby.length }
  })
  const span = Math.max(1, Math.round(SLOPE_REACH_M / spacing))
  const points = smooth.map((point, i) => {
    const before = Math.max(i - span, 0)
    const after = Math.min(i + span, STEPS)
    return { ...point, slope: (smooth[after]!.ele - smooth[before]!.ele) / ((after - before) * spacing) * 100 }
  })
  const heights = points.map(point => point.ele)
  const floor = Math.min(...heights)
  return { points, floor, ceiling: Math.max(...heights, floor + MIN_RANGE_M) }
}
