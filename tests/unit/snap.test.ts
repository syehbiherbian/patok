import { describe, expect, it } from 'vitest'
import type { Drawing } from '~/lib/sketch/drawing'
import type { Point } from '~/lib/sketch/plane'
import type { Road } from '~/lib/sketch/roads'
import type { Mode } from '~/lib/types'
import { pin, transform } from '~/lib/sketch/drawing'
import { metersPerUnit, TILE_UNITS, toLatLon } from '~/lib/sketch/plane'
import { RECOGNIZABLE, Snapper } from '~/lib/sketch/snap'
import { BLOCK, cityRoads } from '../city'

// Petak di Jakarta, supaya ukuran satu satuannya wajar.
const [TILE_X, TILE_Y] = [13_050, 8475]
const UNIT_M = metersPerUnit(TILE_Y * TILE_UNITS)

/** Titik di petak uji, dihitung dari sudut kiri atasnya. */
const at = (x: number, y: number): Point => ({ x: TILE_X * TILE_UNITS + x, y: TILE_Y * TILE_UNITS + y })
const path = (...pairs: [number, number][]) => pairs.map(([x, y]) => at(x, y))
const drawn = (strokes: Point[][], isLoop = false) => ({ strokes, isLoop })

function city(mode: Mode, roads: Road[] = cityRoads()) {
  const snapper = new Snapper(mode)
  snapper.addTile(TILE_X, TILE_Y, roads)
  return snapper
}

/** Titik-titik rute, dihitung dari sudut petak dan dibulatkan. */
function pointsOf(line: Float64Array) {
  return Array.from({ length: line.length / 2 }, (_, i) => [
    Math.round(line[i * 2]! - TILE_X * TILE_UNITS),
    Math.round(line[i * 2 + 1]! - TILE_Y * TILE_UNITS),
  ] as [number, number])
}
const isStreet = (value: number) => (value - BLOCK / 2) % BLOCK === 0

describe('menempelkan gambar ke jalan', () => {
  const [left, top] = [BLOCK * 6.5, BLOCK * 6.5]
  const [right, bottom] = [BLOCK * 12.5, BLOCK * 12.5]
  /** Kotak enam blok yang digambar agak melenceng dari jalannya. */
  const SQUARE = drawn([path([left + 22, top - 18], [right + 15, top + 12], [right - 20, bottom + 20], [left - 14, bottom - 10], [left + 22, top - 18])], true)

  it('kotak yang melenceng menjadi kotak di jalan terdekat', () => {
    const snap = city('jalan').snap(SQUARE)!
    const points = pointsOf(snap.line)
    expect(Math.min(...points.map(([x]) => x))).toBe(left)
    expect(Math.max(...points.map(([x]) => x))).toBe(right)
    expect(Math.min(...points.map(([, y]) => y))).toBe(top)
    expect(Math.max(...points.map(([, y]) => y))).toBe(bottom)
    expect(snap.lengthM).toBeCloseTo(24 * BLOCK * UNIT_M, 0)
    expect(snap.similarity).toBeGreaterThan(0.85)
  })

  it('gambar tertutup pulang ke titik awalnya, di dekat tempat mulai menggambar', () => {
    const points = pointsOf(city('jalan').snap(SQUARE)!.line)
    expect(points[0]).toEqual(points.at(-1))
    expect(Math.hypot(points[0]![0] - left - 22, points[0]![1] - top + 18)).toBeLessThan(BLOCK)
  })

  it('lingkaran pun hanya lewat jalan, tidak memotong blok', () => {
    const circle = Array.from({ length: 61 }, (_, i) => at(2048 + 1200 * Math.cos(i * Math.PI / 30), 2048 + 1200 * Math.sin(i * Math.PI / 30)))
    const snap = city('jalan').snap(drawn([circle], true))!
    expect(pointsOf(snap.line).every(([x, y]) => isStreet(x) || isStreet(y))).toBe(true)
    expect(snap.similarity).toBeGreaterThan(0.8)
  })

  it('goresan yang terpisah disambung lewat jalan', () => {
    const snap = city('jalan').snap(drawn([path([600, 1090], [1200, 1090]), path([1800, 1090], [2400, 1090])]))!
    const points = pointsOf(snap.line)
    expect(points.every(([, y]) => y === BLOCK * 8.5)).toBe(true)
    expect(points.at(-1)![0] - points[0]![0]).toBeGreaterThan(1700)
  })

  it('selama digeser, hasilnya tetap mengikuti gambar yang baru', () => {
    const snapper = city('jalan')
    snapper.snap(SQUARE)
    const moved = drawn([SQUARE.strokes[0]!.map(({ x, y }) => ({ x: x + BLOCK * 2, y }))], true)
    const points = pointsOf(snapper.snap(moved, true)!.line)
    expect(Math.min(...points.map(([x]) => x))).toBe(left + BLOCK * 2)
    expect(Math.max(...points.map(([x]) => x))).toBe(right + BLOCK * 2)
  })

  it('melewati perbatasan petak tanpa terputus', () => {
    const snapper = city('jalan')
    snapper.addTile(TILE_X + 1, TILE_Y, cityRoads())
    const points = pointsOf(snapper.snap(drawn([path([3500, 1090], [4700, 1090])]))!.line)
    expect(points.every(([, y]) => y === BLOCK * 8.5)).toBe(true)
    expect(points.at(-1)![0]).toBeGreaterThan(TILE_UNITS + 400)
  })
})

