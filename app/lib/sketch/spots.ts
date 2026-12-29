import type { Spot } from './client'
import type { Box, Drawing, Placement } from './drawing'
import type { Point } from './plane'
import { isNear, scoreOf } from './distance'
import { boxOf, centerOf, NO_MOVE, transformPoint } from './drawing'

/** Posisi yang akhirnya ditawarkan. */
const OFFERS = 5

interface Search {
  /** Mencocokkan satu posisi dengan jalan. null kalau di sana tidak ada jalan. */
  fit: (place: Placement) => Promise<Spot | null>
  /** Pencariannya sudah tidak dibutuhkan lagi. */
  isStopped: () => boolean
  /** Jarak rute yang diminta. */
  km?: number
  /** Setelah sekian lama, pencariannya berhenti dengan posisi yang sudah didapat. */
  enoughMs?: number
  now?: () => number
}

/**
 * Mencocokkan posisi-posisi ini satu per satu, lalu mengurutkannya dari yang paling mirip. Yang jaraknya
 * meleset hanya dipakai kalau tidak ada yang lebih baik. null kalau dihentikan di tengah jalan.
 */
export async function fitMoves(places: Iterable<Placement>, { fit, isStopped, km, enoughMs = Infinity, now = () => performance.now() }: Search): Promise<Spot[] | null> {
  const end = now() + enoughMs
  const spots: Spot[] = []
  for (const place of places) {
    if (isStopped()) return null
    if (spots.length > 0 && now() > end) break
    const spot = await fit(place)
    if (spot) spots.push(spot)
  }
  if (isStopped()) return null
  spots.sort((a, b) => scoreOf(b.snap, km) - scoreOf(a.snap, km))
  const near = spots.filter(({ snap }) => isNear(snap, km))
  return near.length > 0 ? near.slice(0, OFFERS) : spots.slice(0, 1)
}

/** Garis dibedakan menjadi delapan arah, masing-masing selebar 22,5 derajat. */
const DIRECTIONS = 8
/** Tambahan jarak, dibanding ukuran gambar, untuk jalan yang arahnya berbeda 0 sampai 4 langkah. */
const WRONG_WAY = [0, 0.004, 0.012, 0.016, 0.018]
/** Jarak yang lebih jauh dari ini, dibanding ukuran gambar, sama buruknya. */
const FAR = 0.09
const SAMPLES = 130
const ANGLES = [-15, -10, -5, 0, 5, 10, 15].map(degrees => degrees * Math.PI / 180)
const SCALES = [0.85, 1, 1.18]

/**
 * Peta jarak ke jalan terdekat yang searah, untuk menilai ribuan posisi gambar dengan cepat. Nilainya
 * perkiraan kasar: jalan yang terputus baru ketahuan saat posisinya dicocokkan sungguhan.
 */
export class RoadField {
  private readonly width: number
  private readonly height: number
  private readonly cell: number
  private readonly left: number
  private readonly top: number
  private readonly far: number
  private readonly fields: Float32Array[]

  /** `roads` berisi garis jalan di bidang peta, masing-masing deretan pasangan x, y. `size` ukuran gambarnya. */
  constructor(roads: Iterable<number[]>, area: Box, size: number) {
    this.cell = size / 250
    this.left = area.left
    this.top = area.top
    this.width = Math.ceil((area.right - area.left) / this.cell) + 1
    this.height = Math.ceil((area.bottom - area.top) / this.cell) + 1
    this.far = size * FAR
    this.fields = Array.from({ length: DIRECTIONS }, () => new Float32Array(this.width * this.height).fill(this.far))
    this.drawRoads(roads, size)
    this.fields.forEach(field => this.spread(field))
  }

  private drawRoads(roads: Iterable<number[]>, size: number) {
    const { cell, left, top, width, height, fields } = this
    const penalties = WRONG_WAY.map(share => share * size)
    for (const road of roads) {
      for (let i = 2; i < road.length; i += 2) {
        const [fromX, fromY] = [(road[i - 2]! - left) / cell, (road[i - 1]! - top) / cell]
        const [dx, dy] = [(road[i]! - left) / cell - fromX, (road[i + 1]! - top) / cell - fromY]
        const direction = directionOf(dx, dy)
        const steps = Math.max(1, Math.round(Math.hypot(dx, dy)))
        for (let step = 0; step <= steps; step++) {
          const column = Math.round(fromX + dx * step / steps)
          const row = Math.round(fromY + dy * step / steps)
          if (column < 0 || row < 0 || column >= width || row >= height) continue
          const at = row * width + column
          for (let turn = 0; turn < DIRECTIONS; turn++) {
            const apart = Math.abs(turn - direction)
            const penalty = penalties[Math.min(apart, DIRECTIONS - apart)]!
            const field = fields[turn]!
            if (penalty < field[at]!) field[at] = penalty
          }
        }
      }
    }
  }

  /** Menyebarkan jarak dari jalan ke sel-sel di sekitarnya, dua kali sapuan. */
  private spread(field: Float32Array) {
    const { width, height, cell } = this
    const diagonal = cell * Math.SQRT2
    for (let row = 0; row < height; row++) {
      for (let column = 0; column < width; column++) {
        const at = row * width + column
        let near = field[at]!
        if (column > 0) near = Math.min(near, field[at - 1]! + cell)
        if (row > 0) {
          near = Math.min(near, field[at - width]! + cell)
          if (column > 0) near = Math.min(near, field[at - width - 1]! + diagonal)
          if (column < width - 1) near = Math.min(near, field[at - width + 1]! + diagonal)
        }
        field[at] = near
      }
    }
    for (let row = height - 1; row >= 0; row--) {
      for (let column = width - 1; column >= 0; column--) {
        const at = row * width + column
        let near = field[at]!
        if (column < width - 1) near = Math.min(near, field[at + 1]! + cell)
        if (row < height - 1) {
          near = Math.min(near, field[at + width]! + cell)
          if (column < width - 1) near = Math.min(near, field[at + width + 1]! + diagonal)
          if (column > 0) near = Math.min(near, field[at + width - 1]! + diagonal)
        }
        field[at] = near
      }
    }
  }

