import { describe, expect, it, vi } from 'vitest'
import type { Drawing } from '~/lib/sketch/drawing'
import type { Point } from '~/lib/sketch/plane'
import type { Road } from '~/lib/sketch/roads'
import type { Mode } from '~/lib/types'
import { pin, transform } from '~/lib/sketch/drawing'
import { Matcher } from '~/lib/sketch/match'
import { metersPerUnit, TILE_UNITS, TILE_ZOOM, tileScale, toLatLon } from '~/lib/sketch/plane'
import { RECOGNIZABLE, Snapper } from '~/lib/sketch/snap'
import { BLOCK, cityRoads } from '../city'

// Petak di Jakarta, supaya ukuran satu satuannya wajar.
const [TILE_X, TILE_Y] = [13_050, 8475]
const UNIT_M = metersPerUnit(TILE_Y * TILE_UNITS)

/** Petak uji di satu zoom. Semua angkanya dalam satuan petak itu, dihitung dari sudut kiri atasnya. */
function gridAt(zoom: number) {
  const scale = tileScale(zoom)
  const [column, row] = [Math.floor(TILE_X / scale), Math.floor(TILE_Y / scale)]
  const at = (x: number, y: number): Point => ({ x: (column * TILE_UNITS + x) * scale, y: (row * TILE_UNITS + y) * scale })
  return {
    column,
    row,
    at,
    path: (...pairs: [number, number][]) => pairs.map(([x, y]) => at(x, y)),
    /** Titik-titik rute, dibulatkan. */
    pointsOf: (line: Float64Array) => Array.from({ length: line.length / 2 }, (_, i) => [
      Math.round(line[i * 2]! / scale - column * TILE_UNITS),
      Math.round(line[i * 2 + 1]! / scale - row * TILE_UNITS),
    ] as [number, number]),
  }
}
const { at, path, pointsOf } = gridAt(TILE_ZOOM)
/** Petak yang lebih kasar, untuk gambar puluhan kilometer. */
const COARSE = 12
const drawn = (strokes: Point[][], isLoop = false) => ({ strokes, isLoop })

function city(mode: Mode, roads: Road[] = cityRoads(), zoom = TILE_ZOOM) {
  const snapper = new Snapper(mode, zoom)
  const { column, row } = gridAt(zoom)
  snapper.addTile(column, row, roads)
  return snapper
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

  describe('rute yang jadi patokan selama digeser', () => {
    const shifted = (by: number) => drawn([SQUARE.strokes[0]!.map(({ x, y }) => ({ x: x + by, y }))], true)
    /** Berapa kali rute lama diikuti saat gambarnya bergerak ke sini, setelah yang lain dicocokkan. */
    function followed(earlier: number[], to: number) {
      const snapper = city('jalan')
      for (const by of earlier) snapper.snap(shifted(by))
      const following = vi.spyOn(Matcher.prototype, 'prices')
      snapper.snap(shifted(to), true)
      const { length } = following.mock.calls
      following.mockRestore()
      return length
    }

    it('dipakai selama masih dekat, karena jauh lebih cepat', () => {
      expect(followed([0], BLOCK / 8)).toBeGreaterThan(0)
    })

    it('tidak dipakai kalau sudah jauh, karena mengikutinya lebih lama daripada mencari dari awal', () => {
      expect(followed([0], BLOCK * 2)).toBe(0)
    })

    it('adalah rute untuk gambar yang di layar, walaupun sesudahnya posisi lain ikut dicoba', () => {
      expect(followed([0, BLOCK * 2, BLOCK * 3], BLOCK / 8)).toBeGreaterThan(0)
    })
  })

  it('melewati perbatasan petak tanpa terputus', () => {
    const snapper = city('jalan')
    snapper.addTile(TILE_X + 1, TILE_Y, cityRoads())
    const points = pointsOf(snapper.snap(drawn([path([3500, 1090], [4700, 1090])]))!.line)
    expect(points.every(([, y]) => y === BLOCK * 8.5)).toBe(true)
    expect(points.at(-1)![0]).toBeGreaterThan(TILE_UNITS + 400)
  })
})

