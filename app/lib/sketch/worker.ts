import type { Mode } from '../types'
import type { Ask, SnapAnswer, SnapAsk, SpotsAnswer, SpotsAsk } from './client'
import { boxOf, centerOf, NO_MOVE, pin, transform } from './drawing'
import { metersPerUnit, toPlane } from './plane'
import { Snapper } from './snap'
import { fitMoves, RoadField, searchArea } from './spots'
import { createTileStore, tilesAround } from './tiles'

// Pencocokan gambar berjalan di sini supaya tarikan jari di halaman tetap mulus.

/** Jalan di luar gambar yang masih mungkin dilewati rutenya. */
const MARGIN_M = 400
/** Lebih dari ini terlalu berat untuk HP. */
const MAX_TILES = 90
/** Posisi yang dicocokkan sungguhan. */
const TRIES = 14

const roadsIn = createTileStore()
const snappers = new Map<Mode, Snapper>()
/** Pencarian posisi berhenti begitu ada pesan yang lebih baru. */
let latest = 0

/** Pencocok untuk mode ini, setelah semua petaknya terisi. null kalau ada petak yang gagal diunduh. */
async function prepare(mode: Mode, tiles: [number, number][]) {
  let snapper = snappers.get(mode)
  if (!snapper) snappers.set(mode, snapper = new Snapper(mode))
  const { graph } = snapper
  const missing = tiles.filter(([x, y]) => !graph.hasTile(x, y))
  const loaded = await Promise.allSettled(missing.map(([x, y]) => roadsIn(x, y)))
  loaded.forEach((result, i) => {
    if (result.status === 'fulfilled') snapper.addTile(...missing[i]!, result.value)
  })
  return loaded.every(result => result.status === 'fulfilled') ? snapper : null
}

async function snap({ mode, drawing, isMoving, avoid = [] }: SnapAsk): Promise<SnapAnswer> {
  const start = drawing.strokes[0]?.[0]
  if (!start) return { ok: false, reason: 'no-roads' }
  const tiles = tilesAround(drawing.strokes, MARGIN_M / metersPerUnit(start.y))
  if (tiles.length > MAX_TILES) return { ok: false, reason: 'too-big' }
  const snapper = await prepare(mode, tiles)
  if (!snapper) return { ok: false, reason: 'offline' }
  if (avoid.length > 0) snapper.avoid(avoid)
  const result = snapper.snap(drawing, isMoving)
  return result ? { ok: true, ...result } : { ok: false, reason: 'no-roads' }
}

async function findSpots({ mode, drawing, reach }: SpotsAsk): Promise<SpotsAnswer> {
  const run = latest
  const box = boxOf(drawing.strokes)
  const search = searchArea(box, reach, MARGIN_M / metersPerUnit(box.top), MAX_TILES)
  if (!search) return { ok: false, reason: 'too-big' }
  const snapper = await prepare(mode, search.tiles)
  if (!snapper) return { ok: false, reason: 'offline' }
  const field = new RoadField(snapper.graph, search.area, search.size)
  const place = drawing.start
  const options = place
    ? field.through(drawing, snapper.startsNear(toPlane(place.pos)), search.reach, TRIES)
    : field.best(drawing, search.reach, TRIES)
  // Posisi yang sekarang ikut dinilai, supaya tidak diganti dengan yang lebih buruk.
  const here = { move: { ...NO_MOVE, pivot: centerOf(box) } }
  const spots = await fitMoves([here, ...options], ({ move, start }) => {
    const moved = transform(drawing, move)
    return snapper.snap(place && start ? pin(moved, place, Infinity, start) : moved)
  }, () => run !== latest)
  if (!spots) return { ok: false, reason: 'replaced' }
  return spots.length > 0 ? { ok: true, spots } : { ok: false, reason: 'no-roads' }
}

self.onmessage = async ({ data }: MessageEvent<Ask & { id: number }>) => {
  latest++
  // Kalau ada galat yang tidak terduga, halamannya tetap dijawab supaya tidak menunggu selamanya.
  let answer: SnapAnswer | SpotsAnswer = { ok: false, reason: 'no-roads' }
  try {
    answer = data.type === 'snap' ? await snap(data.ask) : await findSpots(data.ask)
  }
  finally {
    self.postMessage({ id: data.id, answer })
  }
}
