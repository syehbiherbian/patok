import type { LatLon } from '../types'

/** Membaca garis terkompresi dari Valhalla. Formatnya sama dengan milik Google, tapi enam angka desimal. */
export function decodePolyline(encoded: string): LatLon[] {
  const points: LatLon[] = []
  let next = 0
  let lat = 0
  let lon = 0

  function readDelta(): number {
    let bits = 0
    let shift = 0
    let chunk: number
    do {
      chunk = encoded.charCodeAt(next++) - 63
      bits |= (chunk & 0x1F) << shift
      shift += 5
    } while (chunk >= 0x20)
    return bits & 1 ? ~(bits >> 1) : bits >> 1
  }

  while (next < encoded.length) {
    lat += readDelta()
    lon += readDelta()
    points.push({ lat: lat / 1e6, lon: lon / 1e6 })
  }
  return points
}
