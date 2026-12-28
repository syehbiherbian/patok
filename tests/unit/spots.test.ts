import { describe, expect, it } from 'vitest'
import type { Drawing, Move } from '~/lib/sketch/drawing'
import type { Point } from '~/lib/sketch/plane'
import type { Road } from '~/lib/sketch/roads'
import { boxOf, NO_MOVE, transform, transformPoint } from '~/lib/sketch/drawing'
import { TILE_UNITS } from '~/lib/sketch/plane'
import { RoadGraph } from '~/lib/sketch/road-graph'
import { similarity } from '~/lib/sketch/similarity'
import { fitMoves, RoadField, searchArea } from '~/lib/sketch/spots'

const [X, Y] = [1500, 1500]
const SIZE = 1000
const DEGREE = Math.PI / 180

const square = (x: number, y: number, size: number, angle = 0): Point[] => [[-1, -1], [1, -1], [1, 1], [-1, 1], [-1, -1]].map(([i, j]) => ({
  x: x + (i! * Math.cos(angle) - j! * Math.sin(angle)) * size / 2,
  y: y + (i! * Math.sin(angle) + j! * Math.cos(angle)) * size / 2,
}))
const DRAWING: Drawing = { strokes: [square(X, Y, SIZE)], isLoop: true, name: '' }

/** Satu-satunya jalan yang ada berbentuk kotak ini. */
function ringAt(ring: Point[]) {
  const graph = new RoadGraph('jalan')
  const road: Road = { tags: { class: 'minor' }, points: ring.flatMap(({ x, y }) => [x, y]) }
  graph.addTile(0, 0, [road])
  return new RoadField(graph, { left: 0, top: 0, right: 3000, bottom: 3000 }, SIZE)
}

describe('mencari posisi yang pas', () => {
  it('menemukan jalan berbentuk sama di sebelah gambarnya', () => {
    const [best] = ringAt(square(X + 260, Y - 180, SIZE)).best(DRAWING, 400, 3)
    expect(best!.move.angle).toBe(0)
    expect(best!.move.scale).toBe(1)
    expect(Math.abs(best!.move.dx - 260)).toBeLessThan(25)
    expect(Math.abs(best!.move.dy + 180)).toBeLessThan(25)
  })

  it('memutar gambarnya kalau jalannya miring', () => {
    const [best] = ringAt(square(X, Y, SIZE, 10 * DEGREE)).best(DRAWING, 200, 3)
    expect(best!.move.angle).toBeCloseTo(10 * DEGREE)
  })

  it('membesarkan gambarnya kalau jalannya lebih lebar', () => {
    const [best] = ringAt(square(X, Y, SIZE * 1.18)).best(DRAWING, 200, 3)
    expect(best!.move.scale).toBe(1.18)
  })

  it('menawarkan posisi yang benar-benar berbeda, tidak lebih jauh dari batasnya', () => {
    const options = ringAt(square(X, Y, SIZE)).best(DRAWING, 300, 8)
    expect(options).toHaveLength(8)
    options.forEach(({ move }, i) => {
      expect(Math.max(Math.abs(move.dx), Math.abs(move.dy))).toBeLessThanOrEqual(300)
      for (const { move: other } of options.slice(i + 1)) expect(Math.hypot(move.dx - other.dx, move.dy - other.dy)).toBeGreaterThan(SIZE * 0.1)
    })
    expect(options.map(option => option.gap)).toEqual(options.map(option => option.gap).sort((a, b) => a - b))
  })

  it.each([
    ['mendatar', (along: number, across: number) => [along, across]],
    ['tegak', (along: number, across: number) => [across, along]],
  ])('garis %s tidak dianggap cocok dengan jalan yang melintang', (_, place) => {
    const road = (...ends: number[][]): Road => ({ tags: { class: 'minor' }, points: ends.flat() })
    const rungs = Array.from({ length: 40 }, (_, i) => road(place(40 * i + 700, 900), place(40 * i + 700, 1300)))
    const graph = new RoadGraph('jalan')
    graph.addTile(0, 0, [...rungs, road(place(600, 2000), place(2400, 2000))])
    const line: Drawing = { strokes: [[place(1000, 1550), place(2000, 1550)].map(([x, y]) => ({ x: x!, y: y! }))], isLoop: false, name: '' }
    const [best] = new RoadField(graph, { left: 0, top: 0, right: 3000, bottom: 3000 }, SIZE).best(line, 500, 1)
    expect(Math.max(best!.move.dx, best!.move.dy)).toBeGreaterThan(350)
  })

  it('tidak mengecilkan gambar kalau semua posisi sama buruknya', () => {
    const [best] = ringAt([{ x: 2990, y: 2980 }, { x: 2990, y: 2990 }]).best(DRAWING, 100, 1)
    expect(best!.move.scale).toBeGreaterThanOrEqual(1)
  })
})

