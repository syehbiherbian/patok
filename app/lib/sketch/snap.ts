import type { Mode } from '../types'
import type { Box, Drawing } from './drawing'
import type { Guide } from './guide'
import type { Step, Tuning } from './match'
import type { Point } from './plane'
import type { Road } from './roads'
import { boxOf } from './drawing'
import { makeGuide, turnGuide } from './guide'
import { Matcher } from './match'
import { metersPerUnit, TILE_ZOOM, tileScale } from './plane'
import { RoadGraph } from './road-graph'
import { similarity } from './similarity'

export interface Snap {
  /** Garis rute di bidang peta, pasangan x, y. */
  line: Float64Array
  lengthM: number
  /** 0 sampai 1. */
  similarity: number
}

/** Rute yang sudah ditemukan, dan kotak gambarnya waktu itu. */
interface Known {
  arcs: number[]
  similarity: number
  box: Box
}

/**
 * Toleransi mengikuti ukuran gambar, supaya hati 1 km dan hati 10 km sama-sama terbaca sebagai hati.
 * Kalau terlalu kecil untuk gambar besar, memutari bandara atau hutan jadi terlalu mahal dan rutenya mentok.
 * Batasnya untuk petak zoom 14, dan ikut membesar di petak yang lebih kasar.
 */
const TOLERANCE_SHARE = 0.025
const TOLERANCE_M = { min: 20, max: 300 }

/**
 * Jarak yang mengikuti ukuran gambar: sekian kali toleransinya, tapi paling sedikit sekian meter.
 * Sungai dan jalan besar di kota lebarnya tetap, sedangkan di gambar puluhan kilometer halangannya
 * gunung dan hutan, jadi jalan memutarnya juga jauh lebih panjang.
 */
interface Reach {
  m: number
  tolerances: number
}

/** Jalan di kiri dan kanan garisnya yang ikut dimuat. */
const MARGIN: Reach = { m: 400, tolerances: 4.4 }
const NARROW: Reach = { m: 700, tolerances: 2.4 }
/**
 * Lebar pencariannya, dicoba berurutan sampai bentuknya jadi. Yang lebih lebar untuk sungai, rel, lembah,
 * dan jalan besar searah, yang baru bisa diseberangi setelah memutar jauh.
 */
const WIDE: [Reach, Reach, Reach] = [{ m: 4500, tolerances: 32 }, { m: 18_000, tolerances: 60 }, { m: 60_000, tolerances: 200 }]
/** Kalau dengan itu pun rutenya mentok, misalnya di pegunungan. Ini paling lama, jadi hanya kalau perlu. */
const LAST_RESORT: Reach = { m: 0, tolerances: 880 }
/** Selisih yang masih wajar untuk menyambung ujung gambar tertutup. */
const CLOSING: Reach = { m: 1500, tolerances: 5.6 }
/** Di bawah ini bentuknya sudah sulit dikenali. */
export const RECOGNIZABLE = 0.55
/** Di bawah ini masih layak dicari jalan lain, asal gambarnya tidak sedang digeser. */
const GOOD = 0.72
/** Untuk gambar tertutup, rute terbuka harus lebih mirip sebanyak ini supaya dipakai. */
const OPEN_MARGIN = 0.1
/** Titik yang dikirim ke server berjarak 100 m, atau 250 m untuk gambar besar. Lingkarannya harus menutupi jalan di antaranya. */
const AVOID_RADIUS_M = 55
const AVOID_COST_M = 400
/** Selama gambarnya diputar, potongan jalan tempat berangkatnya tidak perlu berganti. Dalam satuan petak. */
const SAME_START = 60
/**
 * Kemiripan rute sebelumnya dengan gambar yang sudah digeser boleh turun sebanyak ini. Kalau lebih,
 * mengikutinya malah lebih lama daripada mencari dari awal, sampai 20 kali di gambar puluhan kilometer.
 */
const DRIFT = 0.1
/** Cukup untuk semua yang dicoba dalam satu pencarian posisi. */
const MAX_KNOWN = 80
/**
 * Jarak antartitik gambar yang ditelusuri, dibanding toleransinya. Gambar besar memuat jauh lebih banyak
 * jalan, dan dengan titik yang lebih jarang bentuknya tetap sama miripnya.
 */
const SPACING = { fine: 1.2, coarse: 1.8 }

/** Arah gambarnya dibaca sampai titik ke sekian, supaya getaran di awal goresan tidak berpengaruh. */
const HEADING = 2

const arcsOf = (steps: Step[] | null) => steps && steps.map(step => step.arc)

/** Simpangan yang wajar untuk gambar sebesar ini. */
function toleranceOf(strokes: Point[][], zoom: number) {
  const { left, top, right, bottom } = boxOf(strokes)
  const meter = tileScale(zoom) / metersPerUnit(strokes[0]![0]!.y)
  return Math.min(Math.max(Math.max(right - left, bottom - top) * TOLERANCE_SHARE, TOLERANCE_M.min * meter), TOLERANCE_M.max * meter)
}

const reachOf = ({ m, tolerances }: Reach, strokes: Point[][], tolerance: number) =>
  Math.max(m / metersPerUnit(strokes[0]![0]!.y), tolerances * tolerance)

