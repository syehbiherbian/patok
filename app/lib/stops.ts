import type { StartPlace } from './sketch/drawing'
import type { LatLon, Stop } from './types'

/** Nama yang ditampilkan untuk tiap titik. Titik tanpa nama disebut menurut perannya. */
export function labelStops(stops: Stop[]): string[] {
  let waypoint = 0
  return stops.map((stop, i) => {
    if (stop.via) return 'Titik geser'
    const isMiddle = i > 0 && i < stops.length - 1
    if (isMiddle) waypoint++
    if (stop.name) return stop.name
    if (isMiddle) return `Persinggahan ${waypoint}`
    return i === 0 ? 'Titik awal' : 'Tujuan'
  })
}

/** Lokasi yang dibaca dari perangkatnya tidak punya nama. */
export const startLabel = ({ name }: StartPlace) => name || 'Lokasi saya'
export const startingFrom = ({ name }: StartPlace) => `Mulai dari ${name || 'lokasi Anda'}`

/** Huruf titik utama, sama seperti di Google Maps. Titik geser tidak punya huruf. */
export function stopLetters(stops: Stop[]): (string | null)[] {
  let count = 0
  return stops.map(stop => stop.via ? null : String.fromCharCode(65 + count++))
}

export const INDONESIA = { center: { lat: -2.5, lon: 118 }, zoom: 4 }

/** Bagian peta yang dibuka saat user harus menentukan sendiri lokasi titik ke-`index`. */
export function whereToLook(index: number, stops: Stop[], view: LatLon | null): { center: LatLon, zoom: number } {
  const guess = stops[index]?.guess
  if (guess) return { center: guess, zoom: 16 }
  if (view) return { center: view, zoom: 13 }

  let nearest: LatLon | null = null
  let gap = Infinity
  for (const [i, stop] of stops.entries()) {
    const hint = stop.pos ?? stop.guess
    if (!hint || Math.abs(i - index) >= gap) continue
    nearest = hint
    gap = Math.abs(i - index)
  }
  return nearest ? { center: nearest, zoom: 13 } : INDONESIA
}
