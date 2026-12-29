import { describe, expect, it, vi } from 'vitest'
import type { Spot } from '~/lib/sketch/client'
import type { Drawing } from '~/lib/sketch/drawing'
import type { Point } from '~/lib/sketch/plane'
import type { Road } from '~/lib/sketch/roads'
import type { Mode } from '~/lib/types'
import { LONGEST_KM, scoreOf, sizeFor } from '~/lib/sketch/distance'
import { boxOf, NO_MOVE, pin, transform } from '~/lib/sketch/drawing'
import { metersPerUnit, TILE_ZOOM, toLatLon, toPlane } from '~/lib/sketch/plane'
import { drawShape, SHAPES } from '~/lib/sketch/shapes'
import { createSketcher } from '~/lib/sketch/sketcher'
import { Snapper } from '~/lib/sketch/snap'
import { BLOCK, cityRoads } from '../city'

const MONAS = { lat: -6.1754, lon: 106.8272 }
const PLACE = { name: 'Monumen Nasional', pos: MONAS }
const HERE = toPlane(MONAS)
const KM = 1000 / metersPerUnit(HERE.y)

const HEART = SHAPES[0]!
const heart = (widthKm: number): Drawing => {
  const half = widthKm * KM / 2 / 0.92
  return drawShape(HEART, { left: HERE.x - half, right: HERE.x + half, top: HERE.y - half, bottom: HERE.y + half })
}
const line = (lengthKm: number): Drawing => ({ strokes: [[HERE, { x: HERE.x + lengthKm * KM, y: HERE.y }]], isLoop: false, name: '' })

/** Bloknya empat kali lebih luas daripada di tes lain, supaya gambar puluhan kilometer tetap cepat dicocokkan. */
const CITY = cityRoads(undefined, BLOCK * 2)

/** Mesin di kota kotak-kotak seluas dunia, yang mencatat tiap petak yang diminta. */
function open(roads: (zoom: number) => Road[] | null = () => CITY) {
  const asked: { x: number, y: number, zoom: number }[] = []
  const sketcher = createSketcher(async (x, y, zoom) => {
    asked.push({ x, y, zoom })
    const found = roads(zoom)
    if (!found) throw new Error('503')
    return () => found
  })
  const zooms = () => [...new Set(asked.map(tile => tile.zoom))].sort()
  return { ...sketcher, asked, zooms }
}
/** Seperti kota di atas, tapi petak-petak ini tidak punya jalan. */
const createWorld = (isEmpty: (x: number, y: number, zoom: number) => boolean) => createSketcher(async (x, y, zoom) => () => isEmpty(x, y, zoom) ? [] : CITY)
const snapAsk = (drawing: Drawing, mode: Mode = 'sepeda') => ({ mode, drawing, isMoving: false })
const never = () => false
const kmOf = ({ snap }: { snap: { lengthM: number } }) => snap.lengthM / 1000
const startOf = ({ snap }: { snap: { line: Float64Array } }): Point => ({ x: snap.line[0]!, y: snap.line[1]! })
const gapKm = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y) / KM

