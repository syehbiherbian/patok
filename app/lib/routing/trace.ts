import type { LatLon, Mode, Route, RouteFailure } from '../types'
import type { RoutingOptions } from './server'
import type { ValhallaTrip } from './valhalla'
import { askValhalla } from './server'
import { ELEVATION_INTERVAL_M, toProblem, toRoute } from './valhalla'

/** Bagian rute yang tersambung. `from` dan `to` menunjuk titik kiriman yang jadi ujungnya. */
export interface TracePart {
  route: Route
  from: number
  to: number
}

export type TraceResult = { ok: true, parts: TracePart[] } | RouteFailure

/** Dalam meter. Garis dari petak yang kasar sudah disederhanakan, jadi server mencari jalannya sedikit lebih jauh. */
const MATCHING = {
  exact: { search_radius: 20, gps_accuracy: 5 },
  rough: { search_radius: 35, gps_accuracy: 10 },
}

type TracedTrip = ValhallaTrip & { locations: { original_index: number }[] }

/**
 * Menjadikan garis dari gambar rute sungguhan untuk mode ini, lengkap dengan ketinggian dan aturan
 * beloknya. Kalau ada belokan yang dilarang, server memutusnya di situ dan bagiannya jadi lebih dari satu.
 */
export async function fetchTrace(mode: Mode, points: LatLon[], isRough: boolean, options: RoutingOptions): Promise<TraceResult> {
  try {
    const response = await askValhalla('trace_route', mode, {
      shape: points.map(({ lat, lon }) => ({ lat: round(lat), lon: round(lon) })),
      shape_match: 'map_snap',
      trace_options: isRough ? MATCHING.rough : MATCHING.exact,
      units: 'kilometers',
      directions_type: 'none',
      elevation_interval: ELEVATION_INTERVAL_M,
    }, options)
    if (response.status === 429) return { ok: false, reason: 'rate-limited' }
    const answer = await response.json()
    if (!response.ok) return toProblem(answer)
    const trips: TracedTrip[] = [answer.trip, ...(answer.alternates ?? []).map((other: { trip: TracedTrip }) => other.trip)]
    return {
      ok: true,
      parts: trips.map(trip => ({
        route: toRoute(mode, trip),
        from: trip.locations[0]!.original_index,
        to: trip.locations.at(-1)!.original_index,
      })),
    }
  }
  catch {
    return { ok: false, reason: 'network' }
  }
}

const round = (degrees: number) => Math.round(degrees * 1e6) / 1e6
