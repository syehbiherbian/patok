import { describe, expect, it } from 'vitest'
import type { Drawing, Placement } from '~/lib/sketch/drawing'
import type { Snap } from '~/lib/sketch/snap'
import { fitLength, isNear, LONGEST_KM, MAX_KM, readKm, scoreOf, sizeFor, withinReach, zoomFor } from '~/lib/sketch/distance'
import { boxOf, centerOf, NO_MOVE, pin, strokesLength, transform, transformPoint } from '~/lib/sketch/drawing'
import { metersPerUnit, TILE_ZOOM, toLatLon, toPlane } from '~/lib/sketch/plane'

const CENTER = toPlane({ lat: -6.2, lon: 106.83 })
const METER = 1 / metersPerUnit(CENTER.y)

/** Kotak yang kelilingnya sekian kilometer. */
function square(aroundKm: number): Drawing {
  const side = aroundKm * 1000 * METER / 4
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1], [-1, -1]]
  return { strokes: [corners.map(([x, y]) => ({ x: CENTER.x + x! * side / 2, y: CENTER.y + y! * side / 2 }))], isLoop: true, name: 'Kotak' }
}
const aroundKm = ({ strokes }: Drawing) => strokesLength(strokes) / METER / 1000

describe('jarak yang diketik', () => {
  it.each([
    ['200', 200],
    [' 42,2 ', 42.2],
    ['21.1', 21.1],
    ['42,195', 42.195],
    ['42.195', 42.195],
    ['5 km', 5],
    ['5KM', 5],
    ['1', 1],
    ['0,9', null],
    ['200,1', null],
    ['1.000', null],
    ['', null],
    ['jauh', null],
    ['-5', null],
    ['5 5', null],
  ])('"%s" dibaca sebagai %s', (text, km) => {
    expect(readKm(text)).toBe(km)
  })
})

describe('ukuran awal gambarnya', () => {
  it('sebanding dengan jarak yang diminta, dan jaraknya diingat', () => {
    const [short, long] = [sizeFor(square(8), 20), sizeFor(square(8), 200)]
    expect(short.km).toBe(20)
    expect(aroundKm(long) / aroundKm(short)).toBeCloseTo(10)
    // Rute mengikuti belokan jalan, jadi gambarnya harus lebih pendek daripada rutenya.
    expect(aroundKm(short)).toBeLessThan(20)
    expect(aroundKm(short)).toBeGreaterThan(10)
  })

  it('dibesarkan dari tengahnya, atau dari tempat mulainya kalau terpasang di sana', () => {
    const { left, top } = boxOf(square(8).strokes)
    expect(centerOf(boxOf(sizeFor(square(8), 100).strokes)).x).toBeCloseTo(CENTER.x)
    const pinned = sizeFor(pin(square(8), { name: 'Monas', pos: toLatLon({ x: left, y: top }) }, Infinity), 100)
    expect(pinned.start!.name).toBe('Monas')
    expect(pinned.strokes[0]![0]!.x).toBeCloseTo(left)
    expect(boxOf(pinned.strokes).left).toBeCloseTo(left)
  })

  it('kalau panjang rutenya yang sekarang sudah diketahui, ukurannya dihitung dari situ', () => {
    expect(aroundKm(sizeFor(square(8), 30, 15))).toBeCloseTo(16)
  })
})

describe('gambar sebesar layar', () => {
  it('di peta yang jauh dibatasi sampai jarak yang diterima server rute', () => {
    const wide = withinReach(square(900))
    expect(wide.km).toBe(MAX_KM)
    expect(aroundKm(wide)).toBeCloseTo(aroundKm(sizeFor(square(8), MAX_KM)), 0)
  })

  it('yang masih terjangkau dibiarkan', () => {
    const drawing = square(100)
    expect(withinReach(drawing)).toBe(drawing)
  })
})