/** Sejauh ini jalan di kiri dan kanan garisnya perlu dimuat, supaya jurang dan hutan bisa diputari. */
export const marginOf = (strokes: Point[][], zoom: number) => reachOf(MARGIN, strokes, toleranceOf(strokes, zoom))

/** Menempelkan gambar ke jalan untuk satu mode. Jalannya ditambahkan petak demi petak. */
export class Snapper {
  readonly graph: RoadGraph
  private readonly matcher: Matcher
  /** Dari yang terbaru. Setelah mencari posisi, rute yang di layar bukan yang terakhir dicoba. */
  private known: Known[] = []

  constructor(mode: Mode, zoom = TILE_ZOOM) {
    this.graph = new RoadGraph(mode, zoom)
    this.matcher = new Matcher(this.graph)
  }

  addTile(x: number, y: number, roads: Road[]) {
    this.graph.addTile(x, y, roads)
  }

  /** Membuat jalan di sekitar titik-titik ini jauh lebih mahal, tapi tidak menutupnya. */
  avoid(points: Point[]) {
    const { headX, headY, cost, arcCount } = this.graph
    const meter = this.meterAt(points[0]!)
    const reach = (AVOID_RADIUS_M * meter) ** 2
    for (let arc = 0; arc < arcCount; arc++) {
      if (points.some(({ x, y }) => (headX[arc]! - x) ** 2 + (headY[arc]! - y) ** 2 < reach)) cost[arc]! += AVOID_COST_M * meter
    }
  }

  /** Satu meter dari angka-angka di atas, dalam satuan bidang. */
  private meterAt({ y }: Point) {
    return this.graph.scale / metersPerUnit(y)
  }

  /**
   * `isMoving` untuk gambar yang sedang digeser: rute sebelumnya dipakai sebagai patokan selama masih
   * dekat, jadi jauh lebih cepat, tapi rute yang sama sekali lain tidak ikut dicari. Gambar yang
   * terpasang di tempat mulai selalu berangkat dari jalan di sekitar titik pertamanya.
   */
  snap({ strokes, isLoop, start }: Pick<Drawing, 'strokes' | 'isLoop' | 'start'>, isMoving = false): Snap | null {
    const all = strokes.flat()
    if (all.length < 2 || this.graph.arcCount === 0) return null
    const tolerance = toleranceOf(strokes, this.graph.zoom)
    const tuning = (width: Reach): Tuning => ({
      tolerance,
      turn: tolerance * 0.75,
      uTurn: tolerance * (this.graph.mode === 'jalan' || this.graph.mode === 'sepeda' ? 2.5 : 8),
      slack: reachOf(width, strokes, tolerance),
    })
    const guide = makeGuide(strokes, tolerance * (this.graph.scale > 1 ? SPACING.coarse : SPACING.fine))
    if (guide.weights.length < 2) return null

    let best = null as { arcs: number[], snap: Snap } | null
    const consider = (arcs: number[] | null, margin = 0) => {
      if (!arcs || arcs.length < 2) return
      const line = this.lineOf(arcs)
      const snap = { line, lengthM: this.lengthOf(arcs) * metersPerUnit(all[0]!.y), similarity: similarity(line, strokes) }
      if (!best || snap.similarity > best.snap.similarity + margin) best = { arcs, snap }
    }
    const isAtLeast = (least: number) => best !== null && best.snap.similarity >= least
    const isDone = (least: number) => isAtLeast(least) && !this.isLost(best!.arcs, guide, tolerance, !!start)

    const box = boxOf(strokes)
    const previous = isMoving ? this.routeNear(box, strokes) : null
    const routes = start
      ? this.fromStart(guide, tuning, isLoop, previous, () => isAtLeast(RECOGNIZABLE))
      : this.fromAnywhere(guide, tuning, isLoop, previous, reachOf(CLOSING, strokes, tolerance))
    for (const arcs of routes) {
      consider(arcs)
      if (isDone(isMoving ? RECOGNIZABLE : GOOD)) break
    }
    if (!isMoving && !isDone(RECOGNIZABLE) && reachOf(LAST_RESORT, strokes, tolerance) > reachOf(WIDE[2], strokes, tolerance)) {
      const [from] = start ? this.startsOf(guide) : []
      consider(from === undefined ? this.search(guide, tuning(LAST_RESORT), isLoop) : this.leave(from, guide, tuning(LAST_RESORT), isLoop))
    }
    // Jalan pulangnya tidak ada atau memutar terlalu jauh, misalnya karena searah. Rute terbuka masih
    // lebih berguna daripada rute tertutup yang tidak berbentuk.
    if (isLoop && !isAtLeast(RECOGNIZABLE)) {
      const from = start ? this.startsOf(guide)[0] : undefined
      consider(arcsOf(this.matcher.open(guide, tuning(WIDE[2]), null, from)), OPEN_MARGIN)
    }
    if (!best) return null
    const found = { arcs: best.arcs, similarity: best.snap.similarity, box }
    this.known = isMoving ? [found] : [found, ...this.known].slice(0, MAX_KNOWN)
    return best.snap
  }

