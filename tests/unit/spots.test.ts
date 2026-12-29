import { describe, expect, it } from 'vitest'
import type { Drawing, Move, Placement } from '~/lib/sketch/drawing'
import type { Point } from '~/lib/sketch/plane'
import { boxOf, NO_MOVE, transform, transformPoint } from '~/lib/sketch/drawing'
import { similarity } from '~/lib/sketch/similarity'
import { fitMoves, RoadField } from '~/lib/sketch/spots'

const [X, Y] = [1500, 1500]
const SIZE = 1000
const DEGREE = Math.PI / 180

const square = (x: number, y: number, size: number, angle = 0): Point[] => [[-1, -1], [1, -1], [1, 1], [-1, 1], [-1, -1]].map(([i, j]) => ({
  x: x + (i! * Math.cos(angle) - j! * Math.sin(angle)) * size / 2,
  y: y + (i! * Math.sin(angle) + j! * Math.cos(angle)) * size / 2,
}))
const DRAWING: Drawing = { strokes: [square(X, Y, SIZE)], isLoop: true, name: '' }

const AREA = { left: 0, top: 0, right: 3000, bottom: 3000 }
/** Satu-satunya jalan yang ada berbentuk kotak ini. */
const ringAt = (ring: Point[]) => new RoadField([ring.flatMap(({ x, y }) => [x, y])], AREA, SIZE)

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
    const rungs = Array.from({ length: 40 }, (_, i) => [place(40 * i + 700, 900), place(40 * i + 700, 1300)].flat())
    const roads = [...rungs, [place(600, 2000), place(2400, 2000)].flat()]
    const line: Drawing = { strokes: [[place(1000, 1550), place(2000, 1550)].map(([x, y]) => ({ x: x!, y: y! }))], isLoop: false, name: '' }
    const [best] = new RoadField(roads, AREA, SIZE).best(line, 500, 1)
    expect(Math.max(best!.move.dx, best!.move.dy)).toBeGreaterThan(350)
  })

  it('tidak mengecilkan gambar kalau semua posisi sama buruknya', () => {
    const [best] = ringAt([{ x: 2990, y: 2980 }, { x: 2990, y: 2990 }]).best(DRAWING, 100, 1)
    expect(best!.move.scale).toBeGreaterThanOrEqual(1)
  })
})

it('jarak ke jalan juga bisa dinilai untuk posisi yang sekarang', () => {
  const near = ringAt(square(X + 10, Y, SIZE))
  const far = ringAt(square(X + 500, Y + 500, SIZE))
  expect(near.gapOf(DRAWING)).toBeLessThan(far.gapOf(DRAWING) / 3)
  const [best] = near.best(DRAWING, 0, 1, [1])
  expect(near.gapOf(DRAWING)).toBeGreaterThanOrEqual(best!.gap)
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
    const options = ringAt(square(RING.x, RING.y, SIZE)).through(DRAWING, [onRing], 6)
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
    const road = [start.x, start.y, along(2000).x, along(2000).y]
    const line: Drawing = { strokes: [[{ x: 1000, y: 1500 }, { x: 2000, y: 1500 }]], isLoop: false, name: '' }
    const options = new RoadField([road], AREA, SIZE).through(line, [start], 5)
    expect(options[0]!.move.angle).toBeCloseTo(-10 * DEGREE)
    for (const { move } of options) {
      const first = transformPoint(line.strokes[0]![0]!, move)
      expect(Math.hypot(first.x - start.x, first.y - start.y)).toBeLessThan(1)
    }
  })

  it('memilih tempat berangkat yang paling cocok dengan bentuknya', () => {
    const elsewhere = { x: RING.x - SIZE / 2 - 90, y: RING.y + 90 }
    const [best] = ringAt(square(RING.x, RING.y, SIZE)).through(DRAWING, [elsewhere, onRing], 1)
    expect(gapTo(best!.move, onRing)).toBeLessThan(2)
    expect(best!.start).toEqual(onRing)
  })

  it('gambar tertutup boleh berada di sisi mana pun dari tempat mulainya', () => {
    // Jalannya ada di sebelah kanan tempat mulainya, sedangkan gambarnya sekarang di sebelah kiri.
    const start = { x: X, y: Y }
    const [left, right] = [square(X - SIZE / 2, Y, SIZE), square(X + SIZE / 2, Y, SIZE)]
    const [best] = ringAt(right).through({ ...DRAWING, strokes: [left] }, [start], 1)
    expect(best!.move.dx).toBeGreaterThan(SIZE * 0.95)
  })
})

