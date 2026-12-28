import type { Point } from './plane'

const SAMPLES = 240
/** Jarak rata-rata, dibanding ukuran gambar, yang menurunkan kemiripan jadi sekitar sepertiga. */
const SPREAD = 0.12

/**
 * Kemiripan rute dengan gambarnya, 0 sampai 1. Dihitung dari jarak rata-rata keduanya dibanding ukuran
 * gambar, dua arah: rute yang keluar dari gambar dan bagian gambar yang tidak dilewati sama buruknya.
 */
export function similarity(line: Float64Array, strokes: Point[][]): number {
  const drawn = strokes.map(stroke => Float64Array.from(stroke.flatMap(({ x, y }) => [x, y])))
  const all = drawn.flatMap(stroke => [...stroke])
  const size = Math.max(spread(all, 0), spread(all, 1))
  if (size === 0) return 0
  const toDrawing = averageGap([line], drawn)
  const toRoute = averageGap(drawn, [line])
  return Math.exp(-(toDrawing + toRoute) / 2 / size / SPREAD)
}

function spread(values: number[], axis: 0 | 1) {
  let low = Infinity
  let high = -Infinity
  for (let i = axis; i < values.length; i += 2) {
    low = Math.min(low, values[i]!)
    high = Math.max(high, values[i]!)
  }
  return high - low
}

/** Jarak rata-rata dari titik-titik di sepanjang `from` ke garis `to` yang terdekat. */
function averageGap(from: Float64Array[], to: Float64Array[]) {
  const total = from.reduce((sum, line) => sum + lengthOf(line), 0)
  const step = total / SAMPLES
  if (step === 0) return 0
  let sum = 0
  let count = 0
  for (const line of from) {
    let left = step / 2
    for (let i = 2; i < line.length; i += 2) {
      const dx = line[i]! - line[i - 2]!
      const dy = line[i + 1]! - line[i - 1]!
      const length = Math.hypot(dx, dy)
      for (; left < length; left += step) {
        sum += gapTo(to, line[i - 2]! + dx * left / length, line[i - 1]! + dy * left / length)
        count++
      }
      left -= length
    }
  }
  return count === 0 ? 0 : sum / count
}

function gapTo(lines: Float64Array[], x: number, y: number) {
  let nearest = Infinity
  for (const line of lines) {
    for (let i = 2; i < line.length; i += 2) {
      const ax = line[i - 2]!
      const ay = line[i - 1]!
      const dx = line[i]! - ax
      const dy = line[i + 1]! - ay
      const squared = dx * dx + dy * dy
      const share = squared === 0 ? 0 : Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / squared))
      const gap = (ax + dx * share - x) ** 2 + (ay + dy * share - y) ** 2
      if (gap < nearest) nearest = gap
    }
  }
  return Math.sqrt(nearest)
}

function lengthOf(line: Float64Array) {
  let length = 0
  for (let i = 2; i < line.length; i += 2) length += Math.hypot(line[i]! - line[i - 2]!, line[i + 1]! - line[i - 1]!)
  return length
}
