import type { Box, Drawing } from './drawing'
import type { Point } from './plane'
import { LETTER_GAP, LETTERS, LINE_HEIGHT } from './letters'
import { metersPerUnit } from './plane'

export interface Shape {
  name: string
  /** Satu garis tertutup di kotak 100 x 100. Dipakai untuk ikon dan untuk rutenya, jadi hanya berisi M, L, C, dan Z. */
  path: string
}

/** Garisnya sengaja sederhana dan lebar. Lekuk kecil hilang begitu mengikuti jalan. */
export const SHAPES: Shape[] = [
  { name: 'Hati', path: 'M50 28 C46 8 18 2 8 24 C-2 50 24 70 50 94 C76 70 102 50 92 24 C82 2 54 8 50 28 Z' },
  { name: 'Bintang', path: 'M50 4 L63 36 L98 38 L71 60 L80 94 L50 75 L20 94 L29 60 L2 38 L37 36 Z' },
  { name: 'Kucing', path: 'M12 6 L36 26 L64 26 L88 6 L90 54 C90 82 70 95 50 95 C30 95 10 82 10 54 Z' },
  { name: 'Dino', path: 'M3 58 C18 58 26 42 44 42 C60 42 64 34 64 18 C64 4 96 4 96 18 C96 28 84 28 80 28 C80 48 80 58 74 66 L74 94 L60 94 L60 76 L42 76 L42 94 L28 94 L28 72 C20 70 10 66 3 58 Z' },
  { name: 'Ikan', path: 'M4 50 C20 18 56 18 74 44 L96 20 L96 80 L74 56 C56 82 20 82 4 50 Z' },
  { name: 'Bebek', path: 'M4 34 L22 28 C22 4 54 4 54 28 C54 40 48 44 50 52 C66 54 80 48 97 34 C99 70 80 92 52 92 C24 92 14 70 26 50 C30 42 26 38 22 36 Z' },
  { name: 'Rumah', path: 'M4 48 L50 6 L96 48 L80 48 L80 94 L20 94 L20 48 Z' },
  { name: 'Monas', path: 'M8 95 L8 82 L38 82 L38 68 L26 56 L44 56 L44 22 L50 4 L56 22 L56 56 L74 56 L62 68 L62 82 L92 82 L92 95 Z' },
  { name: 'Petir', path: 'M56 4 L16 56 L46 56 L34 96 L84 38 L54 38 L76 4 Z' },
  { name: 'Bulan', path: 'M66 6 C30 2 8 26 8 52 C8 80 34 98 66 93 C46 82 36 68 36 50 C36 32 46 16 66 6 Z' },
  { name: 'Bunga', path: 'M64 31 C97 3 115 60 73 57 C109 80 61 115 50 74 C39 115 -9 80 27 57 C-15 60 3 3 36 31 C20 -9 80 -9 64 31 Z' },
  { name: 'Lingkaran', path: 'M50 4 C76 4 96 24 96 50 C96 76 76 96 50 96 C24 96 4 76 4 50 C4 24 24 4 50 4 Z' },
]

const CURVE_STEPS = 10

/** Bentuk jadi deretan titik. Lengkungnya dipecah jadi garis pendek. */
export function pointsOf(path: string): Point[] {
  const points: Point[] = []
  for (const [, command, text] of path.matchAll(/([MLCZ])([^MLCZ]*)/g)) {
    const numbers = text!.trim().split(/\s+/).filter(Boolean).map(Number)
    if (command === 'Z') {
      points.push(points[0]!)
      continue
    }
    const pairs = Array.from({ length: numbers.length / 2 }, (_, i) => ({ x: numbers[i * 2]!, y: numbers[i * 2 + 1]! }))
    if (command !== 'C') {
      points.push(...pairs)
      continue
    }
    const [b, c, d] = pairs as [Point, Point, Point]
    const a = points.at(-1)!
    for (let i = 1; i <= CURVE_STEPS; i++) {
      const t = i / CURVE_STEPS
      const u = 1 - t
      const mix = (axis: 'x' | 'y') => u ** 3 * a[axis] + 3 * u * u * t * b[axis] + 3 * u * t * t * c[axis] + t ** 3 * d[axis]
      points.push({ x: mix('x'), y: mix('y') })
    }
  }
  return points
}

export function drawShape(shape: Shape, view: Box): Drawing {
  return { strokes: fitInto([pointsOf(shape.path)], view, 0.92, 0.92), isLoop: true, name: shape.name }
}

/** Hanya huruf yang bisa digambar. Yang lain dibuang, dan huruf kecil jadi huruf besar. */
export const writable = (text: string) => [...text.toUpperCase()].filter(letter => letter === ' ' || letter in LETTERS).join('')

/** Tiap huruf satu goresan dari kiri bawah ke kanan bawah, jadi sambungannya pendek dan ada di bawah tulisan. */
export function layText(text: string): Point[][] {
  const strokes: Point[][] = []
  let left = 0
  for (const letter of writable(text).trim()) {
    const line = LETTERS[letter]
    if (!line) {
      left += LETTER_GAP * 1.6
      continue
    }
    strokes.push(line.map(([x, y]) => ({ x: left + x, y })))
    left += Math.max(...line.map(([x]) => x)) + LETTER_GAP
  }
  return strokes
}

/** Huruf yang lebih pendek dari ini tidak terbaca, karena satu blok jalan saja sudah sekitar 80 meter. */
const MIN_LETTER_M = 700

export function drawText(text: string, view: Box): Drawing {
  const smallest = MIN_LETTER_M / metersPerUnit(view.top) / LINE_HEIGHT
  return { strokes: fitInto(layText(text), view, 0.96, 0.6, smallest), isLoop: false, name: writable(text).trim().replace(/\s+/g, ' ') }
}

/** Menaruh gambarnya di tengah layar, sebesar mungkin sampai bagian layar yang ditentukan. */
function fitInto(strokes: Point[][], view: Box, widthShare: number, heightShare: number, smallest = 0): Point[][] {
  const xs = strokes.flat().map(point => point.x)
  const ys = strokes.flat().map(point => point.y)
  const [left, right] = [Math.min(...xs), Math.max(...xs)]
  const [top, bottom] = [Math.min(...ys), Math.max(...ys)]
  const scale = Math.max(smallest, Math.min(
    (view.right - view.left) * widthShare / Math.max(right - left, 1),
    (view.bottom - view.top) * heightShare / (bottom - top),
  ))
  const middle = { x: (view.left + view.right) / 2, y: (view.top + view.bottom) / 2 }
  return strokes.map(stroke => stroke.map(({ x, y }) => ({
    x: middle.x + (x - (left + right) / 2) * scale,
    y: middle.y + (y - (top + bottom) / 2) * scale,
  })))
}
