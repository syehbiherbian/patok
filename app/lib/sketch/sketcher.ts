import type { Mode } from '../types'
import type { OnBetter, SnapAnswer, SnapAsk, Spot, SpotsAnswer, SpotsAsk } from './client'
import type { Box, Drawing, Placement } from './drawing'
import type { Snap } from './snap'
import type { Tile, TileStore } from './tiles'
import { fitLength, isNear, scoreOf, zoomFor } from './distance'
import { boxOf, place, placementOf } from './drawing'
import { TILE_ZOOM, toPlane } from './plane'
import { linesOnPlane } from './roads'
import { marginOf, RECOGNIZABLE, Snapper } from './snap'
import { fitMoves, RoadField } from './spots'
import { tilesAround, tilesIn } from './tiles'

/** Petak paling banyak untuk satu gambar, dan untuk satu pencarian posisi. Lebih dari ini terlalu berat untuk HP. */
const MAX_TILES = 90
/** Kalau jaringannya akan memuat lebih dari ini, jalan di tempat-tempat sebelumnya dilepas dulu. */
const KEPT_TILES = 150

// Mencari posisi.
/** Posisi yang dicocokkan sungguhan. */
const TRIES = 14
/** Kalau ukuran yang pas berbeda sebanyak ini, posisinya dicari lagi untuk ukuran itu. */
const OTHER_SIZE = 0.05
const ROUNDS = 3
/** Posisi sekarang yang jaraknya ke jalan sekian kali posisi terbaik, misalnya di laut, tidak perlu didahulukan. */
const HOPELESS = 1.5
/** Selisih yang lebih kecil dari ini tidak terlihat, jadi gambarnya tidak perlu pindah lagi. */
const CLEARLY_BETTER = 0.03
/** Di HP yang lambat, pencariannya berhenti setelah ini dengan posisi yang sudah didapat. */
const ENOUGH_MS = 6000
/** Gambar yang terpasang bisa berada di sisi mana pun dari tempat mulainya. Daerahnya sejauh ini, dibanding ukurannya. */
const AROUND_START = 1.25
/** Peta jaraknya cukup dari petak yang kasar, karena posisinya tetap dicocokkan sungguhan sesudahnya. */
const FIELD_ZOOM = 12
const FIELD_TILES = 64

