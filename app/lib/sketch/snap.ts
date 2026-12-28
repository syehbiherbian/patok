import type { Mode } from '../types'
import type { Drawing } from './drawing'
import type { Guide } from './guide'
import type { Tuning } from './match'
import type { Point } from './plane'
import type { Road } from './roads'
import { makeGuide, turnGuide } from './guide'
import { Matcher } from './match'
import { metersPerUnit } from './plane'
import { RoadGraph } from './road-graph'
import { similarity } from './similarity'

export interface Snap {
  /** Garis rute di bidang peta, pasangan x, y. */
  line: Float64Array
  lengthM: number
  /** 0 sampai 1. */
  similarity: number
}

/**
 * Toleransi mengikuti ukuran gambar, supaya hati 1 km dan hati 10 km sama-sama terbaca sebagai hati.
 * Kalau terlalu kecil untuk gambar besar, memutari bandara atau hutan jadi terlalu mahal dan rutenya mentok.
 */
const TOLERANCE_SHARE = 0.025
const TOLERANCE_M = { min: 20, max: 300 }

const NARROW_M = 700
/**
 * Dicoba berurutan sampai bentuknya jadi. Yang lebih lebar untuk sungai, rel, lembah, dan jalan besar
 * searah, yang baru bisa diseberangi setelah memutar jauh.
 */
const WIDE_M = [4500, 18_000, 60_000]
/** Di bawah ini bentuknya sudah sulit dikenali. */
export const RECOGNIZABLE = 0.55
/** Di bawah ini masih layak dicari jalan lain, asal gambarnya tidak sedang digeser. */
const GOOD = 0.72
/** Titik dari server berjarak 100 m, jadi lingkarannya harus menutupi jalan di antaranya. */
const AVOID_RADIUS_M = 55
const AVOID_COST_M = 400
/** Selisih yang masih wajar untuk menyambung ujung gambar tertutup. */
const CLOSING_M = 1500

/** Menempelkan gambar ke jalan untuk satu mode. Jalannya ditambahkan petak demi petak. */
export class Snapper {
  readonly graph: RoadGraph
  private readonly matcher: Matcher
  private previous: number[] | null = null

  constructor(mode: Mode) {
    this.graph = new RoadGraph(mode)
    this.matcher = new Matcher(this.graph)
  }

  addTile(x: number, y: number, roads: Road[]) {
    this.graph.addTile(x, y, roads)
  }

  /** Membuat jalan di sekitar titik-titik ini jauh lebih mahal, tapi tidak menutupnya. */
  avoid(points: Point[]) {
    const { headX, headY, cost, arcCount } = this.graph
    const unit = metersPerUnit(points[0]!.y)
    const reach = (AVOID_RADIUS_M / unit) ** 2
    for (let arc = 0; arc < arcCount; arc++) {
      if (points.some(({ x, y }) => (headX[arc]! - x) ** 2 + (headY[arc]! - y) ** 2 < reach)) cost[arc]! += AVOID_COST_M / unit
    }
  }

  /**
   * `isMoving` untuk gambar yang sedang digeser: rute sebelumnya dipakai sebagai patokan, jadi jauh
   * lebih cepat, tapi rute yang sama sekali lain tidak ikut dicari.
   */
  snap({ strokes, isLoop }: Pick<Drawing, 'strokes' | 'isLoop'>, isMoving = false): Snap | null {
    const all = strokes.flat()
    if (all.length < 2 || this.graph.arcCount === 0) return null
    const { tolerance, unit } = scaleOf(all)
    const tuning = (slackM: number): Tuning => ({
      tolerance,
      turn: tolerance * 0.75,
      uTurn: tolerance * (this.graph.mode === 'jalan' || this.graph.mode === 'sepeda' ? 2.5 : 8),
      slack: slackM / unit,
    })
    const guide = makeGuide(strokes, tolerance * 1.2)
    if (guide.weights.length < 2) return null

    let best = null as { arcs: number[], snap: Snap } | null
    const consider = (arcs: number[] | null) => {
      if (!arcs || arcs.length < 2) return
      const line = this.lineOf(arcs)
      const snap = { line, lengthM: this.lengthOf(arcs) * unit, similarity: similarity(line, strokes) }
      if (!best || snap.similarity > best.snap.similarity) best = { arcs, snap }
    }
    const isGood = () => best !== null && best.snap.similarity >= (isMoving ? RECOGNIZABLE : GOOD) && !this.isLost(best.arcs, guide, tolerance)

    if (isMoving && this.previous) consider(this.follow(guide, tuning(NARROW_M), isLoop, this.previous, CLOSING_M / unit))
    for (const slack of WIDE_M) if (!isGood()) consider(this.search(guide, tuning(slack), isLoop))
    // Tidak ada jalan pulang, misalnya karena searah. Rute terbuka masih lebih berguna daripada tidak ada.
    if (!best && isLoop) consider(this.search(guide, tuning(WIDE_M.at(-1)!), false))
    this.previous = best?.arcs ?? null
    return best?.snap ?? null
  }