describe('mencocokkan gambar', () => {
  it('hanya petak yang dilewati garisnya yang diminta, sekali saja', async () => {
    const { snap, asked, zooms } = open()
    expect(await snap(snapAsk(line(10)))).toMatchObject({ ok: true })
    expect(zooms()).toEqual([TILE_ZOOM])
    expect(asked.length).toBeLessThanOrEqual(12)
    const before = asked.length
    await snap(snapAsk(line(10)))
    expect(asked).toHaveLength(before)
  })

  it('petak yang diminta dua kali bersamaan tetap dibaca sekali saja', async () => {
    const read: string[] = []
    const { snap } = createSketcher(async (x, y) => () => {
      read.push(`${x}/${y}`)
      return CITY
    })
    await Promise.all([snap(snapAsk(line(10))), snap(snapAsk(line(10)))])
    expect(read).toHaveLength(new Set(read).size)
  })

  it('gambar puluhan kilometer memakai petak yang lebih kasar, jadi jumlahnya tetap sedikit', async () => {
    const { snap, asked, zooms } = open()
    const answer = await snap(snapAsk(heart(45)))
    expect(answer).toMatchObject({ ok: true })
    expect(answer.ok && answer.similarity).toBeGreaterThan(0.8)
    expect(zooms()).toEqual([12])
    expect(asked.length).toBeLessThan(40)
  })

  it('jembatan yang agak jauh dari garisnya ikut dimuat', async () => {
    // Jurang selebar satu petak, hanya bisa diseberangi di petak sebelah utaranya.
    const side = 4096 * 4
    const [column, row] = [Math.floor(HERE.x / side), Math.floor(HERE.y / side)]
    const { snap } = createWorld((x, y, zoom) => zoom === 12 && x === column + 2 && y !== row - 1)
    const from = { x: (column + 0.5) * side, y: (row + 0.5) * side }
    const to = { x: from.x + 4.5 * side, y: from.y }
    const answer = await snap(snapAsk({ strokes: [[from, to]], isLoop: false, name: '', km: 100 }))
    if (!answer.ok) throw new Error(answer.reason)
    expect(gapKm({ x: answer.line.at(-2)!, y: answer.line.at(-1)! }, to)).toBeLessThan(2)
  })

  it('gambar yang terlalu besar ditolak sebelum ada yang diunduh', async () => {
    const { snap, findSpots, asked } = open()
    expect(await snap(snapAsk(heart(400)))).toEqual({ ok: false, reason: 'too-big' })
    expect(await findSpots({ mode: 'sepeda', drawing: heart(400), reach: 0.2 }, never)).toEqual({ ok: false, reason: 'too-big' })
    expect(asked).toEqual([])
  })

  it('kalau unduhannya gagal disebutkan, dan bisa dicoba lagi', async () => {
    let isDown = true
    const { snap, findSpots } = open(() => isDown ? null : CITY)
    expect(await snap(snapAsk(line(5)))).toEqual({ ok: false, reason: 'offline' })
    expect(await findSpots({ mode: 'sepeda', drawing: line(5), reach: 0.2 }, never)).toEqual({ ok: false, reason: 'offline' })
    isDown = false
    expect(await snap(snapAsk(line(5)))).toMatchObject({ ok: true })
  })

  it('tiap mode memakai jalannya sendiri, juga setelah berganti-ganti', async () => {
    const toll: Road = { tags: { class: 'motorway', toll: 1 }, points: [0, 2048, 4096, 2048] }
    const { snap } = open(() => [toll])
    expect(await snap(snapAsk(line(3), 'mobil'))).toMatchObject({ ok: true })
    expect(await snap(snapAsk(line(3), 'motor'))).toEqual({ ok: false, reason: 'no-roads' })
    expect(await snap(snapAsk(line(3), 'sepeda'))).toEqual({ ok: false, reason: 'no-roads' })
    expect(await snap(snapAsk(line(3), 'mobil'))).toMatchObject({ ok: true })
  })

  it('petak yang kasar untuk gambar besar tidak tercampur dengan yang rinci untuk gambar kecil', async () => {
    const { snap } = open()
    await snap(snapAsk(heart(45)))
    expect(await snap(snapAsk(line(5)))).toEqual(await open().snap(snapAsk(line(5))))
  })

  it('jalan di tempat yang sudah jauh ditinggalkan dilepas, supaya memorinya tidak terus bertambah', async () => {
    const { snap, asked } = open()
    const away = (km: number) => transform(line(20), { ...NO_MOVE, pivot: HERE, dy: km * KM })
    for (let km = 0; km <= 100; km += 10) await snap(snapAsk(away(km)))
    const before = asked.length
    await snap(snapAsk(away(100)))
    expect(asked).toHaveLength(before)
    await snap(snapAsk(away(0)))
    expect(asked.length).toBeGreaterThan(before)
  })

  it('jalan yang ditolak server dihindari', async () => {
    const { snap } = open()
    const free = await snap(snapAsk(line(3)))
    if (!free.ok) throw new Error(free.reason)
    const [x, y] = free.line.slice(free.line.length / 2 - free.line.length / 2 % 2) as unknown as [number, number]
    const other = await snap({ ...snapAsk(line(3)), avoid: [{ x, y }] })
    if (!other.ok) throw new Error(other.reason)
    const passes = ({ line }: { line: Float64Array }) => Array.from({ length: line.length / 2 }, (_, i) => i)
      .some(i => Math.hypot(line[i * 2]! - x, line[i * 2 + 1]! - y) < 20)
    expect(passes(free)).toBe(true)
    expect(passes(other)).toBe(false)
  })
})