/** Mesin yang menempelkan gambar ke jalan dan mencarikan posisinya. Petak jalannya diambil lewat `tileAt`. */
export function createSketcher(tileAt: TileStore) {
  /** Jaringan jalan yang terakhir dipakai. Cukup satu, karena mode dan kerincian lain jarang dipakai bergantian. */
  let latest: Snapper | null = null
  /** Rute terakhir. Pencarian posisi biasanya mulai dari gambar yang sama, jadi tidak perlu dihitung lagi. */
  let last: { key: string, snap: Snap | null } | null = null

  /** Pencocok yang sudah memuat semua petak ini. null kalau ada yang gagal diunduh. */
  async function prepare(mode: Mode, zoom: number, tiles: Tile[]): Promise<Snapper | null> {
    const isMissing = ({ graph }: Snapper) => ([x, y]: Tile) => !graph.hasTile(x, y)
    let snapper = latest
    if (snapper?.graph.mode !== mode || snapper.graph.zoom !== zoom || snapper.graph.tileCount + tiles.filter(isMissing(snapper)).length > KEPT_TILES) {
      snapper = latest = new Snapper(mode, zoom)
    }
    const missing = tiles.filter(isMissing(snapper))
    const loaded = await Promise.allSettled(missing.map(([x, y]) => tileAt(x, y, zoom)))
    loaded.forEach((result, i) => {
      // Selama diunduh, petaknya bisa sudah ditambahkan oleh permintaan lain.
      if (result.status === 'fulfilled' && isMissing(snapper)(missing[i]!)) snapper.addTile(...missing[i]!, result.value())
    })
    return loaded.every(result => result.status === 'fulfilled') ? snapper : null
  }

  async function snap({ mode, drawing, isMoving, avoid = [] }: SnapAsk): Promise<SnapAnswer> {
    const zoom = zoomFor(drawing)
    const tiles = tilesAlong(drawing, zoom)
    if (tiles.length > MAX_TILES) return { ok: false, reason: 'too-big' }
    const snapper = await prepare(mode, zoom, tiles)
    if (!snapper) return { ok: false, reason: 'offline' }
    if (avoid.length > 0) snapper.avoid(avoid)
    const result = snapper.snap(drawing, isMoving)
    last = isMoving ? null : { key: keyOf(mode, drawing), snap: result }
    return result ? { ok: true, ...result } : { ok: false, reason: 'no-roads' }
  }

  /**
   * Posisi di sekitar sini yang jalannya paling cocok dengan bentuknya. Posisi yang sekarang ikut dinilai,
   * supaya tidak diganti dengan yang lebih buruk. Kalau jaraknya diminta, ukurannya dipaskan di tiap posisi.
   * Itu bisa lama, jadi yang jaraknya sudah sesuai langsung dikabarkan lewat `onBetter`.
   */
  async function findSpots({ mode, drawing, reach }: SpotsAsk, isStopped: () => boolean, onBetter: OnBetter = () => {}): Promise<SpotsAnswer> {
    const { km, start: anchor } = drawing
    const zoom = zoomFor(drawing)
    const nearby = tilesAlong(drawing, zoom)
    if (nearby.length > MAX_TILES) return { ok: false, reason: 'too-big' }
    const box = boxOf(drawing.strokes)
    const size = Math.max(box.right - box.left, box.bottom - box.top)
    const area = anchor ? widen(boxOf([[drawing.strokes[0]![0]!]]), size * AROUND_START) : widen(box, size * (reach + 0.1))
    const isStaying = reach === 0
    const [snapper, roads] = await Promise.all([prepare(mode, zoom, nearby), isStaying ? [] : roadsIn(mode, area)])
    if (!snapper || !roads) return { ok: false, reason: 'offline' }

    const here = placementOf(drawing)
    const known = last?.key === keyOf(mode, drawing) ? last.snap : null

    /** Kemiripan terbaik sejauh ini di antara yang jaraknya sesuai, dan ukuran yang menghasilkannya. */
    let best = { similarity: 0, scale: 1 }
    /** Hasil sementara yang terakhir dikabarkan. */
    let offered: Spot | null = null
    const places = function* (): Generator<Placement> {
      if (isStaying) return yield here
      const field = new RoadField(roads, area, size)
      const starts = anchor ? snapper.startsNear(toPlane(anchor.pos)) : []
      const pick = (scales?: number[]) => anchor ? field.through(drawing, starts, TRIES, scales) : field.best(drawing, size * reach, TRIES, scales)
      const [promising] = pick([1])
      const isHopeless = !known && promising !== undefined && field.gapOf(drawing) > promising.gap * HOPELESS
      if (!isHopeless) yield here
      yield* km ? sized(pick) : pick()
      if (isHopeless) yield here
    }
    /** Ukuran yang pas baru ketahuan setelah ada posisi yang cocok, dan posisi yang cocok bergantung pada ukurannya. */
    const sized = function* (pick: (scales: number[]) => Placement[]): Generator<Placement> {
      const tried: Placement[] = []
      for (let round = 0; round < ROUNDS; round++) {
        const { scale } = best
        for (const option of pick([scale])) {
          if (tried.length === TRIES) return
          if (tried.some(({ move }) => Math.hypot(move.dx - option.move.dx, move.dy - option.move.dy) < size * 0.1)) continue
          tried.push(option)
          yield option
          if (Math.abs(best.scale / scale - 1) > OTHER_SIZE) break
        }
      }
    }

    const used = new Set<string>()
    const match = async (option: Placement) => {
      // Memberi giliran ke pesan yang mungkin baru datang.
      await new Promise(resolve => setTimeout(resolve))
      if (isStopped()) return null
      const placed = place(drawing, option)
      const tiles = tilesAlong(placed, zoom)
      const extra = tiles.map(String).filter(tile => !used.has(tile))
      if (used.size + extra.length > MAX_TILES) return null
      extra.forEach(tile => used.add(tile))
      const ready = await prepare(mode, zoom, tiles)
      return ready?.snap(placed) ?? null
    }
    const fit = async (option: Placement) => {
      const found = option === here ? known : null
      if (!km) {
        const snap = found ?? await match(option)
        return snap && { ...option, snap }
      }
      const spot = await fitLength(option, km, match, best.similarity, found)
      if (!spot || !isNear(spot.snap, km)) return spot
      const { similarity } = spot.snap
      if (similarity > best.similarity) best = { similarity, scale: spot.move.scale }
      const least = offered ? scoreOf(offered.snap, km) + CLEARLY_BETTER : RECOGNIZABLE
      if (!isStaying && scoreOf(spot.snap, km) >= least) {
        offered = spot
        onBetter(spot)
      }
      return spot
    }
    const spots = await fitMoves(places(), { fit, isStopped, km, enoughMs: ENOUGH_MS * (zoom < TILE_ZOOM ? 2 : 1) })
    if (!spots) return { ok: false, reason: 'replaced' }
    if (spots.length === 0) return { ok: false, reason: 'no-roads' }
    // Yang terakhir dikabarkan sudah terlihat di layar, dan selisihnya dengan yang terbaik tidak terlihat.
    return { ok: true, spots: offered ? [offered, ...spots.filter(spot => spot !== offered)].slice(0, spots.length) : spots }
  }

  /** Semua jalan di daerah ini, cukup rinci untuk menilai posisi secara kasar. null kalau ada yang gagal diunduh. */
  async function roadsIn(mode: Mode, area: Box) {
    let zoom = FIELD_ZOOM
    while (tilesIn(area, zoom).length > FIELD_TILES) zoom--
    const tiles = tilesIn(area, zoom)
    const loaded = await Promise.allSettled(tiles.map(([x, y]) => tileAt(x, y, zoom)))
    if (loaded.some(result => result.status === 'rejected')) return null
    return (function* () {
      for (const [i, result] of loaded.entries()) {
        if (result.status === 'fulfilled') yield* linesOnPlane(mode, result.value(), ...tiles[i]!, zoom)
      }
    })()
  }

  return { snap, findSpots }
}

const keyOf = (mode: Mode, drawing: Drawing) => JSON.stringify([mode, drawing])

const widen = ({ left, top, right, bottom }: Box, by: number): Box => ({ left: left - by, top: top - by, right: right + by, bottom: bottom + by })

const tilesAlong = ({ strokes }: Drawing, zoom: number) => tilesAround(strokes, marginOf(strokes, zoom), zoom)
