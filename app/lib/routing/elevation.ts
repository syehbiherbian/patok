import type { LatLon } from '../types'
import { distanceMeters } from '../geo'

type Elevation = number | null

// Data ketinggian punya derau beberapa meter. Naik turun yang lebih kecil dari ini tidak dihitung
// sebagai tanjakan, supaya jalan datar tidak tampak berbukit.
const NOISE_M = 10

/**
 * Elevasi untuk tiap titik garis, dihitung dari sampel Valhalla. Sampel ke-i berada di
 * `i * interval` meter dari awal ruas, kecuali sampel terakhir yang berada tepat di ujung ruas.
 */
export function elevationAlong(line: LatLon[], samples: Elevation[] | undefined, interval: number): Elevation[] {
  if (!samples?.length) return line.map(() => null)

  let travelled = 0
  const meters = line.map((point, i) => (i === 0 ? 0 : (travelled += distanceMeters(line[i - 1]!, point))))
  const last = samples.length - 1

  return meters.map((here) => {
    const i = Math.min(Math.floor(here / interval), Math.max(last - 1, 0))
    const from = i * interval
    const to = i + 1 >= last ? travelled : from + interval
    const share = to > from ? Math.min((here - from) / (to - from), 1) : 1
    return mix(real(samples[i]), real(samples[Math.min(i + 1, last)]), share)
  })
}

/** Total tanjakan dalam meter, dari tiap lembah ke puncak berikutnya. */
export function climbMeters(samples: Elevation[]): number | null {
  const known = samples.map(real).filter(e => e !== null)
  if (known.length === 0) return null

  let climbed = 0
  let valley = known[0]!
  let peak = valley
  let climbing = false
  for (const e of known) {
    if (climbing) {
      if (e > peak) {
        peak = e
      }
      else if (peak - e >= NOISE_M) {
        climbed += peak - valley
        climbing = false
        valley = e
      }
    }
    else if (e < valley) {
      valley = e
    }
    else if (e - valley >= NOISE_M) {
      climbing = true
      peak = e
    }
  }
  return climbing ? climbed + peak - valley : climbed
}

/** Valhalla menandai "tidak ada data" dengan 32768, bukan dengan null. */
function real(sample: Elevation | undefined): Elevation {
  return sample != null && Math.abs(sample) < 10_000 ? sample : null
}

function mix(a: Elevation, b: Elevation, share: number): Elevation {
  if (a === null || b === null) return a ?? b
  return a * (1 - share) + b * share
}
