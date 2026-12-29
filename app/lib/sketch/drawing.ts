import type { LatLon } from '../types'
import type { Point } from './plane'
import { toPlane } from './plane'

/** Tempat yang dipilih user untuk berangkat. */
export interface StartPlace {
  name: string
  pos: LatLon
}

/** Gambar user: satu atau beberapa goresan yang ditelusuri rute secara berurutan. */
export interface Drawing {
  strokes: Point[][]
  /** Rutenya pulang ke titik awal. */
  isLoop: boolean
  /** Misalnya "Hati". Kosong untuk gambar tangan. */
  name: string
  /** Tempat berangkatnya, kalau gambarnya terpasang di sana. Rutenya mulai dari jalan terdekat di situ. */
  start?: StartPlace
  /** Jarak rute yang diminta user, dalam kilometer. Ukuran gambarnya mengikuti jarak ini. */
  km?: number
}

export interface Box {
  left: number
  top: number
  right: number
  bottom: number
}

export const NO_DRAWING: Drawing = { strokes: [], isLoop: false, name: '' }

const gap = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)

/**
 * Menambahkan goresan, atau memperbaiki garis yang ada kalau goresannya menindih sebagian. Arah dan
 * urutannya dipilih supaya sambungan ke gambar yang sudah ada sependek mungkin, karena sambungan itu
 * ikut jadi rute. Ujung yang lebih dekat dari `reach` langsung menyatu. Hasilnya belum terpasang di
 * tempat mulai, karena titik pertamanya bisa berganti, dan jarak yang diminta untuk gambar lamanya dilepas.
 */
export function addStroke(drawing: Drawing, stroke: Point[], reach: number): Drawing {
  const { strokes } = drawing
  if (stroke.length < 2) return drawing
  const first = strokes[0]?.[0]
  const last = strokes.at(-1)?.at(-1)
  const isContinuing = !drawing.isLoop && first && last && [first, last].some(end => gap(end, stroke[0]!) <= reach)
  if (strokes.length === 1 && !isContinuing) {
    const fixed = redraw(strokes[0]!, drawing.isLoop, stroke, reach)
    if (fixed) return { ...unpin(drawing), strokes: [fixed], km: undefined }
  }
  const joined = first && last ? join(drawing, stroke, first, last, reach) : [stroke]
  return { strokes: joined, isLoop: false, name: '' }
}

function join({ strokes, start }: Drawing, stroke: Point[], first: Point, last: Point, reach: number): Point[][] {
  const lines = [{ before: strokes, end: last }]
  // Gambar yang terpasang di tempat mulai hanya disambung di ujungnya, supaya berangkatnya tetap dari sana.
  if (!start) lines.push({ before: backwards(strokes), end: first })
  const { before, end, after } = lines
    .flatMap(line => [stroke, stroke.toReversed()].map(after => ({ ...line, after })))
    .reduce((best, option) => gap(option.end, option.after[0]!) < gap(best.end, best.after[0]!) ? option : best)
  if (gap(end, after[0]!) > reach) return [...before, after]
  return [...before.slice(0, -1), [...before.at(-1)!, ...after.slice(1)]]
}

const backwards = (strokes: Point[][]) => strokes.toReversed().map(stroke => stroke.toReversed())

/**
 * Goresan yang mulai dan berakhir di garis yang sudah ada mengganti bagian garis di antaranya. null kalau
 * goresannya tidak begitu, atau ujung-ujungnya terlalu rapat sehingga lebih mirip tambahan.
 */
function redraw(line: Point[], isLoop: boolean, stroke: Point[], reach: number): Point[] | null {
  const a = nearestOn(line, stroke[0]!)
  const b = nearestOn(line, stroke.at(-1)!)
  if (a.gap > reach || b.gap > reach || Math.abs(a.at - b.at) < reach * 2) return null
  const [from, to, piece] = a.at < b.at ? [a.at, b.at, stroke] : [b.at, a.at, stroke.toReversed()]
  const total = strokesLength([line])
  const [head, middle, tail] = [cut(line, 0, from), cut(line, from, to), cut(line, to, total)]
  if (!isLoop) return [...head, ...piece, ...tail]
  // Di garis tertutup, dua titik membaginya jadi dua bagian. Yang diganti adalah yang lebih dekat.
  const others = [...tail, ...head]
  return averageGap(piece, middle) <= averageGap(piece, others)
    ? closed([...head, ...piece, ...tail])
    : closed([...middle, ...piece.toReversed()])
}

