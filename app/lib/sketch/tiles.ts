import type { Box } from './drawing'
import type { Point } from './plane'
import type { Road } from './roads'
import { TILE_UNITS, TILE_ZOOM } from './plane'
import { readRoads } from './roads'

/** Alamat petaknya berganti tiap datanya diperbarui, jadi selalu dibaca dari sini. Sama dengan peta dasarnya. */
const TILEJSON = 'https://tiles.openfreemap.org/planet'
const TIMEOUT_MS = 20_000

/** Mengambil jalan di satu petak. Petak yang sama tidak diunduh dua kali, kecuali yang sebelumnya gagal. */
export function createTileStore(fetch: typeof globalThis.fetch = globalThis.fetch.bind(globalThis)) {
  let template: Promise<string> | null = null
  const tiles = new Map<string, Promise<Road[]>>()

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

  async function load(x: number, y: number) {
    const url = (await address()).replace('{z}', String(TILE_ZOOM)).replace('{x}', String(x)).replace('{y}', String(y))
    const response = await get(url)
    return response ? readRoads(await response.arrayBuffer()) : []
  }

  return function roadsIn(x: number, y: number): Promise<Road[]> {
    const key = `${x}/${y}`
    const known = tiles.get(key)
    if (known) return known
    const loading = load(x, y).catch((error) => {
      tiles.delete(key)
      throw error
    })
    tiles.set(key, loading)
    return loading
  }
}

export function tilesIn({ left, top, right, bottom }: Box): [number, number][] {
  const tiles: [number, number][] = []
  for (let column = Math.floor(left / TILE_UNITS); column <= Math.floor(right / TILE_UNITS); column++) {
    for (let row = Math.floor(top / TILE_UNITS); row <= Math.floor(bottom / TILE_UNITS); row++) tiles.push([column, row])
  }
  return tiles
}

/** Petak yang disentuh gambar ini, ditambah jarak `margin` di sekelilingnya. */
export function tilesAround(strokes: Point[][], margin: number): [number, number][] {
  const tiles = new Map<string, [number, number]>()
  const mark = (x: number, y: number) => {
    for (let column = Math.floor((x - margin) / TILE_UNITS); column <= Math.floor((x + margin) / TILE_UNITS); column++) {
      for (let row = Math.floor((y - margin) / TILE_UNITS); row <= Math.floor((y + margin) / TILE_UNITS); row++) {
        tiles.set(`${column}/${row}`, [column, row])
      }
    }
  }
  let previous: Point | undefined
  for (const point of strokes.flat()) {
    const from = previous ?? point
    const steps = Math.ceil(Math.hypot(point.x - from.x, point.y - from.y) / (TILE_UNITS / 4)) || 1
    for (let i = 1; i <= steps; i++) mark(from.x + (point.x - from.x) * i / steps, from.y + (point.y - from.y) * i / steps)
    previous = point
  }
  return [...tiles.values()]
}