describe('mencari posisi yang melewati tempat mulai', () => {
  /** Jarak terdekat dari titik ini ke garis gambarnya di posisi itu. */
  const gapTo = (move: Move, { x, y }: Point) => Math.min(...transform(DRAWING, move).strokes[0]!.slice(1).map((b, i) => {
    const a = transform(DRAWING, move).strokes[0]![i]!
    const share = Math.min(1, Math.max(0, ((x - a.x) * (b.x - a.x) + (y - a.y) * (b.y - a.y)) / ((b.x - a.x) ** 2 + (b.y - a.y) ** 2)))
    return Math.hypot(a.x + (b.x - a.x) * share - x, a.y + (b.y - a.y) * share - y)
  }))
  const RING = { x: X + 260, y: Y - 180 }
  const onRing = { x: RING.x - SIZE / 2, y: RING.y + 90 }

  it('garis tertutup boleh melewatinya di bagian mana pun', () => {
    const options = ringAt(square(RING.x, RING.y, SIZE)).through(DRAWING, [onRing], 900, 6)
    expect(options.length).toBeGreaterThan(3)
    const { move } = options[0]!
    expect(move.angle).toBeCloseTo(0)
    expect(move.scale).toBe(1)
    expect(Math.hypot(move.dx - 260, move.dy + 180)).toBeLessThan(40)
    for (const option of options) expect(gapTo(option.move, onRing)).toBeLessThan(2)
  })

  it('garis terbuka selalu mulai dari sana, jadi hanya diputar dan diubah ukurannya', () => {
    const start = { x: 700, y: 1900 }
    const along = (length: number) => ({ x: start.x + Math.cos(-10 * DEGREE) * length, y: start.y + Math.sin(-10 * DEGREE) * length })
    const graph = new RoadGraph('jalan')
    graph.addTile(0, 0, [{ tags: { class: 'minor' }, points: [start.x, start.y, along(2000).x, along(2000).y] }])
    const line: Drawing = { strokes: [[{ x: 1000, y: 1500 }, { x: 2000, y: 1500 }]], isLoop: false, name: '' }
    const options = new RoadField(graph, { left: 0, top: 0, right: 3000, bottom: 3000 }, SIZE).through(line, [start], 900, 5)
    expect(options[0]!.move.angle).toBeCloseTo(-10 * DEGREE)
    for (const { move } of options) {
      const first = transformPoint(line.strokes[0]![0]!, move)
      expect(Math.hypot(first.x - start.x, first.y - start.y)).toBeLessThan(1)
    }
  })

  it('memilih tempat berangkat yang paling cocok dengan bentuknya', () => {
    const elsewhere = { x: RING.x - SIZE / 2 - 90, y: RING.y + 90 }
    const [best] = ringAt(square(RING.x, RING.y, SIZE)).through(DRAWING, [elsewhere, onRing], 900, 1)
    expect(gapTo(best!.move, onRing)).toBeLessThan(2)
    expect(best!.start).toEqual(onRing)
  })

  it('tidak lebih jauh dari batasnya, dan kosong kalau semuanya di luar batas', () => {
    const field = ringAt(square(RING.x, RING.y, SIZE))
    for (const { move } of field.through(DRAWING, [onRing], 350, 9)) expect(Math.hypot(move.dx, move.dy)).toBeLessThanOrEqual(350)
    expect(field.through(DRAWING, [{ x: 2900, y: 2900 }], 200, 5)).toEqual([])
  })
})

describe('daerah pencarian', () => {
  const boxOfSize = (size: number) => ({ left: 10_000, top: 20_000, right: 10_000 + size, bottom: 20_000 + size / 2 })

  it('sejauh yang diminta selama petaknya cukup', () => {
    const { area, reach, size, tiles } = searchArea(boxOfSize(4000), 0.4, 500, 90)!
    expect([size, reach]).toEqual([4000, 1600])
    expect(area).toEqual({ left: 7500, top: 17_500, right: 16_500, bottom: 24_500 })
    expect(tiles).toHaveLength(4 * 2)
  })

  it('menyempit untuk gambar besar, tapi gambarnya selalu termuat', () => {
    const size = 6 * TILE_UNITS
    const box = boxOfSize(size)
    const { area, reach, tiles } = searchArea(box, 0.45, 500, 90)!
    expect(tiles.length).toBeLessThanOrEqual(90)
    expect(reach).toBeLessThan(0.45 * size)
    expect(reach).toBeGreaterThanOrEqual(0.1 * size)
    expect(area.left).toBeLessThanOrEqual(box.left - reach - 500)
    expect(area.right).toBeGreaterThanOrEqual(box.right + reach + 500)
  })

  it('tidak ada kalau gambarnya sendiri sudah terlalu besar', () => {
    expect(searchArea(boxOfSize(14 * TILE_UNITS), 0.45, 500, 90)).toBeNull()
  })
})