describe('gambar yang sangat besar', () => {
  const KM = 1000 / UNIT_M

  /** Jalan lurus yang melewati banyak petak, dipotong di tiap perbatasannya seperti di peta sungguhan. */
  function bigCity(lines: [number, number, number, number][]) {
    const snapper = new Snapper('sepeda')
    for (let column = 0; column < 6; column++) {
      const roads = lines.flatMap(([ax, ay, bx, by]): Road[] => {
        const [left, right] = [ax - column * TILE_UNITS, bx - column * TILE_UNITS].map(x => Math.min(Math.max(x, 0), TILE_UNITS)) as [number, number]
        const isHere = ax === bx ? Math.floor(ax / TILE_UNITS) === column : left < right
        return isHere ? [{ tags: { class: 'minor' }, points: [left, ay, right, by] }] : []
      })
      snapper.addTile(TILE_X + column, TILE_Y, roads)
    }
    return snapper
  }

  it('memutari daerah tanpa jalan daripada mentok di jalan buntu', () => {
    const [drawnAt, detourAt] = [2500, 2500 - 0.7 * KM]
    const [start, deadEnd, resume, end] = [100, 100 + 5 * KM, 100 + 7 * KM, 100 + 12 * KM]
    const snapper = bigCity([
      [start, drawnAt, deadEnd, drawnAt],
      [resume, drawnAt, end, drawnAt],
      [start, detourAt, end, detourAt],
      ...[start, resume, end].map((x): [number, number, number, number] => [x, detourAt, x, drawnAt]),
    ])
    const snap = snapper.snap(drawn([path([start, drawnAt], [end, drawnAt])]))!
    const points = pointsOf(snap.line)
    expect(points.at(-1)![0]).toBeGreaterThan(end - 0.5 * KM)
    expect(points.some(([x, y]) => x > deadEnd && x < resume && y === Math.round(detourAt))).toBe(true)
  })
})

describe('mengikuti aturan jalan tiap mode', () => {
  const STREET = BLOCK * 8.5
  /** Satu jalan searah ke timur, dan jalan dua arah yang memutarinya. */
  const oneWayCity: Road[] = [
    { tags: { class: 'minor', oneway: 1 }, points: [500, STREET, 3500, STREET] },
    { tags: { class: 'minor' }, points: [500, STREET, 500, STREET - BLOCK, 3500, STREET - BLOCK, 3500, STREET] },
  ]
  const westward = drawn([path([3480, STREET + 4], [520, STREET + 4])])

  it('pejalan kaki boleh melawan arus', () => {
    const points = pointsOf(city('jalan', oneWayCity).snap(westward)!.line)
    expect(points.every(([, y]) => y === STREET)).toBe(true)
  })

  it.each(['sepeda', 'motor', 'mobil'] as const)('%s memutar lewat jalan sebelah', (mode) => {
    const points = pointsOf(city(mode, oneWayCity).snap(westward)!.line)
    const against = points.slice(1).some(([x, y], i) => y === STREET && points[i]![1] === STREET && x < points[i]![0])
    expect(against).toBe(false)
    expect(points.some(([, y]) => y === STREET - BLOCK)).toBe(true)
  })

  it.each<[Mode, boolean]>([['jalan', false], ['sepeda', false], ['motor', false], ['mobil', true]])('%s lewat jalan tol: %s', (mode, isAllowed) => {
    const toll: Road = { tags: { class: 'motorway', toll: 1 }, points: [64, 1000, 4032, 1000] }
    const points = pointsOf(city(mode, [...cityRoads(), toll]).snap(drawn([path([800, 1000], [3200, 1000])]))!.line)
    expect(points.some(([, y]) => y === 1000)).toBe(isAllowed)
  })

  it('jalan layang tidak bisa dimasuki dari jalan di bawahnya', () => {
    const roads: Road[] = [
      { tags: { class: 'minor' }, points: [500, 1000, 3500, 1000] },
      { tags: { class: 'primary', brunnel: 'bridge', layer: 1 }, points: [2000, 400, 2000, 3600] },
    ]
    const corner = drawn([path([520, 1000], [2000, 1000], [2000, 3500])])
    const usesBoth = (roads: Road[]) => {
      const points = pointsOf(city('mobil', roads).snap(corner)!.line)
      return points.some(([x]) => x !== 2000) && points.some(([, y]) => y !== 1000)
    }
    expect(usesBoth(roads)).toBe(false)
    // Titik bentuk jalan layang bisa kebetulan tepat di atas jalan di bawahnya.
    expect(usesBoth([roads[0]!, { ...roads[1]!, points: [2000, 400, 2000, 1000, 2000, 3600] }])).toBe(false)
    expect(usesBoth(roads.map(road => ({ ...road, tags: { class: 'minor' } })))).toBe(true)
  })
})

