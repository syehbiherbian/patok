import type { Mode, Route, RouteFailure, RouteRequest, RouteResult, TrackPoint } from '../types'
import type { RoutingOptions } from './server'
import { climbMeters, elevationAlong } from './elevation'
import { decodePolyline } from './polyline'
import { askValhalla } from './server'

interface ValhallaLeg {
  shape: string
  elevation?: number[]
  elevation_interval?: number
}

export interface ValhallaTrip {
  legs: ValhallaLeg[]
  summary: { length: number, has_toll: boolean }
}

export const ELEVATION_INTERVAL_M = 30

/**
 * Menghitung rute dengan mode yang diminta. Kalau gagal, sebabnya dikembalikan apa adanya.
 * Fungsi ini tidak boleh mencoba ulang dengan mode lain.
 */
export async function fetchRoute(request: RouteRequest, options: RoutingOptions): Promise<RouteResult> {
  try {
    const response = await askValhalla('route', request.mode, {
      locations: request.stops.map(({ pos, via }) => ({
        lat: pos.lat,
        lon: pos.lon,
        // Tidak boleh putar balik di titik geser, tapi batas ruasnya tetap dibutuhkan untuk mengedit.
        type: via ? 'break_through' : 'break',
      })),
      units: 'kilometers',
      directions_type: 'none',
      elevation_interval: ELEVATION_INTERVAL_M,
    }, options)
    if (response.status === 429) return { ok: false, reason: 'rate-limited' }
    const answer = await response.json()
    return response.ok
      ? { ok: true, route: toRoute(request.mode, answer.trip) }
      : toProblem(answer)
  }
  catch {
    return { ok: false, reason: 'network' }
  }
}

export function toRoute(mode: Mode, trip: ValhallaTrip): Route {
  const line: TrackPoint[] = []
  const legEnds: number[] = []
  for (const leg of trip.legs) {
    const points = decodePolyline(leg.shape)
    const elevations = elevationAlong(points, leg.elevation, leg.elevation_interval ?? ELEVATION_INTERVAL_M)
    points.forEach((point, i) => {
      // Titik pertama ruas ini sama dengan titik terakhir ruas sebelumnya.
      if (i > 0 || line.length === 0) line.push({ ...point, ele: elevations[i] ?? null })
    })
    legEnds.push(line.length - 1)
  }
  const samples = trip.legs.flatMap(leg => leg.elevation ?? [])
  return {
    mode,
    distanceKm: trip.summary.length,
    ascentM: climbMeters(samples),
    descentM: climbMeters(samples.toReversed()),
    hasToll: trip.summary.has_toll,
    line,
    legEnds,
  }
}

// Daftar kode: https://valhalla.github.io/valhalla/api/turn-by-turn/api-reference/#internal-error-codes-and-conditions
export function toProblem(answer: { error_code?: number, error?: string }): RouteFailure {
  // Batas server hanya tertulis di teksnya, misalnya "Exceeded max locations: 10".
  const limit = Number(/\d+/.exec(answer.error ?? '')?.[0]) || undefined
  switch (answer.error_code) {
    case 150:
      return { ok: false, reason: 'too-many-stops', maxStops: limit }
    case 154:
      return { ok: false, reason: 'too-far', limitKm: limit && limit / 1000 }
    case 170:
    case 442:
    // Dua yang terakhir untuk garis dari gambar, yang dicocokkan dengan jalan.
    case 443:
    case 444:
      return { ok: false, reason: 'no-path' }
    case 171:
      return { ok: false, reason: 'no-road-nearby' }
    default:
      return { ok: false, reason: 'network' }
  }
}
