import type { LatLon } from '../types'

// Paruh pertama ID fitur Google (`0x...:0x...`) adalah sel S2: posisi di kurva Hilbert
// pada salah satu dari enam sisi kubus yang membungkus bumi.
// Rujukan: https://s2geometry.io/devguide/s2cell_hierarchy
const LEVELS = 30
const POSITION_TO_IJ = [[0, 1, 3, 2], [0, 2, 3, 1], [3, 2, 0, 1], [3, 1, 0, 2]] as const
const ORIENTATION_CHANGE = [1, 0, 0, 3] as const

/**
 * Lokasi perkiraan dari ID fitur. Di titik yang diuji selisihnya biasanya di bawah 500 m, tapi bisa
 * beberapa kilometer. Pakai hanya untuk menaruh pin yang masih harus dikonfirmasi user.
 */
export function guessFromFeatureId(id: string): LatLon | null {
  const cell = /^(0x[0-9a-f]{1,16}):0x[0-9a-f]+$/i.exec(id)?.[1]
  if (!cell) return null
  const bits = BigInt(cell)
  const face = Number(bits >> 61n)
  if (bits === 0n || face > 5) return null

  let orientation = face & 1
  let i = 0
  let j = 0
  for (let level = 0; level < LEVELS; level++) {
    const position = Number((bits >> BigInt(59 - 2 * level)) & 3n)
    const ij = POSITION_TO_IJ[orientation]![position]!
    i = i * 2 + (ij >> 1)
    j = j * 2 + (ij & 1)
    orientation ^= ORIENTATION_CHANGE[position]!
  }

  const [x, y, z] = faceToXyz(face, cellToCube(i), cellToCube(j))
  return {
    lat: toDegrees(Math.atan2(z, Math.hypot(x, y))),
    lon: toDegrees(Math.atan2(y, x)),
  }
}

function cellToCube(index: number): number {
  const s = (index + 0.5) / 2 ** LEVELS
  return s >= 0.5 ? (4 * s * s - 1) / 3 : (1 - 4 * (1 - s) ** 2) / 3
}

function faceToXyz(face: number, u: number, v: number): [number, number, number] {
  switch (face) {
    case 0: return [1, u, v]
    case 1: return [-u, 1, v]
    case 2: return [-u, -v, 1]
    case 3: return [-1, -v, -u]
    case 4: return [v, -1, -u]
    default: return [v, u, -1]
  }
}

function toDegrees(radians: number): number {
  return radians * 180 / Math.PI
}