describe('kalau jalannya tidak cocok', () => {
  it('tidak ada jalan sama sekali', () => {
    expect(city('jalan', []).snap(drawn([path([600, 600], [1200, 600])]))).toBeNull()
  })

  it('jalan pendek yang tidak tersambung ke mana-mana tidak dipakai', () => {
    const inside: Road = { tags: { class: 'service' }, points: [700, 1050, 2300, 1050] }
    const streets = cityRoads().filter(({ points }) => points[0] === 0 && points[1]! > 1100)
    const crossing: Road = { tags: { class: 'minor' }, points: [64, 1100, 64, 4000] }
    const points = pointsOf(city('jalan', [...streets, crossing, inside]).snap(drawn([path([700, 1050], [2300, 1050])]))!.line)
    expect(points.some(([, y]) => y === 1050)).toBe(false)
  })

  it('jalannya terlalu jarang untuk bentuknya, jadi kemiripannya rendah', () => {
    const lonely: Road[] = [{ tags: { class: 'minor' }, points: [0, 1000, 4096, 1000] }]
    const square = drawn([path([1000, 1000], [2500, 1000], [2500, 2500], [1000, 2500], [1000, 1000])], true)
    expect(city('jalan', lonely).snap(square)?.similarity ?? 0).toBeLessThan(RECOGNIZABLE)
  })

  it('gambar tertutup yang jalannya tidak bisa kembali tetap dapat rute, walaupun terbuka', () => {
    const oneWay: Road[] = [{ tags: { class: 'minor', oneway: 1 }, points: [1000, 1000, 2500, 1000, 2500, 2500, 1000, 2500] }]
    const square = drawn([path([1000, 1000], [2500, 1000], [2500, 2500], [1000, 2500], [1000, 1000])], true)
    const [first, ...rest] = pointsOf(city('mobil', oneWay).snap(square)!.line)
    expect(first![1]).toBe(1000)
    expect(first![0]).toBeLessThan(1100)
    expect(rest.at(-1)).toEqual([1000, 2500])
  })

  it('menghindari tempat yang ditolak server', () => {
    const snapper = city('jalan')
    const street = drawn([path([700, 1090], [2300, 1090])])
    expect(pointsOf(snapper.snap(street)!.line).every(([, y]) => y === BLOCK * 8.5)).toBe(true)
    snapper.avoid(path([1500, BLOCK * 8.5]))
    const points = pointsOf(snapper.snap(street)!.line)
    expect(points.some(([x, y]) => y === BLOCK * 8.5 && Math.abs(x - 1500) < 40)).toBe(false)
    expect(points.some(([, y]) => y !== BLOCK * 8.5)).toBe(true)
  })
})