describe('mencoba posisi satu per satu', () => {
  const moves = Array.from({ length: 9 }, (_, i): { move: Move } => ({ move: { ...NO_MOVE, pivot: { x: 0, y: 0 }, dx: i } }))
  const snapOf = (similarity: number) => ({ line: new Float64Array(), lengthM: 1000, similarity })
  const never = () => false

  it('menawarkan lima yang paling mirip, dan melewati yang tidak ada jalannya', async () => {
    const spots = await fitMoves(moves, ({ move: { dx } }) => dx === 4 ? null : snapOf([0.5, 0.9, 0.6, 0.7, 1, 0.4, 0.8, 0.3, 0.65][dx]!), never)
    expect(spots!.map(({ move }) => move.dx)).toEqual([1, 6, 3, 8, 2])
    expect(spots![0]!.snap.similarity).toBe(0.9)
  })

  it('berhenti begitu ada pesan yang lebih baru', async () => {
    let tries = 0
    const spots = await fitMoves(moves, () => {
      tries++
      return snapOf(0.8)
    }, () => tries === 3)
    expect(spots).toBeNull()
    expect(tries).toBe(3)
  })

  it('di HP yang lambat berhenti dengan yang sudah ada, tapi tidak pernah dengan tangan kosong', async () => {
    const slow = async (fits: (dx: number) => boolean) => {
      let seconds = 0
      const spots = await fitMoves(moves, ({ move: { dx } }) => {
        seconds += 2.5
        return fits(dx) ? snapOf(0.8) : null
      }, never, () => seconds * 1000)
      return { seconds, found: spots!.map(({ move }) => move.dx) }
    }
    expect(await slow(() => true)).toEqual({ seconds: 7.5, found: [0, 1, 2] })
    expect(await slow(dx => dx === 5)).toEqual({ seconds: 15, found: [5] })
  })
})

describe('kemiripan', () => {
  const line = (points: Point[]) => Float64Array.from(points.flatMap(({ x, y }) => [x, y]))
  const { strokes } = DRAWING

  it('rute yang persis sama nilainya penuh', () => {
    expect(similarity(line(strokes[0]!), strokes)).toBeCloseTo(1, 5)
  })

  it('makin melenceng makin rendah', () => {
    const near = similarity(line(square(X + 30, Y, SIZE)), strokes)
    const far = similarity(line(square(X + 120, Y, SIZE)), strokes)
    expect(near).toBeGreaterThan(0.8)
    expect(far).toBeLessThan(near)
  })

  it('bagian gambar yang tidak dilewati menurunkannya', () => {
    expect(similarity(line(strokes[0]!.slice(0, 3)), strokes)).toBeLessThan(0.5)
  })

  it('jalan memutar yang jauh dari gambar juga menurunkannya', () => {
    const detour = [...strokes[0]!, { x: X + 2500, y: Y - 500 }, strokes[0]![0]!]
    expect(similarity(line(detour), strokes)).toBeLessThan(0.3)
  })

  it('tidak bergantung pada ukuran gambarnya', () => {
    const bigger = { pivot: { x: 0, y: 0 }, dx: 0, dy: 0, angle: 0, scale: 7 }
    const route = square(X + 60, Y + 20, SIZE)
    const scaled = transform({ strokes: [route], isLoop: true, name: '' }, bigger).strokes[0]!
    expect(similarity(line(scaled), transform(DRAWING, bigger).strokes)).toBeCloseTo(similarity(line(route), strokes), 6)
  })

  it('gambar berupa satu titik tidak bisa dinilai', () => {
    expect(similarity(line(strokes[0]!), [[{ x: 5, y: 5 }, { x: 5, y: 5 }]])).toBe(0)
  })
})

it('kotak uji memang sebesar yang ditulis', () => {
  expect(boxOf(DRAWING.strokes)).toEqual({ left: 1000, top: 1000, right: 2000, bottom: 2000 })
})