describe('mencari posisi', () => {
  const pinned = (km: number) => sizeFor(pin(heart(5), PLACE, Infinity), km)
  async function find(drawing: Drawing, reach = 0.45, mode: Mode = 'sepeda') {
    const board = open()
    const answer = await board.findSpots({ mode, drawing, reach }, never)
    if (!answer.ok) throw new Error(answer.reason)
    return { ...board, spots: answer.spots }
  }

  it.each([[8, TILE_ZOOM], [42.195, 13], [100, 12], [200, 12]])('rute %s km sepanjang yang diminta, dan berangkat dari tempat mulainya', async (km, zoom) => {
    const { spots, zooms } = await find(pinned(km))
    expect(spots.length).toBeGreaterThan(1)
    for (const spot of spots) {
      expect(Math.abs(kmOf(spot) / km - 1)).toBeLessThan(0.04)
      expect(kmOf(spot)).toBeLessThanOrEqual(LONGEST_KM)
      expect(spot.snap.similarity).toBeGreaterThan(0.75)
      expect(gapKm(startOf(spot), HERE)).toBeLessThan(0.5)
    }
    expect(zooms()).toContain(zoom)
  })

  it('tanpa jarak yang diminta, ukurannya tidak jauh dari yang digambar', async () => {
    const { spots } = await find(pin(heart(4), PLACE, Infinity))
    for (const { move } of spots) expect([0.85, 1, 1.18]).toContain(move.scale)
  })

  it('gambar bebas tidak pindah lebih jauh dari yang diminta', async () => {
    const drawing = heart(6)
    const { spots } = await find(drawing, 0.2)
    for (const { move } of spots) expect(Math.max(Math.abs(move.dx), Math.abs(move.dy))).toBeLessThanOrEqual(6 * KM * 0.2 + 1)
    expect(spots.every(({ start }) => start === undefined)).toBe(true)
  })

  it('posisi yang sekarang sebagian besar di laut tidak merusak ukuran untuk posisi lain', async () => {
    // Tidak ada jalan sama sekali di sebelah timur tempat mulainya.
    const coast = Math.floor(HERE.x / 4096 / 4)
    const { findSpots } = createWorld((x, _, zoom) => x * 2 ** (14 - zoom) / 4 > coast + 0.5)
    const answer = await findSpots({ mode: 'sepeda', drawing: sizeFor(pin(transform(heart(5), { ...NO_MOVE, pivot: HERE, dx: 2.5 * KM }), PLACE, Infinity), 100), reach: 0.45 }, never)
    if (!answer.ok) throw new Error(answer.reason)
    expect(answer.spots[0]!.snap.similarity).toBeGreaterThan(0.75)
    expect(Math.abs(kmOf(answer.spots[0]!) / 100 - 1)).toBeLessThan(0.04)
  })

  it('posisi yang ditawarkan sama dengan rute gambarnya setelah pindah ke sana', async () => {
    const drawing = pinned(60)
    const { spots, snap } = await find(drawing)
    const { move, start, snap: offered } = spots[1]!
    const landed = pin(transform(drawing, move), PLACE, Infinity, start)
    const answer = await snap(snapAsk(landed))
    expect(answer.ok && [...answer.line]).toEqual([...offered.line])
    expect(landed.km).toBe(60)
  })

  it('petak yang dicocokkan paling banyak 90 untuk satu pencarian', async () => {
    const { asked } = await find(pinned(200))
    const matched = new Set(asked.filter(({ zoom }) => zoom === 12).map(({ x, y }) => `${x}/${y}`))
    expect(matched.size).toBeLessThanOrEqual(90)
  })

  it.each([[60, 'Hati'], [42, 'Bintang'], [100, 'Kucing']])('rute %s km berbentuk %s sudah dikabarkan sebelum pencariannya selesai, lalu hanya yang jelas lebih mirip', async (km, name) => {
    const { findSpots } = open()
    const better: Spot[] = []
    const shape = drawShape(SHAPES.find(shape => shape.name === name)!, boxOf(heart(5).strokes))
    const answer = await findSpots({ mode: 'sepeda', drawing: sizeFor(pin(shape, PLACE, Infinity), km), reach: 0.45 }, never, spot => better.push(spot))
    if (!answer.ok) throw new Error(answer.reason)
    expect(better.length).toBeGreaterThan(0)
    for (const [i, spot] of better.entries()) {
      expect(Math.abs(kmOf(spot) / km - 1)).toBeLessThan(0.05)
      if (i > 0) expect(scoreOf(spot.snap, km)).toBeGreaterThanOrEqual(scoreOf(better[i - 1]!.snap, km) + 0.03)
    }
    // Yang terakhir dikabarkan sudah terlihat di layar, jadi gambarnya tidak pindah lagi karena selisih yang tidak terlihat.
    const [first, ...others] = answer.spots
    expect(first).toBe(better.at(-1))
    expect(others.length).toBeGreaterThan(0)
    expect(others.length).toBeLessThan(5)
    expect(others).not.toContain(first)
    const scores = others.map(({ snap }) => scoreOf(snap, km))
    expect(scores).toEqual(scores.toSorted((a, b) => b - a))
    expect(scores[0]).toBeLessThan(scoreOf(first!.snap, km) + 0.03)
  })

  it.each([['bentuknya belum dikenali', 20, 0.5], ['jaraknya meleset 10%', 18, 0.9]])('yang %s tidak dikabarkan dulu', async (_, km, similarity) => {
    const better: Spot[] = []
    const poor = vi.spyOn(Snapper.prototype, 'snap').mockReturnValue({ line: Float64Array.of(HERE.x, HERE.y, HERE.x + 1, HERE.y), lengthM: km * 1000, similarity })
    const answer = await open().findSpots({ mode: 'sepeda', drawing: pinned(20), reach: 0.45 }, never, spot => better.push(spot))
    poor.mockRestore()
    expect(answer.ok).toBe(true)
    expect(better).toEqual([])
  })

  it('tanpa jarak yang diminta, atau hanya mengepaskan ukuran, tidak ada hasil sementara', async () => {
    for (const [drawing, reach] of [[heart(4), 0.2], [pinned(20), 0]] as const) {
      const better: Spot[] = []
      await open().findSpots({ mode: 'sepeda', drawing, reach }, never, spot => better.push(spot))
      expect(better).toEqual([])
    }
  })

  it('posisi yang jelas di laut baru dicocokkan paling akhir', async () => {
    const coast = Math.floor(HERE.x / 4096 / 4)
    const { findSpots } = createWorld((x, _, zoom) => x * 2 ** (14 - zoom) / 4 > coast + 0.5)
    const drawing = sizeFor(pin(transform(heart(5), { ...NO_MOVE, pivot: HERE, dx: 2.5 * KM }), PLACE, Infinity), 100)
    const tried = vi.spyOn(Snapper.prototype, 'snap')
    await findSpots({ mode: 'sepeda', drawing, reach: 0.45 }, never)
    const second = drawing.strokes[0]![1]!
    const at = tried.mock.calls.findIndex(([{ strokes }]) => Math.hypot(strokes[0]![1]!.x - second.x, strokes[0]![1]!.y - second.y) < 1)
    expect(tried.mock.calls.length).toBeGreaterThan(3)
    expect(at === -1 || at === tried.mock.calls.length - 1).toBe(true)
    tried.mockRestore()
  })

  it('tanpa jangkauan, hanya ukurannya yang dipaskan di tempat yang sama', async () => {
    const drawing = transform(pinned(20), { ...NO_MOVE, pivot: HERE, scale: 0.7 })
    const { spots, zooms } = await find(drawing, 0)
    expect(spots).toHaveLength(1)
    expect(Math.abs(kmOf(spots[0]!) / 20 - 1)).toBeLessThan(0.04)
    const [first, second] = transform(drawing, spots[0]!.move).strokes[0]!
    expect(gapKm(first!, HERE)).toBeLessThan(0.01)
    // Arahnya tidak ikut berubah.
    const angle = ({ strokes }: Drawing) => Math.atan2(strokes[0]![1]!.y - strokes[0]![0]!.y, strokes[0]![1]!.x - strokes[0]![0]!.x)
    expect(Math.atan2(second!.y - first!.y, second!.x - first!.x)).toBeCloseTo(angle(drawing))
    // Peta jarak untuk mencari posisi lain tidak diunduh.
    expect(zooms()).toEqual([TILE_ZOOM])
  })

  it('rute di posisi yang sekarang tidak dihitung dua kali', async () => {
    const { snap, findSpots } = open()
    const drawing = pinned(20)
    const count = vi.spyOn(Snapper.prototype, 'snap')
    const now = await snap(snapAsk(drawing))
    const searches = async (mode: Mode, changed: Drawing) => {
      count.mockClear()
      const answer = await findSpots({ mode, drawing: changed, reach: 0.45 }, never)
      expect(answer.ok).toBe(true)
      const { x, y } = changed.strokes[0]![1]!
      return count.mock.calls.filter(([{ strokes }]) => Math.hypot(strokes[0]![1]!.x - x, strokes[0]![1]!.y - y) < 1).length
    }
    expect(now.ok).toBe(true)
    expect(await searches('sepeda', drawing)).toBe(0)
    expect(await searches('jalan', drawing)).toBe(1)
    expect(await searches('sepeda', pinned(25))).toBe(1)
    count.mockRestore()
  })

  it('berhenti begitu ada pesan yang lebih baru', async () => {
    const { findSpots } = open()
    let turns = 0
    expect(await findSpots({ mode: 'sepeda', drawing: pinned(20), reach: 0.45 }, () => ++turns > 3)).toEqual({ ok: false, reason: 'replaced' })
  })

  it('kalau yang gagal diunduh hanya jalan di sekitarnya, tetap disebutkan', async () => {
    const { findSpots } = open(zoom => zoom === TILE_ZOOM ? CITY : null)
    expect(await findSpots({ mode: 'sepeda', drawing: pinned(20), reach: 0.45 }, never)).toEqual({ ok: false, reason: 'offline' })
  })

  it('tanpa jalan sama sekali disebutkan', async () => {
    const { findSpots } = open(() => [])
    expect(await findSpots({ mode: 'sepeda', drawing: pinned(20), reach: 0.45 }, never)).toEqual({ ok: false, reason: 'no-roads' })
  })

  it('kotak gambarnya memang selebar yang ditulis', () => {
    const { left, right } = boxOf(heart(5).strokes)
    expect((right - left) / KM).toBeCloseTo(5)
    expect(toLatLon(HERE).lat).toBeCloseTo(MONAS.lat)
  })
})
