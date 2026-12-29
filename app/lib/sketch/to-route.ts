import type { TracePart, TraceResult } from '../routing/trace'
import type { DrawnResult } from '../planner'
import type { LatLon, Mode, Route, RouteFailure, RouteRequest, RouteResult } from '../types'
import type { SnapAnswer, SnapAsk } from './client'
import type { Drawing } from './drawing'
import type { Point } from './plane'
import { distanceMeters } from '../geo'
import { climbMeters } from '../routing/elevation'
import { fitLength, isNear, zoomFor } from './distance'
import { place, placementOf } from './drawing'
import { metersPerUnit, tileScale, toLatLon, toPlane } from './plane'

export interface DrawingIo {
  snap: (ask: SnapAsk) => Promise<SnapAnswer>
  /** `isRough` untuk garis dari petak yang kasar, yang tidak selalu tepat di tengah jalannya. */
  trace: (mode: Mode, points: LatLon[], isRough: boolean) => Promise<TraceResult>
  route: (request: RouteRequest) => Promise<RouteResult>
}

/**
 * Jarak antartitik yang dikirim ke server. Lebih rapat dari ini server mengikuti tiap lekuk kecil dan
 * lebih sering terputus. Di petak yang lebih kasar jaraknya ikut lebih jauh, sampai batas ini.
 */
const STEP_M = { fine: 100, most: 250 }
/** Server hanya menerima 10 titik per rute, dan tiap celah butuh dua. */
const MAX_GAPS = 5

/**
 * Mengubah gambar jadi rute sungguhan. Bentuknya dicocokkan di browser, lalu server memeriksanya
 * dengan aturan jalan mode itu. Kalau ada bagian yang tidak boleh dilewati, gambarnya dicocokkan sekali
 * lagi lewat jalan lain, dan celah yang tersisa disambung. Semua permintaannya dengan mode yang sama.
 */
export async function routeDrawing(mode: Mode, drawing: Drawing, io: DrawingIo): Promise<DrawnResult> {
  const { drawing: sized, answer } = await sizeForMode(mode, drawing, io)
  const result = await check(mode, sized, answer, io)
  return result.ok && sized !== drawing ? { ...result, drawing: sized } : result
}

/**
 * Di mode lain, gambar yang sama menghasilkan rute dengan panjang yang berbeda. Kalau jaraknya diminta,
 * ukurannya dipaskan dulu.
 */
async function sizeForMode(mode: Mode, drawing: Drawing, io: DrawingIo): Promise<{ drawing: Drawing, answer: SnapAnswer }> {
  const match = (changed: Drawing) => io.snap({ mode, drawing: changed, isMoving: false })
  const answer = await match(drawing)
  if (!drawing.km || !answer.ok || isNear(answer, drawing.km)) return { drawing, answer }
  const spot = await fitLength(placementOf(drawing), drawing.km, async (option) => {
    const tried = await match(place(drawing, option))
    return tried.ok ? tried : null
  }, 0, answer)
  return spot && spot.snap !== answer ? { drawing: place(drawing, spot), answer: { ok: true, ...spot.snap } } : { drawing, answer }
}

async function check(mode: Mode, drawing: Drawing, answer: SnapAnswer, io: DrawingIo): Promise<RouteResult> {
  const coarseness = tileScale(zoomFor(drawing))
  const isRough = coarseness > 1
  let best: TracePart[] | null = null
  let avoid: Point[] = []
  for (let attempt = 1; attempt <= 2; attempt++) {
    const snapped = attempt === 1 ? answer : await io.snap({ mode, drawing, isMoving: false, avoid })
    if (!snapped.ok) return { ok: false, reason: snapped.reason === 'offline' ? 'network' : snapped.reason }
    const points = everyStep(snapped.line, Math.min(STEP_M.fine * coarseness, STEP_M.most))
    const traced = await io.trace(mode, points, isRough)
    if (!traced.ok) {
      if (!best) return inDrawingTerms(traced)
      break
    }
    if (!best || traced.parts.length < best.length) best = traced.parts
    if (best.length === 1) return { ok: true, route: best[0]!.route }
    avoid = gapsOf(traced.parts).flatMap(([from, to]) => points.slice(from, to + 1)).map(toPlane)
  }
  return bridge(mode, best!, isRough, io)
}

/** Gambar tidak punya titik yang bisa digeser, jadi sebab gagalnya disebut menurut gambarnya. */
function inDrawingTerms(failure: RouteFailure): RouteFailure {
  if (failure.reason === 'too-far') return { ok: false, reason: 'too-big' }
  if (failure.reason === 'no-road-nearby') return { ok: false, reason: 'no-roads' }
  return failure
}

const gapsOf = (parts: TracePart[]) => parts.slice(1).map((part, i) => [parts[i]!.to, part.from] as const)

/**
 * Menyambung bagian-bagian yang terputus lewat jalan terpendek. Server ikut menghitung jarak di antara
 * celahnya, jadi di gambar besar celahnya ditanyakan satu per satu.
 */
async function bridge(mode: Mode, parts: TracePart[], isLarge: boolean, io: DrawingIo): Promise<RouteResult> {
  const gaps = parts.slice(1).map((part, i) => [parts[i]!.route.line.at(-1)!, part.route.line[0]!])
  if (gaps.length > MAX_GAPS) return { ok: false, reason: 'no-path' }
  const links: Route['line'][] = []
  let hasToll = parts.some(part => part.route.hasToll)
  for (const batch of isLarge ? gaps.map(gap => [gap]) : [gaps]) {
    const result = await io.route({ mode, stops: batch.flat().map(({ lat, lon }) => ({ pos: { lat, lon }, via: false })) })
    if (!result.ok) return inDrawingTerms(result)
    const { line, legEnds } = result.route
    // Ruas genap mengisi celah. Ruas ganjil mengulang bagian yang sudah ada, jadi dibuang.
    for (const i of batch.keys()) links.push(line.slice(i === 0 ? 0 : legEnds[i * 2 - 1], legEnds[i * 2]! + 1))
    hasToll ||= result.route.hasToll
  }
  const pieces = parts.flatMap((part, i) => i === 0 ? [part.route.line] : [links[i - 1]!, part.route.line])
  return { ok: true, route: joinLines(mode, pieces, hasToll) }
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
function everyStep(line: Float64Array, stepM: number): LatLon[] {
  const step = stepM / metersPerUnit(line[1]!)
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
