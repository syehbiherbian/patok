import { describe, expect, it, vi } from 'vitest'
import { nextTick, ref } from 'vue'
import type { SnapAnswer, SnapAsk, Spot, SpotsAnswer, SpotsAsk } from '~/lib/sketch/client'
import type { Drawing, StartPlace } from '~/lib/sketch/drawing'
import type { Mode } from '~/lib/types'
import { createBoard } from '~/lib/sketch/board'
import { createSketchClient } from '~/lib/sketch/client'
import { NO_MOVE, pin } from '~/lib/sketch/drawing'
import { toLatLon } from '~/lib/sketch/plane'

const drawing = (name: string, x = 0): Drawing => ({ strokes: [[{ x, y: 0 }, { x: x + 100, y: 0 }]], isLoop: false, name })
const [ONE, TWO, THREE] = [drawing('satu'), drawing('dua'), drawing('tiga')]
const found = (similarity: number, x = 0): SnapAnswer & { ok: true } => ({ ok: true, line: Float64Array.of(x, 0, x + 100, 0), lengthM: 1000, similarity })
const spot = (dx: number, similarity: number): Spot => ({ move: { ...NO_MOVE, pivot: { x: 0, y: 0 }, dx }, snap: found(similarity, dx) })

/** Papan dengan mesin tiruan yang baru menjawab saat disuruh. */
function open(initial: Mode | null = 'jalan') {
  const mode = ref<Mode | null>(initial)
  const snaps: { ask: SnapAsk, answer: (answer: SnapAnswer) => Promise<void> }[] = []
  const searches: { ask: SpotsAsk, answer: (answer: SpotsAnswer) => Promise<void> }[] = []
  const settle = async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve()
  }
  const listen = <A, B>(list: { ask: A, answer: (answer: B) => Promise<void> }[]) => (ask: A) => new Promise<B>((resolve) => {
    list.push({ ask, answer: async (answer) => {
      resolve(answer)
      await settle()
    } })
  })
  const flight = { land: () => {}, step: (_: number) => {}, isSlow: false }
  const board = createBoard(mode, {
    snap: listen(snaps),
    findSpots: listen(searches),
    animate: async (step) => {
      flight.step = step
      step(0.5)
      if (flight.isSlow) await new Promise<void>(resolve => (flight.land = resolve))
    },
  })
  return { board, mode, snaps, searches, flight, settle }
}

describe('mencocokkan selama menggambar', () => {
  it('memakai mode yang dipilih, dan menandai gambar yang masih bergerak', async () => {
    const { board, snaps } = open('motor')
    board.show(ONE)
    expect(snaps.map(({ ask }) => ask)).toEqual([{ mode: 'motor', drawing: ONE, isMoving: true }])
    await snaps[0]!.answer(found(0.8))
    board.keep()
    expect(snaps[1]!.ask.isMoving).toBe(false)
  })

  it('selama mesinnya sibuk hanya gambar terakhir yang menunggu', async () => {
    const { board, snaps } = open()
    for (const step of [ONE, TWO, THREE]) board.show(step)
    expect(snaps).toHaveLength(1)
    await snaps[0]!.answer(found(0.5))
    expect(snaps.map(({ ask }) => ask.drawing.name)).toEqual(['satu', 'tiga'])
    await snaps[1]!.answer(found(0.9))
    expect(board.answer.value).toMatchObject({ similarity: 0.9 })
    expect(board.isSnapping.value).toBe(false)
  })

  it('rutenya tersedia sebagai koordinat untuk peta', async () => {
    const { board, snaps } = open()
    board.show(ONE)
    await snaps[0]!.answer(found(0.8))
    expect(board.route.value).toEqual([toLatLon({ x: 0, y: 0 }), toLatLon({ x: 100, y: 0 })])
    board.show(TWO)
    await snaps[1]!.answer({ ok: false, reason: 'no-roads' })
    expect(board.route.value).toEqual([])
  })

  it('ganti mode mencocokkan ulang, dan jawaban untuk mode lama dibuang', async () => {
    const { board, mode, snaps } = open('jalan')
    board.show(ONE)
    mode.value = 'mobil'
    await nextTick()
    expect(board.answer.value).toBeNull()
    await snaps[0]!.answer(found(0.9))
    expect(board.answer.value).toBeNull()
    expect(snaps[1]!.ask.mode).toBe('mobil')
    await snaps[1]!.answer(found(0.6))
    expect(board.answer.value).toMatchObject({ similarity: 0.6 })
  })

  it('yang gagal diunduh bisa dicoba lagi tanpa mengubah gambarnya', async () => {
    const { board, snaps } = open()
    board.replace(ONE)
    await snaps[0]!.answer({ ok: false, reason: 'offline' })
    board.retry()
    expect(board.answer.value).toBeNull()
    expect(snaps[1]!.ask).toEqual({ mode: 'jalan', drawing: ONE, isMoving: false })
    await snaps[1]!.answer(found(0.8))
    expect(board.answer.value).toMatchObject({ similarity: 0.8 })
    board.undo()
    expect(board.isEmpty.value).toBe(true)
  })

  it('tidak mencocokkan apa pun sebelum modenya dipilih', () => {
    const { board, snaps } = open(null)
    board.show(ONE)
    expect(snaps).toEqual([])
  })
})

