import type { Mode, RouteRequest, Stop } from '../types'

/** null kalau modenya belum dipilih atau ada titik tanpa koordinat pasti. Rutenya belum boleh dihitung. */
export function prepareRequest(mode: Mode | null, stops: Stop[]): RouteRequest | null {
  const known = stops.flatMap(({ pos, via }) => pos ? [{ pos, via }] : [])
  return mode === null || known.length < stops.length ? null : { mode, stops: known }
}
