import { describe, expect, it } from 'vitest'
import type { Drawing, StartPlace } from '~/lib/sketch/drawing'
import type { Point } from '~/lib/sketch/plane'
import { addStroke, boxOf, closeLoop, moveByHand, NO_DRAWING, NO_MOVE, pin, simplify, tieEnds, transform, unpin } from '~/lib/sketch/drawing'
import { toLatLon } from '~/lib/sketch/plane'

const line = (...pairs: [number, number][]): Point[] => pairs.map(([x, y]) => ({ x, y }))
const drawing = (...strokes: Point[][]): Drawing => ({ strokes, isLoop: false, name: '' })
// Ditambah nol supaya -0 jadi 0.
const pairs = (points: Point[]) => points.map(({ x, y }) => [Math.round(x) + 0, Math.round(y) + 0])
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

describe('berangkat dari tempat yang dipilih', () => {
  const placeAt = (x: number, y: number): StartPlace => ({ name: 'Monas', pos: toLatLon({ x, y }) })
  /** Pembulatan bolak-balik ke koordinat bumi jauh lebih kecil dari satu satuan. */
  const isAt = (point: Point, x: number, y: number) => expect(Math.hypot(point.x - x, point.y - y)).toBeLessThan(0.01)

  it('gambar tertutup digeser sependek mungkin, lalu mulai dan pulang di tempat itu', () => {
    const place = placeAt(130, 50)
    const { strokes, isLoop, name, start } = pin(SQUARE, place, 40)
    expect({ isLoop, name, start }).toEqual({ isLoop: true, name: 'Kotak', start: place })
    expect(boxOf(strokes).left).toBeCloseTo(30)
    expect(boxOf(strokes).top).toBeCloseTo(0)
    isAt(strokes[0]![0]!, 130, 50)
    isAt(strokes[0]!.at(-1)!, 130, 50)
    expect(pairs(strokes[0]!)).toEqual([[130, 50], [130, 100], [30, 100], [30, 0], [130, 0], [130, 50]])
  })

  it('gambar terbuka digeser utuh sampai ujungnya di tempat itu', () => {
    const { strokes } = pin(drawing(line([0, 0], [100, 0]), line([100, 50], [0, 50])), placeAt(-20, 10), 30)
    expect(strokes.map(pairs)).toEqual([[[-20, 10], [80, 10]], [[80, 60], [-20, 60]]])
  })

  it('arahnya dibalik kalau yang ada di tempat itu ujung akhirnya', () => {
    const { strokes } = pin(drawing(line([0, 0], [100, 0]), line([100, 50], [200, 50])), placeAt(200, 50), 5)
    expect(strokes.map(pairs)).toEqual([[[200, 50], [100, 50]], [[100, 0], [0, 0]]])
  })

  it('tulisan yang ditaruh tidak pernah dibaca terbalik', () => {
    const text = { ...drawing(line([0, 0], [100, 0])), name: 'HALO' }
    expect(pin(text, placeAt(120, 0), Infinity).strokes.map(pairs)).toEqual([[[120, 0], [220, 0]]])
  })

  it('tidak terpasang kalau terlalu jauh, dan yang tadinya terpasang dilepas', () => {
    const place = placeAt(130, 50)
    const loose = pin(SQUARE, place, 20)
    expect(loose.start).toBeUndefined()
    expect(loose.strokes).toBe(SQUARE.strokes)
    const moved = transform(pin(SQUARE, place, 40), { pivot: { x: 0, y: 0 }, dx: 300, dy: 0, angle: 0, scale: 1 })
    expect(pin(moved, place, 1).start).toBeUndefined()
    expect(unpin(pin(SQUARE, place, 40)).start).toBeUndefined()
    expect(unpin(SQUARE)).toBe(SQUARE)
  })

  it('bisa dipasang lewat titik di jalan, bukan tepat di tempatnya', () => {
    const place = placeAt(130, 50)
    const { strokes, start } = pin(SQUARE, place, 1, { x: 100, y: 30 })
    expect(start).toBe(place)
    isAt(strokes[0]![0]!, 100, 30)
    expect(boxOf(strokes)).toEqual(boxOf(SQUARE.strokes))
  })

  it('gambar kosong tetap kosong', () => {
    expect(pin(NO_DRAWING, placeAt(0, 0), Infinity)).toBe(NO_DRAWING)
  })

  it.each<[string, Point[]]>([
    ['terpisah', line([-20, 30], [-60, 30])],
    ['ditarik dari tempat mulainya', line([2, 0], [-60, 0])],
  ])('goresan yang %s ditambahkan di ujung, supaya tempat mulainya tidak berubah', (_, stroke) => {
    const pinned = pin(drawing(line([0, 0], [100, 0])), placeAt(0, 0), 1)
    expect(pairs(addStroke(unpin(pinned), stroke, 5).strokes[0]!)[0]).toEqual([100, 0])
    expect(addStroke(pinned, stroke, 5).strokes.map(pairs)).toEqual([[[0, 0], [100, 0]], pairs(stroke)])
  })

  it('setelah garisnya diperbaiki harus dipasang lagi, karena titik pertamanya bisa berganti', () => {
    const fixed = addStroke(pin(SQUARE, placeAt(100, 50), 1), line([100, 20], [140, 50], [100, 80]), 5)
    expect(fixed.strokes).toHaveLength(1)
    expect(fixed.start).toBeUndefined()
  })

  describe('goresan jari', () => {
    const isNear = ({ x, y }: Point) => Math.hypot(x, y) <= 20
    const tie = (...points: [number, number][]) => pairs(tieEnds(line(...points), { x: 0, y: 0 }, isNear))

    it('yang mulai di sekitar tempatnya berangkat tepat dari sana', () => {
      expect(tie([10, 5], [15, 5], [40, 5], [80, 5])).toEqual([[0, 0], [40, 5], [80, 5]])
    })

    it('yang kembali ke sekitar tempatnya juga berakhir tepat di sana', () => {
      expect(tie([10, 5], [40, 5], [80, 60], [40, 40], [12, 12], [9, 9])).toEqual([[0, 0], [40, 5], [80, 60], [40, 40], [0, 0]])
    })

    it('yang hanya lewat tidak ditarik ke sana', () => {
      expect(tie([-60, 5], [0, 5], [60, 5])).toEqual([[-60, 5], [0, 5], [60, 5]])
    })

    it('yang belum keluar dari sekitar tempatnya masih berupa satu titik', () => {
      expect(tie([1, 1], [5, 5], [9, 9])).toEqual([[0, 0]])
    })
  })
})

