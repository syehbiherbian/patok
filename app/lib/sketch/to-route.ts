import type { TracePart, TraceResult } from '../routing/trace'
import type { LatLon, Mode, Route, RouteFailure, RouteRequest, RouteResult } from '../types'
import type { SnapAnswer, SnapAsk } from './client'
import type { Drawing } from './drawing'
import type { Point } from './plane'
import { distanceMeters } from '../geo'
import { climbMeters } from '../routing/elevation'
import { metersPerUnit, toLatLon, toPlane } from './plane'

export interface DrawingIo {
  snap: (ask: SnapAsk) => Promise<SnapAnswer>
  trace: (mode: Mode, points: LatLon[]) => Promise<TraceResult>
  route: (request: RouteRequest) => Promise<RouteResult>
}

/** Lebih rapat dari ini server mengikuti tiap lekuk kecil dan lebih sering terputus. */
const STEP_M = 100
/** Server hanya menerima 10 titik per rute, dan tiap celah butuh dua. */
const MAX_GAPS = 5

/**
 * Mengubah gambar jadi rute sungguhan. Bentuknya dicocokkan di browser, lalu server memeriksanya
 * dengan aturan jalan mode itu. Kalau ada bagian yang tidak boleh dilewati, gambarnya dicocokkan sekali
 * lagi lewat jalan lain, dan celah yang tersisa disambung. Paling banyak tiga permintaan ke server,
 * semuanya dengan mode yang sama.
 */
export async function routeDrawing(mode: Mode, drawing: Drawing, io: DrawingIo): Promise<RouteResult> {
  let best: TracePart[] | null = null
  let avoid: Point[] = []
  for (let attempt = 1; attempt <= 2; attempt++) {
    const snapped = await io.snap({ mode, drawing, isMoving: false, avoid })
    if (!snapped.ok) return { ok: false, reason: snapped.reason === 'offline' ? 'network' : snapped.reason }
    const points = everyStep(snapped.line)
    const traced = await io.trace(mode, points)
    if (!traced.ok) {
      if (!best) return inDrawingTerms(traced)
      break
    }
    if (!best || traced.parts.length < best.length) best = traced.parts
    if (best.length === 1) return { ok: true, route: best[0]!.route }
    avoid = gapsOf(traced.parts).flatMap(([from, to]) => points.slice(from, to + 1)).map(toPlane)
  }
  return bridge(mode, best!, io)
}

/** Gambar tidak punya titik yang bisa digeser, jadi sebab gagalnya disebut menurut gambarnya. */
function inDrawingTerms(failure: RouteFailure): RouteFailure {
  if (failure.reason === 'too-far') return { ok: false, reason: 'too-big' }
  if (failure.reason === 'no-road-nearby') return { ok: false, reason: 'no-roads' }
  return failure
}

const gapsOf = (parts: TracePart[]) => parts.slice(1).map((part, i) => [parts[i]!.to, part.from] as const)

/** Menyambung bagian-bagian yang terputus lewat jalan terpendek, dalam satu permintaan. */
async function bridge(mode: Mode, parts: TracePart[], io: DrawingIo): Promise<RouteResult> {
  if (parts.length - 1 > MAX_GAPS) return { ok: false, reason: 'no-path' }
  const ends = parts.slice(1).flatMap((part, i) => [parts[i]!.route.line.at(-1)!, part.route.line[0]!])
  const result = await io.route({ mode, stops: ends.map(pos => ({ pos: { lat: pos.lat, lon: pos.lon }, via: false })) })
  if (!result.ok) return inDrawingTerms(result)
  const { line, legEnds, hasToll } = result.route
  // Ruas genap mengisi celah. Ruas ganjil mengulang bagian yang sudah ada, jadi dibuang.
  const pieces = parts.flatMap((part, i) => {
    if (i === 0) return [part.route.line]
    const leg = i * 2 - 2
    return [line.slice(leg === 0 ? 0 : legEnds[leg - 1], legEnds[leg]! + 1), part.route.line]
  })
  return { ok: true, route: joinLines(mode, pieces, hasToll || parts.some(part => part.route.hasToll)) }
}

function joinLines(mode: Mode, pieces: Route['line'][], hasToll: boolean): Route {
  const line = pieces.flat().filter((point, i, all) => i === 0 || point.lat !== all[i - 1]!.lat || point.lon !== all[i - 1]!.lon)
  const heights = line.map(point => point.ele)
  return {
    mode,
    distanceKm: line.slice(1).reduce((sum, point, i) => sum + distanceMeters(line[i]!, point), 0) / 1000,
    ascentM: climbMeters(heights),
    descentM: climbMeters(heights.toReversed()),
    hasToll,
    line,
    legEnds: [line.length - 1],
  }
}

/** Titik-titik di sepanjang garis dengan jarak yang sama. Titik awal dan akhirnya selalu ikut. */
function everyStep(line: Float64Array): LatLon[] {
  const step = STEP_M / metersPerUnit(line[1]!)
  const points = [toLatLon({ x: line[0]!, y: line[1]! })]
  let left = step
  for (let i = 2; i < line.length; i += 2) {
    const [ax, ay, bx, by] = [line[i - 2]!, line[i - 1]!, line[i]!, line[i + 1]!]
    const length = Math.hypot(bx - ax, by - ay)
    for (; left < length; left += step) points.push(toLatLon({ x: ax + (bx - ax) * left / length, y: ay + (by - ay) * left / length }))
    left -= length
  }
  points.push(toLatLon({ x: line.at(-2)!, y: line.at(-1)! }))
  return points
}