describe('kerincian petaknya', () => {
  it('makin panjang rutenya, makin kasar petaknya', () => {
    expect([5, 21.1, 42.195, 60, 100, 200].map(km => zoomFor(sizeFor(square(8), km)))).toEqual([14, 14, 13, 13, 12, 12])
    expect([5, 25, 100].map(km => zoomFor(square(km)))).toEqual([14, 13, 12])
  })

  it('menurut jarak yang diminta, jadi tidak berganti selama ukurannya dicari', () => {
    const drawing = sizeFor(square(8), 200)
    const zoom = zoomFor(drawing)
    expect(zoom).toBeLessThan(TILE_ZOOM)
    expect(zoomFor(transform(drawing, { ...NO_MOVE, pivot: CENTER, scale: 0.05 }))).toBe(zoom)
    expect(zoomFor({ ...square(100), km: 5 })).toBe(TILE_ZOOM)
  })
})

describe('mengepaskan panjang rute', () => {
  const HERE: Placement = { move: { ...NO_MOVE, pivot: CENTER } }
  const snapOf = (km: number, similarity = 0.8) => ({ line: new Float64Array(), lengthM: km * 1000, similarity })
  /** Jalan yang panjang rutenya `lengthAt` kilometer kalau gambarnya dibesarkan sekian kali. */
  function roads(lengthAt: (scale: number) => number | null, similarity?: number) {
    const scales: number[] = []
    return {
      scales,
      match: async ({ move }: Placement) => {
        scales.push(move.scale)
        const km = lengthAt(move.scale)
        return km === null ? null : snapOf(km, similarity)
      },
    }
  }

  it('gambarnya dibesarkan sampai rutenya sepanjang yang diminta', async () => {
    const { match, scales } = roads(scale => 60 * scale)
    const spot = await fitLength(HERE, 100, match)
    expect(spot!.snap.lengthM / 1000).toBeCloseTo(100)
    expect(spot!.move.scale).toBeCloseTo(100 / 60)
    expect(spot!.move).toMatchObject({ dx: 0, dy: 0, angle: 0 })
    expect(scales).toHaveLength(2)
  })

  it('yang sudah cukup tepat tidak dicocokkan lagi', async () => {
    const { match, scales } = roads(scale => 98.5 * scale)
    expect((await fitLength(HERE, 100, match))!.move.scale).toBe(1)
    expect(scales).toEqual([1])
  })

  it('panjangnya melompat-lompat seperti di jalan sungguhan, tapi tetap ketemu', async () => {
    // Tiap gambarnya membesar sedikit, rutenya pindah ke jalan yang lebih jauh.
    const { match, scales } = roads(scale => Math.round(70 * scale ** 1.4 / 5) * 5)
    const spot = await fitLength(HERE, 100, match)
    expect(Math.abs(spot!.snap.lengthM / 1000 - 100)).toBeLessThanOrEqual(3)
    expect(scales.length).toBeLessThanOrEqual(5)
  })

  it('kalau rutenya melompati jarak yang diminta, dicoba ukuran di antaranya', async () => {
    const { match, scales } = roads(scale => scale < 0.9 ? 80 : scale < 0.95 ? 100 : 120)
    expect((await fitLength(HERE, 100, match))!.snap.lengthM).toBe(100_000)
    expect(scales).toHaveLength(3)
  })

  it('kalau tidak ada yang tepat, dipakai yang paling dekat', async () => {
    const { match, scales } = roads(scale => scale < 1.2 ? 80 : 125)
    expect((await fitLength(HERE, 100, match))!.snap.lengthM).toBe(80_000)
    expect(scales.length).toBeLessThanOrEqual(5)
  })

  it('rute terjauh tetap di bawah batas server', async () => {
    const { match } = roads(scale => 205 * scale)
    const { snap } = (await fitLength(HERE, MAX_KM, match))!
    expect(snap.lengthM).toBeLessThanOrEqual(LONGEST_KM * 1000)
    expect(snap.lengthM).toBeGreaterThan(MAX_KM * 970)
  })

  it('ukuran yang rutenya berantakan dilewati, lalu dicoba yang di antaranya', async () => {
    // Sedikit lebih kecil dari ini, rutenya tidak lagi mengikuti bentuknya.
    const scales: number[] = []
    const match = async ({ move: { scale } }: Placement) => {
      scales.push(scale)
      return scale < 0.95 ? snapOf(50, 0.3) : snapOf(110 * scale ** 2, 0.8)
    }
    const spot = await fitLength(HERE, 100, match)
    expect(scales[1]).toBeLessThan(0.95)
    expect(spot!.snap.lengthM / 1000).toBeGreaterThan(97)
    expect(spot!.snap.lengthM / 1000).toBeLessThan(103)
  })

  it('dibesarkan dari tempat mulainya, jadi rutenya tetap berangkat dari sana', async () => {
    const start = { x: CENTER.x + 900, y: CENTER.y - 400 }
    const move = { ...NO_MOVE, pivot: CENTER, dx: 300, dy: 200, angle: 0.3 }
    /** Titik di gambarnya yang sekarang ada di tempat mulai. */
    const back = { ...NO_MOVE, pivot: { x: CENTER.x + 300, y: CENTER.y + 200 }, dx: -300, dy: -200, angle: -0.3 }
    const point = transformPoint(start, back)
    expect(transformPoint(point, move).x).toBeCloseTo(start.x)
    const spot = await fitLength({ move, start }, 100, roads(scale => 40 * scale).match)
    expect(spot!.move.scale).toBeCloseTo(2.5)
    expect(transformPoint(point, spot!.move).x).toBeCloseTo(start.x)
    expect(transformPoint(point, spot!.move).y).toBeCloseTo(start.y)
    expect(spot!.start).toEqual(start)
  })

  it('tanpa jalan di sana, posisinya tidak dipakai', async () => {
    const { match, scales } = roads(() => null)
    expect(await fitLength(HERE, 100, match)).toBeNull()
    expect(scales).toHaveLength(1)
  })

  it('panjang rute yang tidak berbentuk tidak dipakai untuk menentukan ukuran', async () => {
    const { match, scales } = roads(scale => 20 * scale, 0.3)
    expect((await fitLength(HERE, 100, match))!.snap.lengthM).toBe(20_000)
    expect(scales).toEqual([1])
  })

  it('posisi yang jelas kalah tidak dipaskan lagi, supaya waktunya untuk posisi lain', async () => {
    const { match, scales } = roads(scale => 60 * scale, 0.7)
    await fitLength(HERE, 100, match, 0.9)
    expect(scales).toEqual([1])
    await fitLength(HERE, 100, match, 0.72)
    expect(scales).toHaveLength(3)
  })

  it('kalau setelah dibesarkan jalannya habis, yang sebelumnya masih bisa dipakai', async () => {
    const spot = await fitLength(HERE, 100, roads(scale => scale === 1 ? 70 : null).match)
    expect(spot!.snap.lengthM).toBe(70_000)
  })
})

