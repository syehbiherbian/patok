import type { Spot } from './client'
import type { Box, Drawing, Move } from './drawing'
import type { RoadGraph } from './road-graph'
import type { Snap } from './snap'
import { boxOf, centerOf } from './drawing'
import { tilesIn } from './tiles'

/** Lebih sempit dari ini, dibanding ukuran gambar, posisinya nyaris sama dengan yang sekarang. */
const SMALLEST_REACH = 0.1

/**
 * Daerah yang diperiksa untuk mencari posisi, beserta petaknya. Makin besar gambarnya, makin sempit
 * jangkauannya, supaya petaknya tidak lebih dari `maxTiles`. null kalau tetap terlalu banyak.
 */
export function searchArea(box: Box, wantedReach: number, margin: number, maxTiles: number) {
  const size = Math.max(box.right - box.left, box.bottom - box.top)
  for (let share = wantedReach; share >= SMALLEST_REACH; share *= 0.8) {
    const by = size * (share + 0.1) + margin
    const area = { left: box.left - by, top: box.top - by, right: box.right + by, bottom: box.bottom + by }
    const tiles = tilesIn(area)
    if (tiles.length <= maxTiles) return { area, tiles, size, reach: size * share }
  }
  return null
}

/** Posisi yang akhirnya ditawarkan. */
const OFFERS = 5
/** Di HP yang lambat, pencariannya berhenti setelah ini dengan posisi yang sudah didapat. */
const ENOUGH_MS = 6000

/**
 * Mencocokkan posisi-posisi ini dengan jalan satu per satu, lalu mengurutkannya dari yang paling mirip.
 * null kalau dihentikan di tengah jalan.
 */
export async function fitMoves(moves: Move[], fit: (move: Move) => Snap | null, isStopped: () => boolean, now = () => performance.now()): Promise<Spot[] | null> {
  const end = now() + ENOUGH_MS
  const spots: Spot[] = []
  for (const move of moves) {
    // Memberi giliran ke pesan yang mungkin baru datang.
    await new Promise(resolve => setTimeout(resolve))
    if (isStopped()) return null
    if (spots.length > 0 && now() > end) break
    const snap = fit(move)
    if (snap) spots.push({ move, snap })
  }
  return spots.sort((a, b) => b.snap.similarity - a.snap.similarity).slice(0, OFFERS)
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

  constructor(graph: RoadGraph, area: Box, size: number) {
    this.cell = size / 250
    this.left = area.left
    this.top = area.top
    this.width = Math.ceil((area.right - area.left) / this.cell) + 1
    this.height = Math.ceil((area.bottom - area.top) / this.cell) + 1
    this.far = size * FAR
    this.fields = Array.from({ length: DIRECTIONS }, () => new Float32Array(this.width * this.height).fill(this.far))
    this.drawRoads(graph, size)
    this.fields.forEach(field => this.spread(field))
  }

  private drawRoads({ arcCount, twin, headX, headY, inX, inY, length }: RoadGraph, size: number) {
    const { cell, left, top, width, height, fields } = this
    const penalties = WRONG_WAY.map(share => share * size)
    for (let arc = 0; arc < arcCount; arc++) {
      // Jalan dua arah tersimpan dua kali.
      if (twin[arc]! > arc) continue
      const x = (headX[arc]! - left) / cell
      const y = (headY[arc]! - top) / cell
      if (x < 0 || y < 0 || x >= width || y >= height) continue
      const direction = directionOf(inX[arc]!, inY[arc]!)
      const steps = Math.max(1, Math.round(length[arc]! / cell))
      for (let i = 0; i < steps; i++) {
        const column = Math.round(x - inX[arc]! * i)
        const row = Math.round(y - inY[arc]! * i)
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
  best({ strokes }: Pick<Drawing, 'strokes'>, reach: number, count: number): { move: Move, gap: number }[] {
    const { cell, left, top, width, height, far, fields } = this
    const box = boxOf(strokes)
    const pivot = centerOf(box)
    const size = Math.max(box.right - box.left, box.bottom - box.top)
    const samples = sample(strokes)
    const step = Math.max(1, Math.round(size / 45 / cell))
    const steps = Math.floor(reach / cell / step)
    const found: { move: Move, gap: number }[] = []
    for (const angle of ANGLES) {
      for (const scale of SCALES) {
        const cos = Math.cos(angle)
        const sin = Math.sin(angle)
        const points = samples.map(({ x, y, dx, dy }) => ({
          column: (pivot.x + ((x - pivot.x) * cos - (y - pivot.y) * sin) * scale - left) / cell,
          row: (pivot.y + ((x - pivot.x) * sin + (y - pivot.y) * cos) * scale - top) / cell,
          field: fields[directionOf(dx * cos - dy * sin, dx * sin + dy * cos)]!,
        }))
        for (let down = -steps; down <= steps; down++) {
          for (let across = -steps; across <= steps; across++) {
            let sum = 0
            for (const { column, row, field } of points) {
              const x = Math.round(column + across * step)
              const y = Math.round(row + down * step)
              sum += x < 0 || y < 0 || x >= width || y >= height ? far : field[y * width + x]!
            }
            // Dibanding ukurannya sendiri, supaya gambar kecil tidak selalu menang.
            found.push({ move: { pivot, dx: across * step * cell, dy: down * step * cell, angle, scale }, gap: sum / points.length / scale })
          }
        }
      }
    }
    found.sort((a, b) => a.gap - b.gap)
    const picked: typeof found = []
    for (const option of found) {
      if (picked.length === count) break
      if (picked.every(({ move }) => Math.hypot(move.dx - option.move.dx, move.dy - option.move.dy) > size * 0.1)) picked.push(option)
    }
    return picked
  }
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
