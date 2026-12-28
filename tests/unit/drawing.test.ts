import { describe, expect, it } from 'vitest'
import type { Drawing } from '~/lib/sketch/drawing'
import type { Point } from '~/lib/sketch/plane'
import { addStroke, boxOf, closeLoop, NO_DRAWING, simplify, transform } from '~/lib/sketch/drawing'

const line = (...pairs: [number, number][]): Point[] => pairs.map(([x, y]) => ({ x, y }))
const drawing = (...strokes: Point[][]): Drawing => ({ strokes, isLoop: false, name: '' })
const pairs = (points: Point[]) => points.map(({ x, y }) => [Math.round(x), Math.round(y)])
const SQUARE: Drawing = { strokes: [line([0, 0], [100, 0], [100, 100], [0, 100], [0, 0])], isLoop: true, name: 'Kotak' }

describe('menambah goresan', () => {
  it('menerima goresan pertama apa adanya', () => {
    expect(addStroke(NO_DRAWING, line([0, 0], [10, 0]), 5).strokes).toEqual([line([0, 0], [10, 0])])
  })

  it('meneruskan garis kalau mulai di ujungnya', () => {
    const { strokes } = addStroke(drawing(line([0, 0], [100, 0])), line([102, 1], [200, 50]), 5)
    expect(strokes).toEqual([line([0, 0], [100, 0], [200, 50])])
  })

  it('meneruskan dari awal garis dengan membalik arahnya', () => {
    const { strokes } = addStroke(drawing(line([0, 0], [100, 0])), line([1, 0], [-50, 50]), 5)
    expect(strokes).toEqual([line([100, 0], [0, 0], [-50, 50])])
  })

  it('membalik goresan yang digambar menuju ujung garis', () => {
    const { strokes } = addStroke(drawing(line([0, 0], [100, 0])), line([200, 50], [101, 0]), 5)
    expect(strokes).toEqual([line([0, 0], [100, 0], [200, 50])])
  })

  it('menyambung goresan yang terpisah lewat jarak terpendek', () => {
    const { strokes, isLoop } = addStroke(drawing(line([0, 0], [100, 0])), line([300, 0], [150, 0]), 5)
    expect(strokes).toEqual([line([0, 0], [100, 0]), line([150, 0], [300, 0])])
    expect(isLoop).toBe(false)
  })

  it('mengabaikan satu titik', () => {
    const before = drawing(line([0, 0], [100, 0]))
    expect(addStroke(before, line([50, 50]), 5)).toBe(before)
  })
})

describe('memperbaiki sebagian garis', () => {
  it('mengganti bagian yang ditindih di garis terbuka', () => {
    const before = drawing(line([0, 0], [100, 0], [200, 0]))
    const { strokes } = addStroke(before, line([50, 2], [100, 40], [150, 2]), 5)
    expect(pairs(strokes[0]!)).toEqual([[0, 0], [50, 0], [50, 2], [100, 40], [150, 2], [150, 0], [200, 0]])
  })

  it('tetap benar kalau digambar berlawanan arah', () => {
    const before = drawing(line([0, 0], [100, 0], [200, 0]))
    const { strokes } = addStroke(before, line([150, 2], [100, 40], [50, 2]), 5)
    expect(pairs(strokes[0]!)).toEqual([[0, 0], [50, 0], [50, 2], [100, 40], [150, 2], [150, 0], [200, 0]])
  })

  it('mengganti sisi yang lebih dekat di garis tertutup, dan tetap tertutup', () => {
    const fixed = addStroke(SQUARE, line([100, 20], [140, 50], [100, 80]), 5)
    expect(fixed.isLoop).toBe(true)
    expect(boxOf(fixed.strokes)).toEqual({ left: 0, top: 0, right: 140, bottom: 100 })
    expect(fixed.strokes[0]![0]).toEqual(fixed.strokes[0]!.at(-1))
  })

  it('bisa mengganti bagian yang melewati titik awal garis tertutup', () => {
    const fixed = addStroke(SQUARE, line([0, 30], [-40, -40], [30, 0]), 5)
    expect(boxOf(fixed.strokes)).toEqual({ left: -40, top: -40, right: 100, bottom: 100 })
    expect(pairs(fixed.strokes[0]!)).not.toContainEqual([0, 0])
    expect(fixed.strokes[0]![0]).toEqual(fixed.strokes[0]!.at(-1))
  })

  it('menambah goresan biasa kalau hanya satu ujungnya yang menyentuh garis', () => {
    expect(addStroke(SQUARE, line([100, 50], [200, 50]), 5).strokes).toHaveLength(2)
  })
})

describe('menutup gambar', () => {
  const almost = drawing(line([0, 0], [100, 0], [100, 100], [4, 3]))

  it('menutup garis yang ujungnya kembali ke awal', () => {
    const { strokes, isLoop } = closeLoop(almost, 10)
    expect(isLoop).toBe(true)
    expect(strokes[0]!.at(-1)).toEqual({ x: 0, y: 0 })
  })

  it('membiarkan garis yang ujungnya masih jauh', () => {
    expect(closeLoop(almost, 3)).toBe(almost)
  })

  it('membiarkan coretan pendek yang ujungnya memang berdekatan', () => {
    const short = drawing(line([0, 0], [8, 0], [4, 3]))
    expect(closeLoop(short, 10)).toBe(short)
  })
})

describe('merapikan garis', () => {
  it('membuang titik yang segaris dan mempertahankan sudutnya', () => {
    expect(simplify(line([0, 0], [10, 0.2], [20, 0], [20, 10], [20, 20]), 1)).toEqual(line([0, 0], [20, 0], [20, 20]))
  })

  it('tidak meratakan garis yang tertutup', () => {
    expect(simplify(SQUARE.strokes[0]!, 1)).toEqual(SQUARE.strokes[0])
  })
})

describe('menggeser gambar', () => {
  it('memutar dan memperbesar dari titik poros, lalu menggesernya', () => {
    const { strokes } = transform(drawing(line([0, 0], [10, 0])), { pivot: { x: 0, y: 0 }, dx: 5, dy: 0, angle: Math.PI / 2, scale: 2 })
    expect(pairs(strokes[0]!)).toEqual([[5, 0], [5, 20]])
  })
})
