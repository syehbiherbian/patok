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

/** Kebalikannya, untuk mengirim garis yang sama kembali ke Valhalla. */
export function encodePolyline(points: LatLon[]): string {
  let encoded = ''

  function writeDelta(delta: number) {
    let bits = delta < 0 ? ~(delta << 1) : delta << 1
    while (bits >= 0x20) {
      encoded += String.fromCharCode((0x20 | (bits & 0x1F)) + 63)
      bits >>= 5
    }
    encoded += String.fromCharCode(bits + 63)
  }

  let lat = 0
  let lon = 0
  for (const point of points) {
    const next = { lat: Math.round(point.lat * 1e6), lon: Math.round(point.lon * 1e6) }
    writeDelta(next.lat - lat)
    writeDelta(next.lon - lon)
    lat = next.lat
    lon = next.lon
  }
  return encoded
}