describe('membandingkan posisi', () => {
  const snap = (km: number, similarity: number): Snap => ({ line: new Float64Array(), lengthM: km * 1000, similarity })

  it('jarak yang meleset mengurangi nilainya, sedikit meleset tidak', () => {
    expect(scoreOf(snap(98, 0.8), 100)).toBe(0.8)
    expect(scoreOf(snap(85, 0.9), 100)).toBeLessThan(scoreOf(snap(98, 0.8), 100))
    expect(scoreOf(snap(85, 0.9))).toBe(0.9)
  })

  it('rute yang melewati batas server selalu kalah, diminta atau tidak', () => {
    expect(scoreOf(snap(LONGEST_KM + 1, 0.95), 200)).toBeLessThan(scoreOf(snap(170, 0.6), 200))
    expect(scoreOf(snap(LONGEST_KM + 1, 0.95))).toBeLessThan(scoreOf(snap(150, 0.3)))
  })

  it('yang meleset lebih dari 5% bukan jarak yang diminta', () => {
    expect([94, 96, 104, 106].map(km => isNear(snap(km, 0.8), 100))).toEqual([false, true, true, false])
    expect(isNear(snap(LONGEST_KM, 0.8), 200)).toBe(true)
    expect(isNear(snap(LONGEST_KM + 1, 0.8), 200)).toBe(false)
    expect(isNear(snap(17, 0.8))).toBe(true)
  })
})
