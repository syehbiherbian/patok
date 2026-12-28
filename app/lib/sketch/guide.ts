import type { Point } from './plane'

/** Garis yang harus diikuti rute, sudah dibagi jadi titik-titik berjarak sama. */
export interface Guide {
  /** Pasangan x, y di bidang peta. */
  points: Float64Array
  /** Seberapa penting mengikuti tiap titik. 1 untuk goresan, kecil untuk sambungan antar goresan. */
  weights: Float32Array
}

/** Sambungan antar goresan boleh menyimpang jauh, asal rutenya pendek. */
const CONNECTOR_WEIGHT = 0.12

/** Goresan-goresan jadi satu garis berurutan dengan jarak titik `spacing`. */
export function makeGuide(strokes: Point[][], spacing: number): Guide {
  const points: number[] = []
  const weights: number[] = []
  let left = 0
  const walk = (from: Point, to: Point, weight: number) => {
    const length = Math.hypot(to.x - from.x, to.y - from.y)
    let at = left
    for (; at < length; at += spacing) {
      const share = at / length
      points.push(from.x + (to.x - from.x) * share, from.y + (to.y - from.y) * share)
      weights.push(weight)
    }
    left = at - length
  }
  let previous: Point | undefined
  for (const stroke of strokes) {
    stroke.forEach((point, i) => {
      if (previous) walk(previous, point, i === 0 ? CONNECTOR_WEIGHT : 1)
      previous = point
    })
  }
  if (previous) {
    points.push(previous.x, previous.y)
    weights.push(1)
  }
  return { points: Float64Array.from(points), weights: Float32Array.from(weights) }
}

/** Garis tertutup yang sama, tapi mulai dan berakhir di titik ke-`start`. */
export function turnGuide({ points, weights }: Guide, start: number): Guide {
  const count = weights.length
  const turned = { points: new Float64Array(points.length), weights: new Float32Array(count) }
  for (let i = 0; i < count; i++) {
    // Titik terakhir sama dengan titik pertama, jadi salah satunya dilewati.
    const from = start + i < count ? start + i : start + i - count + 1
    turned.points[i * 2] = points[from * 2]!
    turned.points[i * 2 + 1] = points[from * 2 + 1]!
    turned.weights[i] = weights[from]!
  }
  return turned
}