describe.each([
  ['belasan kilometer', TILE_ZOOM],
  ['puluhan kilometer, dari petak yang lebih kasar', COARSE],
])('gambar %s', (_, zoom) => {
  const { column: firstColumn, row, at, path, pointsOf } = gridAt(zoom)
  /** Di petak yang lebih kasar satuannya empat kali lebih panjang, jadi semua jarak di sini juga. */
  const KM = 1000 / UNIT_M

  /** Jalan lurus yang melewati banyak petak, dipotong di tiap perbatasannya seperti di peta sungguhan. */
  function bigCity(lines: [number, number, number, number][]) {
    const snapper = new Snapper('sepeda', zoom)
    for (let column = 0; column < 6; column++) {
      const roads = lines.flatMap(([ax, ay, bx, by]): Road[] => {
        const [left, right] = [ax - column * TILE_UNITS, bx - column * TILE_UNITS].map(x => Math.min(Math.max(x, 0), TILE_UNITS)) as [number, number]
        const isHere = ax === bx ? Math.floor(ax / TILE_UNITS) === column : left < right
        return isHere ? [{ tags: { class: 'minor' }, points: [left, ay, right, by] }] : []
      })
      snapper.addTile(firstColumn + column, row, roads)
    }
    return snapper
  }

  const drawnAt = 2500
  /** Jalan sepanjang 12 km yang terputus sejauh 2 km, dan jalan lain yang memutari bagian yang terputus itu. */
  const brokenRoad = (start: number, detourAt: number, brokenKm = 5): [number, number, number, number][] => {
    const [deadEnd, resume, end] = [start + brokenKm * KM, start + (brokenKm + 2) * KM, start + 12 * KM]
    return [
      [start, drawnAt, deadEnd, drawnAt],
      [resume, drawnAt, end, drawnAt],
      [start, detourAt, end, detourAt],
      ...[start, resume, end].map((x): [number, number, number, number] => [x, detourAt, x, drawnAt]),
    ]
  }

  /** Garis lurus sepanjang jalan itu, bebas atau terpasang di awal jalannya. */
  const lineFrom = (start: number, isPinned: boolean) => {
    const line = { ...drawn([path([start, drawnAt], [start + 12 * KM, drawnAt])]), name: '' }
    return isPinned ? pin(line, { name: 'Stasiun', pos: toLatLon(at(start, drawnAt)) }, Infinity) : line
  }

  it.each([['bebas', false], ['terpasang di tempat mulai', true]])('gambar yang %s memutari daerah tanpa jalan daripada mentok di jalan buntu', (_, isPinned) => {
    const [start, detourAt] = [100, drawnAt - 0.7 * KM]
    const points = pointsOf(bigCity(brokenRoad(start, detourAt)).snap(lineFrom(start, isPinned))!.line)
    expect(points.at(-1)![0]).toBeGreaterThan(start + 11.5 * KM)
    expect(points.some(([x, y]) => x > start + 5 * KM && x < start + 7 * KM && y === Math.round(detourAt))).toBe(true)
  })

  it.each([['bebas', false], ['terpasang di tempat mulai', true]])('gambar yang %s tetap sampai ke ujungnya walaupun jembatannya jauh dari garisnya', (_, isPinned) => {
    // Jurang di tengah garis 12 km. Jembatannya ada di hulu, lebih dari dua kilometer dari garisnya.
    const [start, end, line, bridge] = [300, 300 + 12 * KM, 3900, 200]
    const [near, far] = [start + 4.5 * KM, start + 7.5 * KM]
    // Di kedua ujungnya ada satu blok kecil, supaya jalannya tidak buntu.
    const block = (x: number): [number, number, number, number][] => [[x - 150, line, x, line], [x - 150, line - 150, x, line - 150], [x - 150, line - 150, x - 150, line], [x, line - 150, x, line]]
    const roads: [number, number, number, number][] = [...block(start), [start, line, near, line], [near, bridge, near, line], [near, bridge, far, bridge], [far, bridge, far, line], [far, line, end - 150, line], ...block(end)]
    const drawing = { ...drawn([path([start, line], [end, line])]), name: '' }
    const place = { name: 'Stasiun', pos: toLatLon(at(start, line)) }
    const points = pointsOf(bigCity(roads).snap(isPinned ? pin(drawing, place, Infinity) : drawing)!.line)
    expect(points[0]![0]).toBeLessThan(start + KM)
    expect(points.at(-1)![0]).toBeGreaterThan(end - KM)
  })

  // Di petak yang kasar jalan buntunya sudah tidak ada.
  it.skipIf(zoom === COARSE).each([['bebas', false], ['terpasang di tempat mulai', true]])('gambar yang %s tidak berhenti di tengah jalan hanya karena sudah cukup mirip', (_, isPinned) => {
    const start = 100
    const line = lineFrom(start, isPinned)
    const upTo = bigCity([[start, drawnAt, start + 7.5 * KM, drawnAt]]).snap(line)!
    const whole = bigCity(brokenRoad(start, drawnAt - 0.4 * KM, 7.5)).snap(line)!
    expect(upTo.similarity).toBeGreaterThan(0.72)
    expect(whole.similarity).toBeGreaterThan(upTo.similarity)
    expect(pointsOf(whole.line).at(-1)![0]).toBeGreaterThan(start + 11.5 * KM)
  })

  // Dari petak yang kasar hanya jalan terdekatnya yang dicoba, supaya pencariannya tetap cepat.
  it.skipIf(zoom === COARSE)('kalau jalan terdekat dari tempat mulainya ada di seberang sungai, berangkat dari jalan di sebelahnya', () => {
    const [bridge, start, detourAt, across] = [100, 100 + 2 * KM, drawnAt - 0.4 * KM, drawnAt + 60]
    // Jalan di seberang baru bertemu jalan lainnya di jembatan, dua kilometer ke arah sebaliknya.
    const snapper = bigCity([...brokenRoad(start, detourAt), [bridge, across, start, across], [bridge, detourAt, bridge, across], [bridge, detourAt, start, detourAt]])
    const line = { ...drawn([path([start, across], [start + 12 * KM, across])]), name: '' }
    const points = pointsOf(snapper.snap(pin(line, { name: 'Dermaga', pos: toLatLon(at(start, across)) }, Infinity))!.line)
    expect(points[0]![1]).toBe(drawnAt)
    expect(Math.abs(points[0]![0] - start)).toBeLessThan(60)
    expect(points.at(-1)![0]).toBeGreaterThan(start + 11.5 * KM)
  })
})