describe('riwayat gambar', () => {
  it('satu tarikan jari adalah satu langkah', () => {
    const { board } = open()
    board.show(ONE)
    board.show(TWO)
    board.keep()
    board.show(THREE)
    board.keep()
    board.undo()
    expect(board.drawing.value).toBe(TWO)
    board.undo()
    expect(board.isEmpty.value).toBe(true)
    expect(board.canUndo.value).toBe(false)
    board.redo()
    board.redo()
    expect(board.drawing.value).toBe(THREE)
    expect(board.canRedo.value).toBe(false)
  })

  it('gerakan yang batal tidak meninggalkan jejak', () => {
    const { board } = open()
    board.replace(ONE)
    board.show(TWO)
    board.cancel()
    expect(board.drawing.value).toBe(ONE)
    board.undo()
    expect(board.isEmpty.value).toBe(true)
  })

  it('hapus bisa diurungkan', async () => {
    const { board, snaps } = open()
    board.replace(ONE)
    await snaps[0]!.answer(found(0.8))
    board.clear()
    expect(board.isEmpty.value).toBe(true)
    expect(board.answer.value).toBeNull()
    board.undo()
    expect(board.drawing.value).toBe(ONE)
  })

  it('jawaban yang datang setelah gambarnya dihapus tidak dipakai', async () => {
    const { board, snaps } = open()
    board.replace(ONE)
    board.clear()
    await snaps[0]!.answer(found(0.8))
    expect(board.answer.value).toBeNull()
  })

  it('menggambar lagi menghapus langkah yang diurungkan', () => {
    const { board } = open()
    board.replace(ONE)
    board.replace(TWO)
    board.undo()
    board.replace(THREE)
    expect(board.canRedo.value).toBe(false)
    board.undo()
    expect(board.drawing.value).toBe(ONE)
  })
})