  private search(guide: Guide, tuning: Tuning, isLoop: boolean) {
    const path = this.matcher.open(guide, tuning)
    if (!path) return null
    if (!isLoop || path.length < 8) return path.map(step => step.arc)
    const { arc, at } = this.anchor(guide.points, path)
    const loop = this.matcher.loop(turnGuide(guide, at), tuning, arc)
    return loop && this.startNear(loop.map(step => step.arc), guide.points[0]!, guide.points[1]!)
  }

  /** Seperti `search`, tapi hanya di sekitar rute yang sudah ada. */
  private follow(guide: Guide, tuning: Tuning, isLoop: boolean, previous: number[], closing: number) {
    const near = (prices: Float64Array, extra = 0) => prices.map(price => price + tuning.slack + extra)
    const path = this.matcher.open(guide, tuning, near(this.matcher.prices(guide, tuning, previous)))
    if (!path) return null
    if (!isLoop || path.length < 8) return path.map(step => step.arc)
    const { arc, at } = this.anchor(guide.points, path)
    const turned = turnGuide(guide, at)
    // Rute terbuka tadi, dimulai dari jangkarnya. Sambungan di bekas ujungnya belum diketahui.
    const middle = path.findIndex(step => step.arc === arc && step.at === at)
    const opened = [...path.slice(middle), ...path.slice(0, middle + 1)].map(step => step.arc)
    const loop = this.matcher.loop(turned, tuning, arc, near(this.matcher.prices(turned, tuning, opened), closing))
    return loop && this.startNear(loop.map(step => step.arc), guide.points[0]!, guide.points[1]!)
  }

  /** Langkah di sekitar pertengahan rute yang paling dekat dengan gambarnya. */
  private anchor(points: Float64Array, path: { arc: number, at: number }[]) {
    const { headX, headY } = this.graph
    const gap = ({ arc, at }: { arc: number, at: number }) => (headX[arc]! - points[at * 2]!) ** 2 + (headY[arc]! - points[at * 2 + 1]!) ** 2
    return path
      .slice(path.length >> 2, Math.ceil(path.length * 0.75))
      .reduce((best, step) => gap(step) < gap(best) ? step : best)
  }

  /** Memutar rute tertutup supaya mulai dari tempat user mulai menggambar. */
  private startNear(loop: number[], x: number, y: number) {
    const { headX, headY } = this.graph
    const gap = (arc: number) => (headX[arc]! - x) ** 2 + (headY[arc]! - y) ** 2
    // Potongan pertama dan terakhirnya sama.
    const body = loop.slice(1)
    const start = body.reduce((best, arc, k) => gap(arc) < gap(body[best]!) ? k : best, 0)
    return [body[start]!, ...body.slice(start + 1), ...body.slice(0, start + 1)]
  }

  /** Rutenya berhenti di tengah jalan, jadi gambarnya tidak diikuti sampai selesai. */
  private isLost(arcs: number[], { points }: Guide, tolerance: number) {
    const { headX, headY } = this.graph
    const last = arcs.at(-1)!
    const first = arcs[0]!
    const limit = tolerance * 8
    return Math.hypot(headX[last]! - points.at(-2)!, headY[last]! - points.at(-1)!) > limit
      || Math.hypot(headX[first]! - points[0]!, headY[first]! - points[1]!) > limit
  }

  private lengthOf(arcs: number[]) {
    return arcs.slice(1).reduce((sum, arc) => sum + this.graph.length[arc]!, 0)
  }

  private lineOf(arcs: number[]) {
    const { headX, headY } = this.graph
    // Rutenya mulai di ujung potongan pertama.
    const line = [headX[arcs[0]!]!, headY[arcs[0]!]!]
    for (const arc of arcs.slice(1)) this.graph.shapeOf(arc, line, true)
    return Float64Array.from(line)
  }
}

function scaleOf(points: Point[]) {
  const xs = points.map(point => point.x)
  const ys = points.map(point => point.y)
  const size = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys))
  const unit = metersPerUnit(points[0]!.y)
  const toleranceM = Math.min(Math.max(size * unit * TOLERANCE_SHARE, TOLERANCE_M.min), TOLERANCE_M.max)
  return { unit, tolerance: toleranceM / unit }
}
