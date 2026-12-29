import type { Box } from './drawing'
import type { Point } from './plane'
import type { Road } from './roads'
import { TILE_UNITS, TILE_ZOOM, tileScale } from './plane'
import { readRoads } from './roads'

/** Alamat petaknya berganti tiap datanya diperbarui, jadi selalu dibaca dari sini. Sama dengan peta dasarnya. */
const TILEJSON = 'https://tiles.openfreemap.org/planet'
const TIMEOUT_MS = 20_000

/**
 * Mengunduh satu petak. Hasilnya fungsi untuk membaca jalannya, supaya petak yang sudah datang cukup
 * disimpan isi mentahnya. Jalan yang sudah dibaca butuh memori belasan kali lebih banyak.
 */
export type TileStore = (x: number, y: number, zoom: number) => Promise<() => Road[]>

/** Petak yang sama tidak diunduh dua kali, kecuali yang sebelumnya gagal. */
export function createTileStore(fetch: typeof globalThis.fetch = globalThis.fetch.bind(globalThis)): TileStore {
  let template: Promise<string> | null = null
  const tiles = new Map<string, Promise<ArrayBuffer | null>>()

  const get = async (url: string) => {
    const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) })
    // Petak di tengah laut tidak ada isinya.
    if (response.status === 404 || response.status === 204) return null
    if (!response.ok) throw new Error(`${response.status} ${url}`)
    return response
  }

  const address = () => template ??= get(TILEJSON)
    .then(response => response!.json() as Promise<{ tiles: string[] }>)
    .then(({ tiles }) => tiles[0]!)
    .catch((error) => {
      template = null
      throw error
    })

  async function load(x: number, y: number, zoom: number) {
    const url = (await address()).replace('{z}', String(zoom)).replace('{x}', String(x)).replace('{y}', String(y))
    const response = await get(url)
    return response ? response.arrayBuffer() : null
  }

  function bytesOf(x: number, y: number, zoom: number) {
    const key = `${zoom}/${x}/${y}`
    const known = tiles.get(key)
    if (known) return known
    const loading = load(x, y, zoom).catch((error) => {
      tiles.delete(key)
      throw error
    })
    tiles.set(key, loading)
    return loading
  }

  return async (x, y, zoom) => {
    const bytes = await bytesOf(x, y, zoom)
    return () => bytes ? readRoads(bytes) : []
  }
}

/** Nomor kolom dan baris petak. */
export type Tile = [x: number, y: number]

export function tilesIn({ left, top, right, bottom }: Box, zoom = TILE_ZOOM): Tile[] {
  const side = TILE_UNITS * tileScale(zoom)
  const tiles: Tile[] = []
  for (let column = Math.floor(left / side); column <= Math.floor(right / side); column++) {
    for (let row = Math.floor(top / side); row <= Math.floor(bottom / side); row++) tiles.push([column, row])
  }
  return tiles
}

/** Petak yang disentuh gambar ini, ditambah jarak `margin` di sekelilingnya. */
export function tilesAround(strokes: Point[][], margin: number, zoom = TILE_ZOOM): Tile[] {
  const side = TILE_UNITS * tileScale(zoom)
  const tiles = new Map<string, Tile>()
  const mark = (x: number, y: number) => {
    for (const tile of tilesIn({ left: x - margin, top: y - margin, right: x + margin, bottom: y + margin }, zoom)) tiles.set(tile.join('/'), tile)
  }
  let previous: Point | undefined
  for (const point of strokes.flat()) {
    const from = previous ?? point
    const steps = Math.ceil(Math.hypot(point.x - from.x, point.y - from.y) / (side / 4)) || 1
    for (let i = 1; i <= steps; i++) mark(from.x + (point.x - from.x) * i / steps, from.y + (point.y - from.y) * i / steps)
    previous = point
  }
  return [...tiles.values()]
}