describe('petak yang lebih kasar', () => {
  const { column, row, at, path, pointsOf } = gridAt(COARSE)
  const [left, top, right, bottom] = [6.5, 6.5, 22.5, 22.5].map(value => value * BLOCK) as [number, number, number, number]
  const SQUARE = drawn([path([left + 40, top - 30], [right + 20, top + 30], [right - 30, bottom + 40], [left - 20, bottom - 30], [left + 40, top - 30])], true)

  it('jalannya tetap di tempat yang benar, dan panjang rutenya dalam meter sungguhan', () => {
    const snap = city('sepeda', cityRoads(), COARSE).snap(SQUARE)!
    const points = pointsOf(snap.line)
    expect(points.every(([x, y]) => isStreet(x) || isStreet(y))).toBe(true)
    expect(Math.min(...points.map(([x]) => x))).toBe(left)
    expect(Math.max(...points.map(([, y]) => y))).toBe(bottom)
    expect(snap.lengthM / (64 * BLOCK * 4 * UNIT_M)).toBeCloseTo(1, 1)
    expect(snap.similarity).toBeGreaterThan(0.9)
  })

  it('jalan yang sama di petak sebelahnya tersambung', () => {
    const snapper = city('sepeda', cityRoads(), COARSE)
    snapper.addTile(column + 1, row, cityRoads())
    const points = pointsOf(snapper.snap(drawn([path([3000, 1090], [5200, 1090])]))!.line)
    expect(points.every(([, y]) => y === BLOCK * 8.5)).toBe(true)
    expect(points.at(-1)![0]).toBeGreaterThan(TILE_UNITS + 900)
  })

  it('jalan buntu tidak ikut, tapi jalan yang bersambung ke petak sebelah tetap ada', () => {
    const street = (...points: number[]): Road => ({ tags: { class: 'minor' }, points })
    const roads = [
      // Satu putaran, satu jalan sampai ke tepi petaknya, dan satu jalan buntu yang bercabang.
      street(500, 500, 2000, 500, 2000, 2000, 500, 2000, 500, 500),
      street(2000, 1000, TILE_UNITS, 1000),
      street(500, 1500, 1500, 1500),
      street(1000, 1500, 1000, 1200),
    ]
    /** Apakah jalannya ada, diperiksa di satu tempat pada tiap jalan itu. */
    const kept = (zoom: number) => {
      const { graph } = city('sepeda', roads, zoom)
      return [[1200, 500], [3000, 1000], [800, 1500], [1000, 1350]].map(([x, y]) => {
        const place = gridAt(zoom).at(x!, y!)
        return graph.headX.subarray(0, graph.arcCount).some((headX, arc) => Math.hypot(headX - place.x, graph.headY[arc]! - place.y) < 20 * graph.scale)
      })
    }
    expect(kept(TILE_ZOOM)).toEqual([true, true, true, true])
    expect(kept(COARSE)).toEqual([true, true, false, false])
  })

  it('jalan yang ditolak server dihindari sepanjang bagian yang ditolak, walaupun titiknya berjarak 250 m', () => {
    const snapper = city('sepeda', cityRoads(), COARSE)
    const street = drawn([path([700, 1090], [2700, 1090])])
    const [from, to] = [1500, 1900]
    const step = 250 / UNIT_M / 4
    snapper.avoid(path(...Array.from({ length: Math.ceil((to - from) / step) + 1 }, (_, i): [number, number] => [from + i * step, BLOCK * 8.5])))
    const points = pointsOf(snapper.snap(street)!.line)
    expect(points.some(([x, y]) => y === BLOCK * 8.5 && x > from && x < to)).toBe(false)
    expect(points.some(([, y]) => y !== BLOCK * 8.5)).toBe(true)
  })

  it('berangkat dari satu jalan saja, yang paling dekat', () => {
    const { graph } = city('sepeda', cityRoads(), COARSE)
    const [start, ...others] = new Matcher(graph).startsNear(at(BLOCK * 9, BLOCK * 8.5 + 6))
    expect(pointsOf(Float64Array.of(graph.headX[start!]!, graph.headY[start!]!))[0]![1]).toBe(BLOCK * 8.5)
    expect(others).toEqual([])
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

  it('gambar yang baru digeser ke sana tidak lagi berangkat dari tempat sebelumnya', () => {
    const snapper = city('jalan')
    snapper.snap(pinned(square(left + BLOCK, top), left + BLOCK, y))
    const points = pointsOf(snapper.snap(pinned(square(), x, y), true)!.line)
    expect(gapTo(points[0], x, y)).toBeLessThan(20)
  })

  it.each([['searah jarum jam', false], ['berlawanan arah jarum jam', true]])('gambar yang ditelusuri %s pulang tanpa putar balik', (_, isBackwards) => {
    const { strokes, ...rest } = square()
    const drawing = pinned({ ...rest, strokes: isBackwards ? [strokes[0]!.toReversed()] : strokes }, left, y)
    const points = pointsOf(city('mobil').snap(drawing)!.line).map(String)
    expect(points.at(-1)).toBe(points[0])
    expect(new Set(points).size).toBe(points.length - 1)
  })

  it('kalau tidak ada jalan pulang ke sana, rutenya tetap berangkat dari sana walaupun terbuka', () => {
    const away = left - 600
    const grid = cityRoads().flatMap(({ tags, points: [ax, ay, bx, by] }): Road[] =>
      bx! < left ? [] : [{ tags, points: [Math.max(ax!, left), ay!, bx!, by!] }])
    const oneWay: Road = { tags: { class: 'minor', oneway: 1 }, points: [away, y, left, y] }
    const points = pointsOf(city('mobil', [...grid, oneWay]).snap(pinned(square(), away, y))!.line)
    expect(gapTo(points[0], away, y)).toBeLessThan(40)
    expect(points.at(-1)![0]).toBeGreaterThanOrEqual(left)
  })

  it('rute terbuka yang mirip lebih baik daripada berputar-putar di halaman tempatnya', () => {
    const roads: Road[] = [
      { tags: { class: 'service' }, points: [1000, 1000, 940, 1000, 940, 1060, 1000, 1060, 1000, 1000] },
      // Keluarnya memutar dulu lewat utara, dan tidak ada jalan pulangnya.
      { tags: { class: 'minor', oneway: 1 }, points: [1000, 1000, 1000, 600, 2500, 600, 2500, 2500, 1000, 2500] },
    ]
    const drawing = { ...drawn([path([1000, 1000], [2500, 1000], [2500, 2500], [1000, 2500], [1000, 1000])], true), name: '' }
    const points = pointsOf(city('mobil', roads).snap(pinned(drawing, 1000, 1000))!.line)
    expect(points.at(-1)).toEqual([1000, 2500])
  })

  /** Tiga lajur parkir di tengah satu blok, dengan satu pintu searah ke jalan di sebelah kirinya. */
  const withParking = (px: number, py: number, oneway: 1 | -1): Road[] => [
    ...cityRoads(),
    ...[-20, 0, 20].map((dy): Road => ({ tags: { class: 'service' }, points: [px - 30, py + dy, px + 30, py + dy] })),
    { tags: { class: 'service' }, points: [px - 30, py - 20, px - 30, py + 20] },
    { tags: { class: 'service', oneway }, points: [px - 30, py, px - BLOCK / 2, py] },
  ]

  describe('pilihan jalan berangkatnya', () => {
    /** Letak tiap pilihan, dan apakah jalannya mendatar. */
    const startsAt = (roads: Road[], px: number, py: number, mode: Mode = 'jalan') => {
      const { graph } = city(mode, roads)
      return new Matcher(graph).startsNear(at(px, py)).map(arc => ({
        x: Math.round(graph.headX[arc]! - TILE_X * TILE_UNITS),
        y: Math.round(graph.headY[arc]! - TILE_Y * TILE_UNITS),
        isLevel: Math.abs(graph.outY[arc]!) < 0.5,
      }))
    }

    it('tiga jalan yang berbeda, bukan tiga potongan dari jalan yang sama', () => {
      const [nearest, ...others] = startsAt(cityRoads(), BLOCK * 9, BLOCK * 8.5 + 6)
      expect(nearest).toMatchObject({ y: BLOCK * 8.5, isLevel: true })
      expect(others.map(({ isLevel }) => isLevel)).toEqual([false, false])
      expect(others.map(option => option.x).sort()).toEqual([BLOCK * 8.5, BLOCK * 9.5].sort())
    })

    it('jalan lain yang jauh tidak ikut dipilih', () => {
      const street = (level: number): Road => ({ tags: { class: 'minor' }, points: [0, level, TILE_UNITS, level] })
      expect(startsAt([street(1000), street(1600)], 2000, 1005)).toMatchObject([{ y: 1000 }])
    })

    it.each([1, -1] as const)('jalan yang tidak bisa untuk pergi lalu pulang tidak ikut dipilih selama ada jalan lain di dekatnya (%s)', (oneway) => {
      const [px, py] = [left + BLOCK / 2, BLOCK * 9]
      const gaps = (mode: Mode) => startsAt(withParking(px, py, oneway), px, py, mode).map(start => Math.hypot(start.x - px, start.y - py))
      expect(Math.max(...gaps('jalan'))).toBeLessThan(35)
      expect(gaps('mobil')).toHaveLength(3)
      expect(Math.min(...gaps('mobil'))).toBeGreaterThan(60)
    })

    it('jalan pendek yang tidak tersambung ke mana-mana dilewati, walaupun jalan lainnya jauh', () => {
      const yard: Road = { tags: { class: 'service' }, points: [1000, 1500, 1100, 1500] }
      const street: Road = { tags: { class: 'minor' }, points: [0, 1000, TILE_UNITS, 1000] }
      expect(startsAt([street, yard], 1050, 1500)).toMatchObject([{ y: 1000 }])
    })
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

  describe('di tengah taman tanpa jalan', () => {
    const middle = BLOCK * 9.5
    /** Kota yang di sekeliling tempatnya kosong sampai sekian blok. */
    const cityWithPark = (blocks: number) => city('jalan', cityRoads().filter(({ points: [ax, ay, bx] }) => Math.abs((ax === bx ? ax! : ay!) - middle) >= BLOCK * blocks))
    /** Kotak yang sisi kirinya melewati taman itu. */
    const across = (blocks: number) => pinned(transform(square(middle), { pivot: at(middle, middle), dx: 0, dy: 0, angle: 0, scale: blocks / 6 }), middle, middle)

    it('berangkat dan pulang lewat jalan yang paling dekat', () => {
      const points = pointsOf(cityWithPark(2).snap(across(16))!.line)
      expect(gapTo(points[0], middle, middle)).toBeCloseTo(BLOCK * 2, -1)
      expect(points.at(-1)).toEqual(points[0])
    })

    it.each([['selama digeser, berhenti di rute pertama yang bentuknya jadi', true, 1], ['jalan di sebelahnya tidak dicoba lagi begitu bentuknya jadi', false, 2]])('%s', (_, isMoving, count) => {
      const search = vi.spyOn(Matcher.prototype, 'loop')
      const { similarity } = cityWithPark(3).snap(across(14), isMoving)!
      const found = search.mock.results.filter(({ value }) => value !== null)
      search.mockRestore()
      expect(similarity).toBeGreaterThan(RECOGNIZABLE)
      expect(similarity).toBeLessThan(0.72)
      expect(found).toHaveLength(count)
    })

    it('tetap pulang walaupun rute terbuka sedikit lebih mirip', () => {
      const snap = cityWithPark(2).snap(across(5))!
      const points = pointsOf(snap.line)
      expect(snap.similarity).toBeLessThan(RECOGNIZABLE)
      expect(points.at(-1)).toEqual(points[0])
    })
  })

  it.each([['keluar', 1], ['masuk', -1]] as const)('kalau pintu tempat parkirnya hanya untuk %s, kendaraan berangkat dari jalan di luarnya', (_, oneway) => {
    const [px, py] = [left + BLOCK / 2, BLOCK * 9]
    const startOf = (mode: Mode) => {
      const snap = city(mode, withParking(px, py, oneway)).snap(pinned(square(), px, py))!
      const points = pointsOf(snap.line)
      expect(points.at(-1)).toEqual(points[0])
      expect(snap.similarity).toBeGreaterThan(0.7)
      return gapTo(points[0], px, py)
    }
    expect(startOf('jalan')).toBeLessThan(35)
    expect(startOf('sepeda')).toBeGreaterThan(60)
  })
})