const closed = (line: Point[]) => gap(line[0]!, line.at(-1)!) === 0 ? line : [...line, line[0]!]

/** Titik terdekat di garis: jaraknya, dan letaknya dihitung dari awal garis. */
function nearestOn(line: Point[], { x, y }: Point) {
  let nearest = { gap: Infinity, at: 0 }
  let travelled = 0
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!
    const b = line[i]!
    const length = gap(a, b)
    const share = length === 0 ? 0 : Math.min(1, Math.max(0, ((x - a.x) * (b.x - a.x) + (y - a.y) * (b.y - a.y)) / length ** 2))
    const away = Math.hypot(a.x + (b.x - a.x) * share - x, a.y + (b.y - a.y) * share - y)
    if (away < nearest.gap) nearest = { gap: away, at: travelled + length * share }
    travelled += length
  }
  return nearest
}

/** Bagian garis di antara dua letak, termasuk kedua ujungnya. */
function cut(line: Point[], from: number, to: number): Point[] {
  const points: Point[] = []
  let travelled = 0
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!
    const b = line[i]!
    const length = gap(a, b)
    const at = (place: number) => ({ x: a.x + (b.x - a.x) * (place - travelled) / length, y: a.y + (b.y - a.y) * (place - travelled) / length })
    if (length > 0 && travelled <= to && travelled + length >= from) {
      if (points.length === 0) points.push(at(Math.max(from, travelled)))
      points.push(at(Math.min(to, travelled + length)))
    }
    travelled += length
  }
  return points
}

const averageGap = (points: Point[], line: Point[]) =>
  line.length < 2 ? Infinity : points.reduce((sum, point) => sum + nearestOn(line, point).gap, 0) / points.length

/** Menutup gambar yang ujungnya sudah dekat dengan awalnya. Coretan yang masih pendek dibiarkan. */
export function closeLoop(drawing: Drawing, reach: number): Drawing {
  const [stroke, ...others] = drawing.strokes
  if (!stroke || others.length > 0 || drawing.isLoop) return drawing
  if (gap(stroke[0]!, stroke.at(-1)!) > reach || strokesLength([stroke]) < reach * 6) return drawing
  return { ...drawing, strokes: [closed(stroke)], isLoop: true }
}

/**
 * Memasang gambarnya di tempat mulai: digeser sependek mungkin sampai titik pertamanya tepat di sana.
 * Garis tertutup bisa mulai dari bagian mana pun. Kalau lebih jauh dari `reach`, gambarnya dibiarkan dan
 * tidak lagi terpasang. `point` diisi kalau rutenya berangkat dari jalan di dekat tempat itu.
 */
export function pin(drawing: Drawing, place: StartPlace, reach: number, point = toPlane(place.pos)): Drawing {
  if (drawing.strokes.length === 0) return drawing
  const strokes = startingNear(drawing, point)
  const first = strokes[0]![0]!
  if (gap(first, point) > reach) return unpin(drawing)
  const [dx, dy] = [point.x - first.x, point.y - first.y]
  return { ...drawing, strokes: strokes.map(stroke => stroke.map(({ x, y }) => ({ x: x + dx, y: y + dy }))), start: place }
}

export const unpin = (drawing: Drawing): Drawing => drawing.start ? { ...drawing, start: undefined } : drawing

/** Goresan yang sama, tapi ditelusuri mulai dari sedekat mungkin dengan titik ini. */
function startingNear({ strokes, isLoop, name }: Drawing, point: Point): Point[][] {
  if (isLoop) {
    const line = strokes[0]!
    const { at } = nearestOn(line, point)
    const turned = [...cut(line, at, strokesLength([line])), ...cut(line, 0, at).slice(1)]
    return [[...turned.slice(0, -1), turned[0]!]]
  }
  // Tulisan selalu dibaca dari huruf pertamanya.
  const isEndCloser = name === '' && gap(strokes.at(-1)!.at(-1)!, point) < gap(strokes[0]![0]!, point)
  return isEndCloser ? backwards(strokes) : strokes
}

/** Goresan yang mulai atau berakhir di sekitar tempat mulai disambungkan tepat ke sana. */
export function tieEnds(points: Point[], anchor: Point, isNear: (point: Point) => boolean): Point[] {
  const from = points.findIndex(point => !isNear(point))
  const to = points.findLastIndex(point => !isNear(point))
  if (from < 0) return [anchor]
  return [...(from > 0 ? [anchor] : []), ...points.slice(from, to + 1), ...(to < points.length - 1 ? [anchor] : [])]
}