describe('berangkat dari tempat yang dipilih', () => {
  const [left, top, right, bottom] = [6.5, 6.5, 12.5, 12.5].map(value => value * BLOCK) as [number, number, number, number]
  const square = (x = left, y = top): Drawing => ({ strokes: [path([x, y], [x + right - left, y], [x + right - left, y + bottom - top], [x, y + bottom - top], [x, y])], isLoop: true, name: '' })
  const pinned = (drawing: Drawing, x: number, y: number) => {
    const result = pin(drawing, { name: 'Monas', pos: toLatLon(at(x, y)) }, Infinity)
    expect(result.start).toBeDefined()
    return result
  }
  const gapTo = (point: [number, number] | undefined, x: number, y: number) => Math.hypot(point![0] - x, point![1] - y)

  // Di jalan mendatar, lima puluh satuan di luar jalan tegak yang diikuti sisi kiri kotaknya.
  const [x, y] = [left - 50, BLOCK * 9.5]

  it('gambar tertutup berangkat dan pulang di jalan terdekat dari sana', () => {
    const drawing = pinned(square(), x, y)
    const free = pointsOf(city('jalan').snap({ ...drawing, start: undefined })!.line)
    expect(free[0]).toEqual([left, y])

    const snap = city('jalan').snap(drawing)!
    const points = pointsOf(snap.line)
    expect(gapTo(points[0], x, y)).toBeLessThan(20)
    expect(points.at(-1)).toEqual(points[0])
    expect(snap.similarity).toBeGreaterThan(0.7)
  })

  it('garis terbuka berangkat dari sana, walaupun jalan lain lebih searah', () => {
    const line = { ...drawn([path([x, y], [x + 10, BLOCK * 8.5], [x + BLOCK * 14, BLOCK * 8.5])]), name: '' }
    expect(gapTo(pointsOf(city('jalan').snap(line)!.line)[0], x, y)).toBeGreaterThan(50)
    const points = pointsOf(city('jalan').snap(pinned(line, x, y))!.line)
    expect(gapTo(points[0], x, y)).toBeLessThan(20)
    expect(points.at(-1)![1]).toBe(BLOCK * 8.5)
    expect(points.at(-1)![0]).toBeGreaterThan(x + BLOCK * 13)
  })

  it('selama gambarnya dibesarkan di tempat itu pun berangkatnya tetap dari sana', () => {
    const snapper = city('jalan')
    const drawing = pinned(square(), x, y)
    snapper.snap(drawing)
    for (const scale of [1.05, 1.1, 1.15]) {
      const points = pointsOf(snapper.snap(transform(drawing, { pivot: drawing.strokes[0]![0]!, dx: 0, dy: 0, angle: 0, scale }), true)!.line)
      expect(gapTo(points[0], x, y)).toBeLessThan(20)
      expect(points.at(-1)).toEqual(points[0])
    }
  })

  it('mobil tidak berangkat dari jalan tol yang kebetulan paling dekat', () => {
    const toll: Road = { tags: { class: 'motorway', toll: 1, oneway: 1, brunnel: 'bridge', layer: 1 }, points: [64, 1130, 4032, 1130] }
    const line = { ...drawn([path([1000, 1125], [2400, 1125])]), name: '' }
    const points = pointsOf(city('mobil', [...cityRoads(), toll]).snap(pinned(line, 1000, 1125))!.line)
    expect(points[0]![1]).toBe(BLOCK * 8.5)
    expect(points.some(([, y]) => y === 1130)).toBe(false)
  })

  it('kalau jalan terdekatnya buntu, berangkat dari jalan di sebelahnya', () => {
    // Jalan searah yang hanya bisa dimasuki, dan panjangnya cukup untuk dianggap jalan sungguhan.
    const trap: Road = { tags: { class: 'minor', oneway: 1, brunnel: 'bridge', layer: 1 }, points: [left - 20, 3000, left - 20, 200] }
    const snap = city('mobil', [...cityRoads(), trap]).snap(pinned(square(), left - 18, y))!
    const points = pointsOf(snap.line)
    expect(points.at(-1)).toEqual(points[0])
    expect(gapTo(points[0], left - 18, y)).toBeLessThan(20)
    expect(points[0]![0]).not.toBe(left - 20)
    expect(snap.similarity).toBeGreaterThan(0.85)
  })

  it('tempat yang jauh dari jalan tetap jadi titik berangkat, lewat jalan yang paling dekat', () => {
    const roads = cityRoads()
    const middle = BLOCK * 9.5
    // Taman empat kali empat blok tanpa jalan di sekeliling tempatnya.
    const park = roads.filter(({ points: [ax, ay, bx] }) => ax === bx ? Math.abs(ax! - middle) >= BLOCK * 2 : Math.abs(ay! - middle) >= BLOCK * 2)
    const points = pointsOf(city('jalan', park).snap(pinned(square(), middle + 10, middle))!.line)
    expect(gapTo(points[0], middle + BLOCK * 2, middle)).toBeLessThan(20)
    expect(points.at(-1)).toEqual(points[0])
  })
})