describe('mencari posisi', () => {
  async function search(answer: SpotsAnswer) {
    const setup = open()
    setup.board.replace(ONE)
    await setup.snaps[0]!.answer(found(0.7))
    void setup.board.findSpots(0.4)
    await setup.searches[0]!.answer(answer)
    return setup
  }
  const left = ({ board }: { board: ReturnType<typeof open>['board'] }) => board.drawing.value.strokes[0]![0]!.x

  it('memindahkan gambarnya ke posisi terbaik beserta rutenya, tanpa mencocokkan ulang', async () => {
    const setup = await search({ ok: true, spots: [spot(300, 0.9), spot(-50, 0.8)] })
    expect(setup.searches[0]!.ask).toEqual({ mode: 'jalan', drawing: ONE, reach: 0.4 })
    expect(left(setup)).toBe(300)
    expect(setup.board.answer.value).toMatchObject({ similarity: 0.9 })
    expect(setup.board.route.value[0]).toEqual(toLatLon({ x: 300, y: 0 }))
    expect(setup.snaps).toHaveLength(1)
  })

  it('posisi lain dihitung dari gambar aslinya', async () => {
    const setup = await search({ ok: true, spots: [spot(300, 0.9), spot(-50, 0.8)] })
    await setup.board.goToSpot(1)
    expect(left(setup)).toBe(-50)
    expect(setup.board.spots.value!.index).toBe(1)
    await setup.board.goToSpot(0)
    expect(left(setup)).toBe(300)
  })

  it('urungkan mengembalikan ke tempat semula dari posisi mana pun', async () => {
    const setup = await search({ ok: true, spots: [spot(300, 0.9), spot(-50, 0.8)] })
    await setup.board.goToSpot(1)
    setup.board.undo()
    expect(setup.board.drawing.value).toBe(ONE)
    expect(setup.board.spots.value).toBeNull()
  })

  it('selama gambarnya terbang, rute tujuannya belum ditampilkan', async () => {
    const setup = await search({ ok: true, spots: [spot(300, 0.9), spot(-50, 0.8)] })
    setup.flight.isSlow = true
    void setup.board.goToSpot(1)
    expect(setup.board.isFlying.value).toBe(true)
    expect(left(setup)).toBe(125)
    expect(setup.board.route.value).toEqual([])
    setup.flight.land()
    await setup.settle()
    expect(setup.board.isFlying.value).toBe(false)
    expect(left(setup)).toBe(-50)
  })

  it('menggambar di tengah penerbangan membatalkannya', async () => {
    const setup = await search({ ok: true, spots: [spot(300, 0.9), spot(-50, 0.8)] })
    setup.flight.isSlow = true
    void setup.board.goToSpot(1)
    setup.board.replace(TWO)
    setup.flight.step(0.8)
    setup.flight.land()
    await setup.settle()
    expect(setup.board.drawing.value).toBe(TWO)
    expect(setup.board.isFlying.value).toBe(false)
  })

  it('hasilnya dibuang kalau gambarnya sudah diubah', async () => {
    const { board, searches } = open()
    board.replace(ONE)
    void board.findSpots(0.4)
    board.replace(TWO)
    await searches[0]!.answer({ ok: true, spots: [spot(300, 0.9)] })
    expect(board.drawing.value).toBe(TWO)
    expect(board.isFinding.value).toBe(false)
  })

  it('sebab gagalnya disebutkan, lalu hilang begitu gambarnya diubah', async () => {
    const setup = await search({ ok: false, reason: 'offline' })
    expect(setup.board.findProblem.value).toBe('offline')
    expect(setup.board.drawing.value).toBe(ONE)
    setup.board.replace(TWO)
    expect(setup.board.findProblem.value).toBeNull()
  })

  it('pencarian yang tidak diminta user gagal tanpa pesan', async () => {
    const { board, snaps, searches } = open()
    board.replace(ONE)
    void board.findSpots(0.2, true)
    await snaps[0]!.answer(found(0.7))
    await searches[0]!.answer({ ok: false, reason: 'too-big' })
    expect(board.findProblem.value).toBeNull()
    expect(board.isFinding.value).toBe(false)
    expect(board.answer.value).toMatchObject({ similarity: 0.7 })
  })

  it('pencarian yang tergantikan bukan kegagalan', async () => {
    expect((await search({ ok: false, reason: 'replaced' })).board.findProblem.value).toBeNull()
  })
})