  /** Rute untuk gambar yang letaknya paling dekat dengan yang sekarang, kalau masih cukup dekat untuk diikuti. */
  private routeNear({ left, top, right, bottom }: Box, strokes: Point[][]) {
    const gap = ({ box }: Known) => Math.hypot(box.left - left, box.top - top, box.right - right, box.bottom - bottom)
    const [nearest] = this.known.toSorted((a, b) => gap(a) - gap(b))
    return nearest && similarity(this.lineOf(nearest.arcs), strokes) >= nearest.similarity - DRIFT ? nearest.arcs : null
  }

  /** Rute yang boleh berangkat dari mana saja, dari cara mencari yang paling cepat. */
  private* fromAnywhere(guide: Guide, tuning: (width: Reach) => Tuning, isLoop: boolean, previous: number[] | null, closing: number) {
    if (previous) yield this.follow(guide, tuning(NARROW), isLoop, previous, closing)
    for (const width of WIDE) yield this.search(guide, tuning(width), isLoop)
  }

  /**
   * Rute yang harus berangkat dari jalan di sekitar titik pertama gambarnya. Jalan terdekat bisa saja
   * buntu atau di seberang sungai, jadi jalan di sebelahnya ikut dicoba selama bentuknya belum jadi.
   */
  private* fromStart(guide: Guide, tuning: (width: Reach) => Tuning, isLoop: boolean, previous: number[] | null, isShaped: () => boolean) {
    const starts = this.startsOf(guide)
    const route = (arc: number, width: Reach, limits?: Float64Array) => this.leave(arc, guide, tuning(width), isLoop, limits)
    if (previous && starts.some(arc => this.gap(arc, previous[0]!) < SAME_START * this.graph.scale)) {
      yield route(previous[0]!, NARROW, this.around(guide, tuning(NARROW), previous))
    }
    const [narrow, wide, widest] = WIDE
    for (const width of [narrow, wide]) {
      for (const arc of starts) {
        yield route(arc, width)
        if (isShaped()) break
      }
    }
    // Pencarian terlebar paling lama, jadi hanya dari jalan terdekat.
    if (starts.length > 0) yield route(starts[0]!, widest)
  }

  /** Rute yang berangkat dari potongan jalan ini. */
  private leave(arc: number, guide: Guide, tuning: Tuning, isLoop: boolean, limits: Float64Array | null = null) {
    return arcsOf(isLoop ? this.matcher.loop(guide, tuning, arc, limits) : this.matcher.open(guide, tuning, limits, arc))
  }

  private startsOf({ points }: Guide) {
    const at = (i: number): Point => ({ x: points[i * 2]!, y: points[i * 2 + 1]! })
    return this.matcher.startsNear(at(0), at(Math.min(HEADING, points.length / 2 - 1)))
  }

  /** Titik-titik di jalan tempat rutenya bisa berangkat dari sini, dari yang terdekat. */
  startsNear(point: Point): Point[] {
    const { headX, headY } = this.graph
    return this.matcher.startsNear(point).map(arc => ({ x: headX[arc]!, y: headY[arc]! }))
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
    const path = this.matcher.open(guide, tuning, this.around(guide, tuning, previous))
    if (!path) return null
    if (!isLoop || path.length < 8) return path.map(step => step.arc)
    const { arc, at } = this.anchor(guide.points, path)
    const turned = turnGuide(guide, at)
    // Rute terbuka tadi, dimulai dari jangkarnya. Sambungan di bekas ujungnya belum diketahui.
    const middle = path.findIndex(step => step.arc === arc && step.at === at)
    const opened = [...path.slice(middle), ...path.slice(0, middle + 1)].map(step => step.arc)
    const loop = this.matcher.loop(turned, tuning, arc, this.around(turned, tuning, opened, closing))
    return loop && this.startNear(loop.map(step => step.arc), guide.points[0]!, guide.points[1]!)
  }

  /** Batas biaya supaya yang dicari hanya jalan di sekitar rute ini. */
  private around(guide: Guide, tuning: Tuning, route: number[], extra = 0) {
    return this.matcher.prices(guide, tuning, route).map(price => price + tuning.slack + extra)
  }

  private gap(a: number, b: number) {
    const { headX, headY } = this.graph
    return Math.hypot(headX[a]! - headX[b]!, headY[a]! - headY[b]!)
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

  /**
   * Rutenya berhenti di tengah jalan, jadi gambarnya tidak diikuti sampai selesai. Dari tempat mulai
   * yang dipilih, jalan terdekatnya memang bisa jauh. Itu bukan berarti rutenya berhenti.
   */
  private isLost(arcs: number[], { points }: Guide, tolerance: number, isPinned: boolean) {
    const { headX, headY } = this.graph
    const gap = (arc: number, x: number, y: number) => Math.hypot(headX[arc]! - x, headY[arc]! - y)
    const before = gap(arcs[0]!, points[0]!, points[1]!)
    const after = gap(arcs.at(-1)!, points.at(-2)!, points.at(-1)!)
    const limit = tolerance * 8
    return isPinned ? after > before + limit : Math.max(before, after) > limit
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