describe('jarak yang diminta', () => {
  const asked: Drawing = { ...SQUARE, km: 20 }
  const move = { ...NO_MOVE, pivot: { x: 50, y: 50 } }

  it('tetap berlaku di mana pun gambarnya ditaruh', () => {
    const moved = moveByHand(asked, { ...move, dx: 300, angle: 1 })
    expect(moved.km).toBe(20)
    expect(moved.strokes).toEqual(transform(SQUARE, { ...move, dx: 300, angle: 1 }).strokes)
  })

  it('dilepas kalau ukurannya diubah sendiri, bukan kalau hanya sedikit berubah saat diputar', () => {
    expect(moveByHand(asked, { ...move, scale: 1.05, angle: 1 }).km).toBe(20)
    expect(moveByHand(asked, { ...move, scale: 1.2 }).km).toBeUndefined()
    expect(moveByHand(asked, { ...move, scale: 0.8 }).km).toBeUndefined()
    expect(boxOf(moveByHand(asked, { ...move, scale: 1.2 }).strokes).right).toBeCloseTo(110)
  })

  it('dilepas kalau garisnya digambar ulang atau disambung', () => {
    expect(addStroke(asked, line([100, 20], [140, 50], [100, 80]), 5).km).toBeUndefined()
    expect(addStroke({ ...drawing(line([0, 0], [100, 0])), km: 20 }, line([100, 0], [200, 50]), 5).km).toBeUndefined()
  })
})
