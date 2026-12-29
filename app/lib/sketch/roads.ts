import type { Mode } from '../types'
import { VectorTile } from '@mapbox/vector-tile'
import { PbfReader } from 'pbf'
import { TILE_UNITS, tileScale } from './plane'

/** Satu ruas jalan dari petak peta. Koordinatnya berpasangan x, y, dihitung dari sudut petaknya. */
export interface Road {
  tags: Record<string, string | number | boolean>
  points: number[]
}

const LINE = 2

/** Semua ruas jalan di satu petak OpenFreeMap (skema OpenMapTiles), dipotong tepat di tepi petaknya. */
export function readRoads(tile: ArrayBuffer | Uint8Array): Road[] {
  const layer = new VectorTile(new PbfReader(tile)).layers.transportation
  const roads: Road[] = []
  if (!layer) return roads
  for (let i = 0; i < layer.length; i++) {
    const feature = layer.feature(i)
    if (feature.type !== LINE) continue
    for (const line of feature.loadGeometry()) {
      for (const points of clipToTile(line)) roads.push({ tags: feature.properties, points })
    }
  }
  return roads
}

/** Petak yang bersebelahan sama-sama memuat jalan di perbatasannya. Tanpa dipotong, jalannya jadi ganda. */
function clipToTile(line: { x: number, y: number }[]): number[][] {
  const pieces: number[][] = []
  let piece: number[] = []
  const finish = () => {
    if (piece.length > 2) pieces.push(piece)
    piece = []
  }
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!
    const b = line[i]!
    const dx = b.x - a.x
    const dy = b.y - a.y
    // Liang-Barsky: bagian ruas dari `enter` sampai `leave` berada di dalam petak.
    let enter = 0
    let leave = 1
    let isOutside = false
    for (const [slope, room] of [[-dx, a.x], [dx, TILE_UNITS - a.x], [-dy, a.y], [dy, TILE_UNITS - a.y]] as const) {
      if (slope === 0) isOutside ||= room < 0
      else if (slope < 0) enter = Math.max(enter, room / slope)
      else leave = Math.min(leave, room / slope)
    }
    if (isOutside || enter >= leave) {
      finish()
      continue
    }
    if (piece.length === 0) piece.push(a.x + dx * enter, a.y + dy * enter)
    piece.push(a.x + dx * leave, a.y + dy * leave)
    if (leave < 1) finish()
  }
  finish()
  return pieces
}

/** Garis jalan yang boleh dilewati mode ini, dipindah dari petaknya ke bidang peta. */
export function* linesOnPlane(mode: Mode, roads: Road[], column: number, row: number, zoom: number): Generator<number[]> {
  const scale = tileScale(zoom)
  for (const road of roads) {
    if (reluctance(road, mode) > 0) yield road.points.map((value, i) => ((i % 2 === 0 ? column : row) * TILE_UNITS + value) * scale)
  }
}

const DRIVEWAYS = new Set(['parking_aisle', 'driveway', 'drive-through'])
const OPEN = new Set<unknown>(['yes', 'designated', 'permissive', 'destination'])
const CLOSED = new Set<unknown>(['no', 'private'])

/**
 * Seberapa enggan sebuah mode lewat jalan ini. 1 berarti biasa saja, di atasnya dihindari kalau ada
 * pilihan lain yang sama miripnya, dan 0 berarti tidak boleh. Yang akhirnya memutuskan tetap server
 * rute, karena petak peta tidak memuat larangan belok dan jam buka jalan.
 */
export function reluctance({ tags }: Road, mode: Mode): number {
  const kind = tags.class
  if (tags.indoor === 1 || typeof kind !== 'string') return 0

  if (mode === 'jalan') {
    if (CLOSED.has(tags.foot) || (tags.access === 'no' && !OPEN.has(tags.foot))) return 0
    if (kind === 'path') return tags.subclass === 'corridor' || tags.subclass === 'platform' ? 0 : tags.subclass === 'steps' ? 1.3 : 1
    return DRIVEWAYS.has(String(tags.service)) ? 1.4 : BY_FOOT[kind] ?? 0
  }

  if (mode === 'sepeda') {
    if (CLOSED.has(tags.bicycle) || tags.bicycle === 'use_sidepath') return 0
    if (tags.access === 'no' && !OPEN.has(tags.bicycle)) return 0
    if (kind === 'path') return tags.subclass === 'cycleway' || tags.subclass === 'path' || OPEN.has(tags.bicycle) ? 1 : 0
    return DRIVEWAYS.has(String(tags.service)) ? 1.5 : BY_BIKE[kind] ?? 0
  }

  // Motor dilarang masuk tol di Indonesia.
  if (tags.access === 'no' || (mode === 'motor' && tags.toll === 1)) return 0
  return DRIVEWAYS.has(String(tags.service)) ? 1.8 : BY_ENGINE[kind] ?? 0
}

const BY_FOOT: Record<string, number> = { trunk: 1.3, primary: 1.1, secondary: 1, tertiary: 1, minor: 1, service: 1.1, track: 1.1 }
const BY_BIKE: Record<string, number> = { trunk: 1.5, primary: 1.2, secondary: 1.05, tertiary: 1, minor: 1, service: 1.15, track: 1.3 }
export const MOTORWAY_RELUCTANCE = 1.2
const BY_ENGINE: Record<string, number> = { motorway: MOTORWAY_RELUCTANCE, trunk: 1, primary: 1, secondary: 1, tertiary: 1, minor: 1.05, service: 1.3, track: 1.8 }

/** 1 kalau hanya boleh searah garisnya, -1 kalau sebaliknya, 0 kalau dua arah. Pejalan kaki bebas. */
export function oneWay({ tags }: Road, mode: Mode): -1 | 0 | 1 {
  if (mode === 'jalan') return 0
  return tags.oneway === 1 ? 1 : tags.oneway === -1 ? -1 : 0
}

/** Jalan layang dan terowongan tidak bersimpangan dengan jalan di bawah atau di atasnya. */
export const levelOf = ({ tags }: Road) => `${tags.layer ?? 0}${tags.brunnel === 'bridge' ? 'b' : tags.brunnel === 'tunnel' ? 't' : ''}`
