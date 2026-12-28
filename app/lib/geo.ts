import type { LatLon, Route } from './types'

const EARTH_RADIUS_M = 6_371_000

/** Jarak lurus di permukaan bumi (haversine). */
export function distanceMeters(a: LatLon, b: LatLon): number {
  const rad = Math.PI / 180
  const h = Math.sin((b.lat - a.lat) * rad / 2) ** 2
    + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin((b.lon - a.lon) * rad / 2) ** 2
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(h))
}

/** Titik terdekat di garis rute, dan ruas tempatnya: ruas `leg` menghubungkan titik `leg` dan `leg + 1`. */
export function nearestOnRoute(route: Pick<Route, 'line' | 'legEnds'>, pos: LatLon): { leg: number, pos: LatLon } {
  // Bumi dianggap datar di sekitar titik ini. Satu derajat bujur makin pendek saat menjauh dari khatulistiwa.
  const lonScale = Math.cos(pos.lat * Math.PI / 180)
  let nearest = { distance: Infinity, segment: 0, pos }
  for (let i = 0; i + 1 < route.line.length; i++) {
    const a = route.line[i]!
    const b = route.line[i + 1]!
    const dx = (b.lon - a.lon) * lonScale
    const dy = b.lat - a.lat
    const px = (pos.lon - a.lon) * lonScale
    const py = pos.lat - a.lat
    const lengthSquared = dx * dx + dy * dy
    const along = lengthSquared === 0 ? 0 : Math.min(1, Math.max(0, (px * dx + py * dy) / lengthSquared))
    const distance = (px - along * dx) ** 2 + (py - along * dy) ** 2
    if (distance < nearest.distance) {
      nearest = {
        distance,
        segment: i,
        pos: { lat: a.lat + along * dy, lon: a.lon + along * (b.lon - a.lon) },
      }
    }
  }
  return { leg: route.legEnds.findIndex(end => nearest.segment < end), pos: nearest.pos }
}
