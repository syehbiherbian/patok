import { describe, expect, it } from 'vitest'
import { TILE_UNITS, TILE_ZOOM } from '~/lib/sketch/plane'
import { createTileStore, tilesAround, tilesIn } from '~/lib/sketch/tiles'
import { cityRoads, encodeTile } from '../city'

/** Server petak tiruan. `answer` menentukan balasan untuk tiap petak. */
function server(answer: (url: string) => Response = () => new Response(encodeTile(cityRoads()) as BodyInit)) {
  const urls: string[] = []
  const fetch = async (url: string | URL | Request) => {
    urls.push(String(url))
    return String(url).endsWith('/planet')
      ? Response.json({ tiles: ['https://petak.test/2026/{z}/{x}/{y}.pbf'] })
      : answer(String(url))
  }
  return { urls, tileAt: createTileStore(fetch) }
}

describe('mengambil petak', () => {
  it('membaca alamatnya dari TileJSON, lalu mengambil petaknya', async () => {
    const { urls, tileAt } = server()
    const readRoads = await tileAt(13_050, 8475, TILE_ZOOM)
    expect(readRoads()).toEqual(cityRoads())
    expect(urls).toEqual(['https://tiles.openfreemap.org/planet', 'https://petak.test/2026/14/13050/8475.pbf'])
  })

  it('petak yang sama hanya diunduh sekali, walaupun diminta bersamaan', async () => {
    const { urls, tileAt } = server()
    await Promise.all([tileAt(1, 2, 14), tileAt(1, 2, 14), tileAt(3, 4, 14)])
    await tileAt(1, 2, 14)
    expect(urls).toHaveLength(3)
  })

  it('petak dengan nomor yang sama di zoom lain adalah petak lain', async () => {
    const { urls, tileAt } = server()
    await Promise.all([tileAt(1, 2, 14), tileAt(1, 2, 12)])
    expect(urls.slice(1)).toEqual(['https://petak.test/2026/14/1/2.pbf', 'https://petak.test/2026/12/1/2.pbf'])
  })

  it('petak yang gagal dicoba lagi saat diminta lagi', async () => {
    let isDown = true
    const { tileAt } = server(() => isDown ? new Response('', { status: 503 }) : new Response(encodeTile(cityRoads()) as BodyInit))
    await expect(tileAt(1, 2, 14)).rejects.toThrow('503')
    isDown = false
    expect((await tileAt(1, 2, 14))()).toHaveLength(64)
  })

  it('alamat yang gagal dibaca juga dicoba lagi', async () => {
    let isDown = true
    const tileAt = createTileStore(async (url) => {
      if (isDown) throw new TypeError('Failed to fetch')
      return String(url).endsWith('/planet') ? Response.json({ tiles: ['https://petak.test/{z}/{x}/{y}'] }) : new Response(null, { status: 204 })
    })
    await expect(tileAt(1, 2, 14)).rejects.toThrow()
    isDown = false
    expect((await tileAt(1, 2, 14))()).toEqual([])
  })

  it('petak di tengah laut tidak punya jalan', async () => {
    const { tileAt } = server(() => new Response('', { status: 404 }))
    expect((await tileAt(1, 2, 14))()).toEqual([])
  })
})

describe('memilih petak', () => {
  const inTiles = (column: number, row: number) => ({ x: column * TILE_UNITS, y: row * TILE_UNITS })

  it('hanya yang disentuh garisnya, bukan seluruh kotaknya', () => {
    const tiles = tilesAround([[inTiles(0.5, 0.5), inTiles(3.5, 0.5), inTiles(3.5, 3.5)]], 0)
    expect(tiles.map(([x, y]) => `${x}/${y}`).sort()).toEqual(['0/0', '1/0', '2/0', '3/0', '3/1', '3/2', '3/3'])
  })

  it('ditambah tetangganya kalau garisnya dekat tepi', () => {
    expect(tilesAround([[inTiles(0.95, 0.5), inTiles(0.9, 0.5)]], TILE_UNITS / 10)).toEqual([[0, 0], [1, 0]])
  })

  it('sambungan antargoresan ikut, karena akan dilewati rutenya', () => {
    const tiles = tilesAround([[inTiles(0.2, 0.5), inTiles(0.4, 0.5)], [inTiles(2.5, 0.5), inTiles(2.6, 0.5)]], 0)
    expect(tiles).toContainEqual([1, 0])
  })

  it('semua petak di dalam satu daerah', () => {
    expect(tilesIn({ left: 100, top: 100, right: TILE_UNITS + 1, bottom: TILE_UNITS - 1 })).toEqual([[0, 0], [1, 0]])
  })

  it('dari jauh, satu petak memuat daerah yang lebih luas', () => {
    const area = { left: 100, top: 100, right: TILE_UNITS * 4 + 1, bottom: TILE_UNITS * 4 - 1 }
    expect(tilesIn(area)).toHaveLength(5 * 4)
    expect(tilesIn(area, 12)).toEqual([[0, 0], [1, 0]])
    expect(tilesAround([[inTiles(0.5, 0.5), inTiles(6, 0.5)]], 0, 12)).toEqual([[0, 0], [1, 0]])
    expect(tilesAround([[inTiles(3.9, 0.5), inTiles(3.8, 0.5)]], TILE_UNITS / 5, 12)).toEqual([[0, 0], [1, 0]])
  })
})