  /** Posisi-posisi yang paling menjanjikan, dari yang terbaik. Yang terlalu berdekatan hanya diambil satu. */
  best({ strokes }: Pick<Drawing, 'strokes'>, reach: number, count: number, scales = SCALES): Option[] {
    const { cell } = this
    const { pivot, size } = measure(strokes)
    const step = Math.max(1, Math.round(size / 45 / cell))
    const steps = Math.floor(reach / cell / step)
    const found: Option[] = []
    for (const { angle, scale, points } of this.turned(strokes, pivot, scales)) {
      for (let down = -steps; down <= steps; down++) {
        for (let across = -steps; across <= steps; across++) {
          const [dx, dy] = [across * step * cell, down * step * cell]
          found.push({ move: { pivot, dx, dy, angle, scale }, gap: this.gapAt(points, dx, dy) / scale })
        }
      }
    }
    return pickApart(found, size, count)
  }

  /**
   * Seperti `best`, tapi hanya posisi yang berangkat dari salah satu titik ini. Garis tertutup bisa
   * berangkat dari bagian mana pun, garis terbuka selalu dari titik pertamanya.
   */
  through({ strokes, isLoop }: Pick<Drawing, 'strokes' | 'isLoop'>, starts: Point[], count: number, scales = SCALES): Option[] {
    const { pivot, size } = measure(strokes)
    const found: Option[] = []
    for (const { angle, scale, points } of this.turned(strokes, pivot, scales)) {
      const first = transformPoint(strokes[0]![0]!, { ...NO_MOVE, pivot, angle, scale })
      for (const from of isLoop ? points : [first]) {
        for (const start of starts) {
          const [dx, dy] = [start.x - from.x, start.y - from.y]
          found.push({ move: { pivot, dx, dy, angle, scale }, gap: this.gapAt(points, dx, dy) / scale, start })
        }
      }
    }
    return pickApart(found, size, count)
  }

  /** Jarak rata-rata dari gambarnya ke jalan di posisi yang sekarang. */
  gapOf({ strokes }: Pick<Drawing, 'strokes'>): number {
    const [here] = this.turned(strokes, measure(strokes).pivot, [1], [0])
    return this.gapAt(here!.points, 0, 0)
  }

  /** Titik-titik di sepanjang gambarnya untuk tiap arah dan ukuran, beserta peta jarak yang searah. */
  private* turned(strokes: Point[][], pivot: Point, scales: number[], angles = ANGLES) {
    const samples = sample(strokes)
    for (const angle of angles) {
      for (const scale of scales) {
        const move = { ...NO_MOVE, pivot, angle, scale }
        const points = samples.map(({ x, y, dx, dy }) => ({
          ...transformPoint({ x, y }, move),
          field: this.fields[directionOf(dx * Math.cos(angle) - dy * Math.sin(angle), dx * Math.sin(angle) + dy * Math.cos(angle))]!,
        }))
        yield { angle, scale, points }
      }
    }
  }

  /** Jarak rata-rata dari gambar yang digeser sejauh ini ke jalan. */
  private gapAt(points: { x: number, y: number, field: Float32Array }[], dx: number, dy: number) {
    const { cell, left, top, width, height, far } = this
    let sum = 0
    for (const point of points) {
      const x = Math.round((point.x + dx - left) / cell)
      const y = Math.round((point.y + dy - top) / cell)
      sum += x < 0 || y < 0 || x >= width || y >= height ? far : point.field[y * width + x]!
    }
    return sum / points.length
  }
}

/** Satu posisi, beserta jaraknya ke jalan dibanding ukurannya sendiri supaya gambar kecil tidak selalu menang. */
interface Option extends Placement {
  gap: number
}

function measure(strokes: Point[][]) {
  const box = boxOf(strokes)
  return { pivot: centerOf(box), size: Math.max(box.right - box.left, box.bottom - box.top) }
}

function pickApart(found: Option[], size: number, count: number) {
  const picked: Option[] = []
  for (const option of found.sort((a, b) => a.gap - b.gap)) {
    if (picked.length === count) break
    if (picked.every(({ move }) => Math.hypot(move.dx - option.move.dx, move.dy - option.move.dy) > size * 0.1)) picked.push(option)
  }
  return picked
}

/** Arah garis tanpa membedakan maju dan mundur. */
function directionOf(dx: number, dy: number) {
  return (Math.round(Math.atan2(dy, dx) / Math.PI * DIRECTIONS) + DIRECTIONS * 2) % DIRECTIONS
}

function sample(strokes: Drawing['strokes']) {
  const pieces = strokes.flatMap(stroke => stroke.slice(1).map((to, i) => ({ from: stroke[i]!, to, length: Math.hypot(to.x - stroke[i]!.x, to.y - stroke[i]!.y) })))
  const step = pieces.reduce((sum, { length }) => sum + length, 0) / SAMPLES
  const samples: { x: number, y: number, dx: number, dy: number }[] = []
  let left = step / 2
  for (const { from, to, length } of pieces) {
    if (length === 0) continue
    const dx = (to.x - from.x) / length
    const dy = (to.y - from.y) / length
    for (; left < length; left += step) samples.push({ x: from.x + dx * left, y: from.y + dy * left, dx, dy })
    left -= length
  }
  return samples
}