describe('ukuran yang sudah ditentukan', () => {
  it('posisinya hanya dicari untuk ukuran itu', () => {
    const wide = ringAt(square(X, Y, SIZE * 1.18))
    for (const options of [wide.best(DRAWING, 200, 9, [0.9]), wide.through(DRAWING, [{ x: X + SIZE * 0.59, y: Y }], 9, [0.9])]) {
      expect(new Set(options.map(({ move }) => move.scale))).toEqual(new Set([0.9]))
    }
  })
})

describe('mencoba posisi satu per satu', () => {
  const moves = Array.from({ length: 9 }, (_, i): Placement => ({ move: { ...NO_MOVE, pivot: { x: 0, y: 0 }, dx: i } }))
  const snapOf = (similarity: number, lengthM = 1000) => ({ line: new Float64Array(), lengthM, similarity })
  const isStopped = () => false
  const dxOf = (spots: Placement[] | null) => spots!.map(({ move }) => move.dx)

  it('menawarkan lima yang paling mirip, dan melewati yang tidak ada jalannya', async () => {
    const fit = async (place: Placement) => place.move.dx === 4 ? null : { ...place, snap: snapOf([0.5, 0.9, 0.6, 0.7, 1, 0.4, 0.8, 0.3, 0.65][place.move.dx]!) }
    const spots = await fitMoves(moves, { fit, isStopped })
    expect(dxOf(spots)).toEqual([1, 6, 3, 8, 2])
    expect(spots![0]!.snap.similarity).toBe(0.9)
  })

  it('kalau jaraknya diminta, yang meleset jauh tidak ditawarkan walaupun lebih mirip', async () => {
    const lengths = [100, 80, 103, 125]
    const fit = async (place: Placement) => ({ ...place, snap: snapOf([0.7, 0.9, 0.8, 0.95][place.move.dx]!, lengths[place.move.dx]! * 1000) })
    expect(dxOf(await fitMoves(moves.slice(0, 4), { fit, isStopped, km: 100 }))).toEqual([2, 0])
    expect(dxOf(await fitMoves(moves.slice(0, 4), { fit, isStopped }))).toEqual([3, 1, 2, 0])
    // Kalau semuanya meleset, yang terbaik tetap ditawarkan.
    expect(dxOf(await fitMoves(moves.slice(0, 4), { fit, isStopped, km: 150 }))).toEqual([3])
  })

  it('posisi berikutnya boleh bergantung pada hasil posisi sebelumnya', async () => {
    const found: number[] = []
    const fit = async (place: Placement) => {
      found.push(place.move.dx)
      return { ...place, snap: snapOf(0.8) }
    }
    await fitMoves((function* () {
      yield moves[1]!
      yield moves[found.length + 1]!
    })(), { fit, isStopped })
    expect(found).toEqual([1, 2])
  })

  it('berhenti begitu ada pesan yang lebih baru', async () => {
    let tries = 0
    const fit = async (place: Placement) => {
      tries++
      return { ...place, snap: snapOf(0.8) }
    }
    expect(await fitMoves(moves, { fit, isStopped: () => tries === 3 })).toBeNull()
    expect(tries).toBe(3)
  })

  it('di HP yang lambat berhenti dengan yang sudah ada, tapi tidak pernah dengan tangan kosong', async () => {
    const slow = async (fits: (dx: number) => boolean) => {
      let seconds = 0
      const fit = async (place: Placement) => {
        seconds += 2.5
        return fits(place.move.dx) ? { ...place, snap: snapOf(0.8) } : null
      }
      const spots = await fitMoves(moves, { fit, isStopped, enoughMs: 6000, now: () => seconds * 1000 })
      return { seconds, found: dxOf(spots) }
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