/** Membuang titik yang tidak mengubah bentuk lebih dari `tolerance` (Ramer-Douglas-Peucker). */
export function simplify(points: Point[], tolerance: number): Point[] {
  if (points.length < 3) return points
  const isKept = new Uint8Array(points.length)
  isKept[0] = isKept[points.length - 1] = 1
  const waiting: [number, number][] = [[0, points.length - 1]]
  while (waiting.length > 0) {
    const [from, to] = waiting.pop()!
    const a = points[from]!
    const b = points[to]!
    const length = gap(a, b)
    let farthest = -1
    let distance = tolerance
    for (let i = from + 1; i < to; i++) {
      const p = points[i]!
      // Gambar yang tertutup mulai dan berakhir di titik yang sama, jadi garisnya bisa sepanjang nol.
      const away = length === 0 ? gap(a, p) : Math.abs((b.x - a.x) * (a.y - p.y) - (a.x - p.x) * (b.y - a.y)) / length
      if (away > distance) {
        farthest = i
        distance = away
      }
    }
    if (farthest < 0) continue
    isKept[farthest] = 1
    waiting.push([from, farthest], [farthest, to])
  }
  return points.filter((_, i) => isKept[i])
}

export function boxOf(strokes: Point[][]): Box {
  const box = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity }
  for (const { x, y } of strokes.flat()) {
    box.left = Math.min(box.left, x)
    box.top = Math.min(box.top, y)
    box.right = Math.max(box.right, x)
    box.bottom = Math.max(box.bottom, y)
  }
  return box
}

export const centerOf = ({ left, top, right, bottom }: Box): Point => ({ x: (left + right) / 2, y: (top + bottom) / 2 })

export interface Move {
  /** Titik yang tetap di tempat saat gambarnya diputar dan diperbesar. */
  pivot: Point
  dx: number
  dy: number
  /** Dalam radian, searah jarum jam di layar. */
  angle: number
  scale: number
}

export const NO_MOVE: Omit<Move, 'pivot'> = { dx: 0, dy: 0, angle: 0, scale: 1 }

export const transformPoint = ({ x, y }: Point, { pivot, dx, dy, angle, scale }: Move): Point => {
  const cos = Math.cos(angle) * scale
  const sin = Math.sin(angle) * scale
  return {
    x: pivot.x + dx + (x - pivot.x) * cos - (y - pivot.y) * sin,
    y: pivot.y + dy + (x - pivot.x) * sin + (y - pivot.y) * cos,
  }
}

export function transform(drawing: Drawing, move: Move): Drawing {
  return { ...drawing, strokes: drawing.strokes.map(stroke => stroke.map(point => transformPoint(point, move))) }
}

/** Posisi lain untuk gambar yang sama. */
export interface Placement {
  move: Move
  /** Titik di jalan tempat rutenya berangkat, kalau gambarnya terpasang di tempat mulai. */
  start?: Point
}

/** Posisi gambarnya yang sekarang. */
export const placementOf = ({ strokes, start }: Drawing): Placement =>
  ({ move: { ...NO_MOVE, pivot: centerOf(boxOf(strokes)) }, start: start && strokes[0]![0]! })

/** Gambarnya setelah pindah ke posisi itu. Garis tertutup bisa melewati tempat mulainya di bagian lain dari yang semula. */
export function place(drawing: Drawing, { move, start }: Placement): Drawing {
  const moved = transform(drawing, move)
  return drawing.start && start ? pin(moved, drawing.start, Infinity, start) : moved
}

/** Perubahan ukuran sekecil ini biasanya tidak disengaja, misalnya karena gambarnya hanya ingin diputar. */
const UNINTENDED = 0.08

/** Digeser, diputar, atau dibesarkan dengan jari. Ukuran pilihan user menggantikan jarak yang tadinya diminta. */
export function moveByHand(drawing: Drawing, move: Move): Drawing {
  const isResized = Math.abs(move.scale - 1) > UNINTENDED
  return transform(isResized ? { ...drawing, km: undefined } : drawing, move)
}

/** Panjang seluruh goresannya, tanpa sambungan. */
export function strokesLength(strokes: Point[][]): number {
  return strokes.reduce((sum, stroke) => sum + stroke.slice(1).reduce((length, point, i) => length + gap(stroke[i]!, point), 0), 0)
}