describe('berangkat dari tempat yang dipilih', () => {
  const placeAt = (name: string, x: number, y = 0): StartPlace => ({ name, pos: toLatLon({ x, y }) })
  const [MONAS, GAMBIR] = [placeAt('Monas', 0), placeAt('Gambir', 40, 70)]
  const square = (x: number): Drawing => ({ strokes: [[[0, 0], [100, 0], [100, 100], [0, 100], [0, 0]].map(([dx, dy]) => ({ x: x + dx!, y: dy! }))], isLoop: true, name: 'Kotak' })
  const PINNED = pin(ONE, MONAS, 1)

  it('memilih tempatnya tidak mengubah gambar yang sudah ada', () => {
    const { board, snaps } = open()
    board.replace(TWO)
    board.setStart(MONAS)
    expect(board.start.value).toBe(MONAS)
    expect(board.drawing.value).toBe(TWO)
    expect(snaps).toHaveLength(1)
  })

  it('rutenya dicari dari sana selama gambarnya terpasang', async () => {
    const { board, snaps } = open()
    board.setStart(MONAS)
    board.replace(PINNED)
    expect(snaps[0]!.ask.drawing.start).toBe(MONAS)
  })

  it.each([['diganti', GAMBIR], ['dihapus', null]])('kalau tempatnya %s, gambarnya dilepas dan rutenya dicari ulang', async (_, next) => {
    const { board, snaps } = open()
    board.setStart(MONAS)
    board.replace(PINNED)
    await snaps[0]!.answer(found(0.8))
    board.replace({ ...PINNED, name: 'lain' })
    await snaps[1]!.answer(found(0.8))
    board.setStart(next)
    expect(board.start.value).toBe(next)
    expect(board.drawing.value).toEqual({ ...PINNED, name: 'lain', start: undefined })
    expect(snaps[2]!.ask.drawing.start).toBeUndefined()
    // Begitu juga gambar-gambar di riwayatnya.
    board.undo()
    expect(board.drawing.value).toEqual({ ...PINNED, start: undefined })
    board.redo()
    expect(board.drawing.value.start).toBeUndefined()
  })

  it('memilih tempat yang sama sekali lagi tidak melepasnya', () => {
    const { board, snaps } = open()
    board.setStart(MONAS)
    board.replace(PINNED)
    board.setStart({ ...MONAS })
    expect(board.drawing.value.start).toBe(MONAS)
    expect(board.start.value).toBe(MONAS)
    expect(snaps).toHaveLength(1)
  })

  it('di posisi yang ditemukan, gambarnya mulai dari jalan tempat rutenya berangkat', async () => {
    const { board, snaps, searches, flight } = open()
    board.setStart(MONAS)
    board.replace(pin(square(0), MONAS, 1))
    await snaps[0]!.answer(found(0.7))
    void board.findSpots(0.5)
    expect(searches[0]!.ask.drawing.start).toBe(MONAS)
    flight.isSlow = true
    // Setelah pindah, sisi kanan kotaknya yang melewati jalan di dekat tempat itu.
    const street = { x: 5, y: 40 }
    await searches[0]!.answer({ ok: true, spots: [{ ...spot(-95, 0.9), start: street }] })
    expect(board.drawing.value.start).toBe(MONAS)
    flight.land()
    await Promise.resolve()
    await Promise.resolve()
    const { strokes, start } = board.drawing.value
    expect(start).toBe(MONAS)
    expect(strokes[0]![0]!.x).toBeCloseTo(5)
    expect(strokes[0]![0]!.y).toBeCloseTo(40)
    expect(Math.min(...strokes[0]!.map(({ x }) => x))).toBeCloseTo(-95)
  })

  it('posisi yang sekarang pun bisa jadi yang terbaik, dan tetap terpasang di tempatnya', async () => {
    const { board, snaps, searches } = open()
    board.setStart(MONAS)
    board.replace(PINNED)
    await snaps[0]!.answer(found(0.9))
    void board.findSpots(0.5)
    await searches[0]!.answer({ ok: true, spots: [spot(0, 0.9)] })
    expect(board.drawing.value).toEqual(PINNED)
  })
})

describe('percakapan dengan worker', () => {
  it('mencocokkan jawaban dengan pertanyaannya walaupun urutannya terbalik', async () => {
    const worker = { postMessage: vi.fn(), onmessage: (_: { data: unknown }) => {} }
    const client = createSketchClient(worker as unknown as Worker)
    const ask = { mode: 'jalan', drawing: ONE, isMoving: false } as const
    const [first, second] = [client.snap(ask), client.findSpots({ mode: 'jalan', drawing: TWO, reach: 1 })]
    const [a, b] = worker.postMessage.mock.calls.map(([message]) => message)
    expect([a.type, b.type]).toEqual(['snap', 'spots'])
    worker.onmessage({ data: { id: b.id, answer: 'kedua' } })
    worker.onmessage({ data: { id: a.id, answer: 'pertama' } })
    expect(await first).toBe('pertama')
    expect(await second).toBe('kedua')
  })
})
