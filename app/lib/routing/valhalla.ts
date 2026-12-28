import type { Mode, Route, RouteRequest, RouteResult, TrackPoint } from '../types'
import { climbMeters, elevationAlong } from './elevation'
import { decodePolyline } from './polyline'

export interface RoutingOptions {
  baseUrl: string
  /** Nama situs untuk pengelola server publik. Kosong berarti tidak dikirim. */
  clientId: string
  fetch?: typeof globalThis.fetch
}

interface ValhallaLeg {
  shape: string
  elevation?: number[]
  elevation_interval?: number
}

interface ValhallaTrip {
  legs: ValhallaLeg[]
  summary: { length: number, has_toll: boolean }
}

const ELEVATION_INTERVAL_M = 30
const TIMEOUT_MS = 20_000

const PROFILES: Record<Mode, { costing: string, options?: Record<string, number> }> = {
  jalan: { costing: 'pedestrian' },
  sepeda: { costing: 'bicycle' },
  // Profil motor bawaan memilih jalan tol. `use_highways: 0` jangan ditambahkan: jalan arteri ikut
  // dihindari dan rutenya memutar jauh (Jakarta-Bandung 225 km, padahal cukup 176 km).
  motor: { costing: 'motorcycle', options: { use_tolls: 0 } },
  mobil: { costing: 'auto' },
}

/**
 * Menghitung rute dengan mode yang diminta. Kalau gagal, sebabnya dikembalikan apa adanya.
 * Fungsi ini tidak boleh mencoba ulang dengan mode lain.
 */
export async function fetchRoute(request: RouteRequest, options: RoutingOptions): Promise<RouteResult> {
  const send = options.fetch ?? globalThis.fetch
  const profile = PROFILES[request.mode]
  try {
    const response = await send(`${options.baseUrl.replace(/\/$/, '')}/route`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(options.clientId && { 'x-client-id': options.clientId }),
      },
      body: JSON.stringify({
        locations: request.stops.map(({ pos, via }) => ({
          lat: pos.lat,
          lon: pos.lon,
          // Tidak boleh putar balik di titik geser, tapi batas ruasnya tetap dibutuhkan untuk mengedit.
          type: via ? 'break_through' : 'break',
        })),
        costing: profile.costing,
        costing_options: profile.options && { [profile.costing]: profile.options },
        units: 'kilometers',
        directions_type: 'none',
        elevation_interval: ELEVATION_INTERVAL_M,
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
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

function toRoute(mode: Mode, trip: ValhallaTrip): Route {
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
  return {
    mode,
    distanceKm: trip.summary.length,
    ascentM: climbMeters(trip.legs.flatMap(leg => leg.elevation ?? [])),
    hasToll: trip.summary.has_toll,
    line,
    legEnds,
  }
}

// Daftar kode: https://valhalla.github.io/valhalla/api/turn-by-turn/api-reference/#internal-error-codes-and-conditions
function toProblem(answer: { error_code?: number, error?: string }): RouteResult {
  // Batas server hanya tertulis di teksnya, misalnya "Exceeded max locations: 10".
  const limit = Number(/\d+/.exec(answer.error ?? '')?.[0]) || undefined
  switch (answer.error_code) {
    case 150:
      return { ok: false, reason: 'too-many-stops', maxStops: limit }
    case 154:
      return { ok: false, reason: 'too-far', limitKm: limit && limit / 1000 }
    case 170:
    case 442:
      return { ok: false, reason: 'no-path' }
    case 171:
      return { ok: false, reason: 'no-road-nearby' }
    default:
      return { ok: false, reason: 'network' }
  }
}
