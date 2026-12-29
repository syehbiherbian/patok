import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick, ref, shallowRef } from 'vue'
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
  const searches: { ask: SpotsAsk, answer: (answer: SpotsAnswer) => Promise<void>, better: (spot: Spot) => Promise<void> }[] = []
  const settle = async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve()
  }
  const flight = { land: () => {}, step: (_: number) => {}, isSlow: false }
  const finished = shallowRef<Drawing | null>(null)
  const board = createBoard(mode, finished, {
    snap: ask => new Promise((resolve) => {
      snaps.push({ ask, answer: async (answer) => {
        resolve(answer)
        await settle()
      } })
    }),
    findSpots: (ask, onBetter) => new Promise((resolve) => {
      searches.push({
        ask,
        answer: async (answer) => {
          resolve(answer)
          await settle()
        },
        better: async (spot) => {
          onBetter(spot)
          await settle()
        },
      })
    }),
    animate: async (step) => {
      flight.step = step
      step(0.5)
      if (flight.isSlow) await new Promise<void>(resolve => (flight.land = resolve))
    },
  })
  return { board, mode, finished, snaps, searches, flight, settle }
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

  describe('kalau rute untuk gambar yang baru lama dicari', () => {
    beforeEach(() => void vi.useFakeTimers())
    afterEach(() => void vi.useRealTimers())
    /** Papan dengan rute untuk gambar `ONE`, yang lalu diganti. */
    async function changed() {
      const opened = open()
      opened.board.replace(ONE)
      await opened.snaps[0]!.answer(found(0.9))
      return opened
    }

    it('rute yang lama hilang, tapi tidak langsung supaya angkanya tidak berkedip', async () => {
      const { board, snaps } = await changed()
      board.replace(TWO)
      vi.advanceTimersByTime(100)
      expect(board.answer.value).toMatchObject({ similarity: 0.9 })
      vi.advanceTimersByTime(1000)
      expect(board.answer.value).toBeNull()
      await snaps[1]!.answer(found(0.7))
      expect(board.answer.value).toMatchObject({ similarity: 0.7 })
    })

    it('rute yang datang tepat waktu dibiarkan', async () => {
      const { board, snaps } = await changed()
      board.replace(TWO)
      await snaps[1]!.answer(found(0.7))
      vi.advanceTimersByTime(1000)
      expect(board.answer.value).toMatchObject({ similarity: 0.7 })
    })

    it('selama jarinya masih menarik, rute terakhir tetap terlihat', async () => {
      const { board } = await changed()
      board.show(TWO)
      vi.advanceTimersByTime(1000)
      expect(board.answer.value).toMatchObject({ similarity: 0.9 })
    })

    it('rute dari tengah tarikan tidak muncul lagi setelah jarinya diangkat', async () => {
      const { board, snaps } = await changed()
      board.show(TWO)
      board.show(THREE)
      board.keep()
      vi.advanceTimersByTime(1000)
      expect(board.answer.value).toBeNull()
      await snaps[1]!.answer(found(0.5))
      expect(board.answer.value).toBeNull()
      expect(snaps[2]!.ask).toMatchObject({ drawing: THREE, isMoving: false })
      await snaps[2]!.answer(found(0.7))
      expect(board.answer.value).toMatchObject({ similarity: 0.7 })
    })

    it('rute dari posisi yang lebih dulu ketemu tidak ikut hilang', async () => {
      const { board, searches } = await changed()
      board.replace(TWO)
      void board.findSpots(0.2, true)
      await searches[0]!.answer({ ok: true, spots: [spot(40, 0.8)] })
      vi.advanceTimersByTime(1000)
      expect(board.answer.value).toMatchObject({ similarity: 0.8 })
    })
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

  it('yang dijadikan rute di tengah penerbangan adalah posisi tujuannya', async () => {
    const setup = await search({ ok: true, spots: [spot(300, 0.9), spot(-50, 0.8)] })
    setup.flight.isSlow = true
    void setup.board.goToSpot(1)
    const used = setup.board.land()
    expect(used.strokes[0]![0]!.x).toBe(-50)
    expect(setup.board.isFlying.value).toBe(false)
    setup.flight.step(0.8)
    setup.flight.land()
    await setup.settle()
    expect(setup.board.drawing.value).toBe(used)
    expect(setup.board.spots.value).toMatchObject({ index: 1, list: { length: 2 } })
    expect(setup.board.land()).toBe(used)
  })

  it('yang diurungkan di tengah penerbangan juga disimpan di posisi tujuannya', async () => {
    const setup = await search({ ok: true, spots: [spot(300, 0.9), spot(-50, 0.8)] })
    setup.flight.isSlow = true
    void setup.board.goToSpot(1)
    setup.board.undo()
    expect(setup.board.drawing.value).toBe(ONE)
    setup.board.redo()
    expect(left(setup)).toBe(-50)
    setup.flight.step(0.8)
    setup.flight.land()
    await setup.settle()
    expect(left(setup)).toBe(-50)
    expect(setup.board.isFlying.value).toBe(false)
  })

  it('kalau modenya diganti sebelum pencariannya selesai, pencariannya diulang dengan mode yang baru', async () => {
    const { board, mode, snaps, searches } = open('sepeda')
    board.replace(ONE)
    void board.findSpots(0.4)
    mode.value = 'motor'
    await nextTick()
    await searches[0]!.answer({ ok: true, spots: [spot(300, 0.9)] })
    expect(board.drawing.value).toBe(ONE)
    expect(board.isFinding.value).toBe(true)
    expect(searches[1]!.ask).toEqual({ mode: 'motor', drawing: ONE, reach: 0.4 })
    await searches[1]!.answer({ ok: true, spots: [spot(-50, 0.8)] })
    expect(board.drawing.value.strokes[0]![0]!.x).toBe(-50)
    // Setelah selesai, ganti mode hanya mencocokkan gambarnya di tempat yang sekarang.
    mode.value = 'mobil'
    await nextTick()
    await snaps[0]!.answer(found(0.7))
    expect(searches).toHaveLength(2)
    expect(snaps.at(-1)!.ask.mode).toBe('mobil')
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

  it('yang dipakai selalu pencarian terakhir', async () => {
    const { board, searches } = open()
    board.replace(ONE)
    void board.findSpots(0.4)
    board.replace(TWO)
    void board.findSpots(0.2)
    expect(searches.map(({ ask }) => ask.drawing.name)).toEqual(['satu', 'dua'])
    await searches[0]!.answer({ ok: false, reason: 'replaced' })
    expect(board.isFinding.value).toBe(true)
    await searches[1]!.answer({ ok: true, spots: [spot(300, 0.9)] })
    expect(board.isFinding.value).toBe(false)
    expect(board.drawing.value.strokes[0]![0]!.x).toBe(300)
  })

  it('kalau posisi yang sekarang ternyata yang terbaik, rutenya tidak sempat hilang', async () => {
    const { board, snaps, searches, flight, settle } = open()
    board.replace(ONE)
    await snaps[0]!.answer(found(0.7))
    flight.isSlow = true
    void board.findSpots(0.4)
    await searches[0]!.answer({ ok: true, spots: [spot(0, 0.7), spot(-50, 0.6)] })
    expect(board.isFlying.value).toBe(false)
    expect(board.route.value).not.toEqual([])
    void board.goToSpot(1)
    expect(board.isFlying.value).toBe(true)
    flight.land()
    await settle()
    expect(board.drawing.value.strokes[0]![0]!.x).toBe(-50)
  })

  it('juga setelah penerbangan sebelumnya disusul pencarian baru', async () => {
    const setup = await search({ ok: true, spots: [spot(300, 0.9), spot(-50, 0.8)] })
    setup.flight.isSlow = true
    void setup.board.goToSpot(1)
    void setup.board.findSpots(0.4)
    expect(setup.searches[1]!.ask.drawing.strokes[0]![0]!.x).toBe(-50)
    await setup.searches[1]!.answer({ ok: true, spots: [spot(0, 0.9)] })
    setup.flight.land()
    await setup.settle()
    expect(setup.board.isFlying.value).toBe(false)
    expect(setup.board.route.value).not.toEqual([])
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

  it('pencarian yang terpotong pencocokan gambar yang sama dimulai lagi, bukan dianggap gagal', async () => {
    const { board, snaps, searches } = open()
    board.show(ONE)
    board.show(TWO)
    board.keep()
    void board.findSpots(0.4)
    // Baru setelah jawaban ini gambar terakhirnya dikirim, jadi mesinnya mengira gambarnya berubah lagi.
    await snaps[0]!.answer(found(0.5))
    await searches[0]!.answer({ ok: false, reason: 'replaced' })
    expect(board.isFinding.value).toBe(true)
    expect(board.findProblem.value).toBeNull()
    expect(searches[1]!.ask).toEqual(searches[0]!.ask)
    await searches[1]!.answer({ ok: true, spots: [spot(300, 0.9)] })
    expect(board.drawing.value.strokes[0]![0]!.x).toBe(300)
  })

  it('pencarian yang belum selesai saat gambarnya jadi rute dibuang', async () => {
    for (const late of [{ ok: false, reason: 'replaced' }, { ok: true, spots: [spot(300, 0.9)] }] as const) {
      const { board, finished, searches } = open()
      board.replace(ONE)
      void board.findSpots(0.4)
      finished.value = ONE
      await nextTick()
      expect(board.isFinding.value).toBe(false)
      await searches[0]!.answer(late as SpotsAnswer)
      expect(searches).toHaveLength(1)
      expect(board.drawing.value).toBe(ONE)
    }
  })
})

describe('jarak yang diminta', () => {
  const asked = (name: string, x = 0): Drawing => ({ ...drawing(name, x), km: 20 })
  const sized = (scale: number, similarity = 0.8): Spot => ({ move: { ...NO_MOVE, pivot: { x: 0, y: 0 }, scale }, snap: found(similarity) })
  const widthOf = ({ strokes }: Drawing) => strokes[0]!.at(-1)!.x - strokes[0]![0]!.x

  it('setelah digeser, ukurannya dipaskan lagi di tempat barunya', async () => {
    const { board, searches } = open()
    board.replace(asked('satu'))
    board.show(asked('satu', 500))
    expect(searches).toHaveLength(1)
    board.keep()
    expect(searches.map(({ ask }) => ask)).toEqual([0, 500].map(x => ({ mode: 'jalan', drawing: asked('satu', x), reach: 0 })))
    await searches[1]!.answer({ ok: true, spots: [sized(1.5)] })
    expect(widthOf(board.drawing.value)).toBeCloseTo(150)
    expect(board.drawing.value.km).toBe(20)
  })

  it('jari yang hanya menyentuh gambarnya tidak membuang posisi yang sudah ditemukan', async () => {
    const { board, searches } = open()
    board.replace(asked('satu'))
    void board.findSpots(0.4, true)
    await searches[1]!.answer({ ok: true, spots: [sized(1.5), sized(1.4)] })
    board.keep()
    expect(searches).toHaveLength(2)
    expect(board.spots.value!.list).toHaveLength(2)
  })

  it('gerakan yang batal juga dipaskan lagi, karena pencarian sebelumnya sudah terhenti', async () => {
    const { board, searches } = open()
    board.replace(asked('satu'))
    board.show(asked('satu', 500))
    await searches[0]!.answer({ ok: false, reason: 'replaced' })
    board.cancel()
    expect(searches[1]!.ask).toEqual(searches[0]!.ask)
  })

  it('tanpa jarak yang diminta, gambar yang digeser dibiarkan', () => {
    const { board, searches } = open()
    board.replace(ONE)
    board.show(TWO)
    board.keep()
    expect(searches).toHaveLength(0)
  })

  it('di mode lain ukurannya juga dipaskan lagi, dengan mode yang baru', async () => {
    const { board, mode, searches } = open('sepeda')
    board.replace(asked('satu'))
    mode.value = 'mobil'
    await nextTick()
    expect(searches[0]!.ask).toEqual({ mode: 'sepeda', drawing: asked('satu'), reach: 0 })
    expect(searches.at(-1)!.ask).toEqual({ mode: 'mobil', drawing: asked('satu'), reach: 0 })
  })

  it('bentuk yang posisinya belum ketemu saat modenya diganti tetap dicarikan posisi', async () => {
    const { board, mode, searches } = open('sepeda')
    board.replace(asked('satu'))
    void board.findSpots(0.4, true)
    mode.value = 'motor'
    await nextTick()
    expect(searches.at(-1)!.ask).toEqual({ mode: 'motor', drawing: asked('satu'), reach: 0.4 })
    await searches.at(-1)!.answer({ ok: true, spots: [sized(1.5)] })
    expect(widthOf(board.drawing.value)).toBeCloseTo(150)
    board.undo()
    expect(board.isEmpty.value).toBe(true)
  })

  it('mengepaskan ukuran bukan langkah tersendiri: sekali urungkan sudah kembali ke yang sebelumnya', async () => {
    const { board, searches } = open()
    board.replace(ONE)
    board.replace(asked('dua'))
    void board.findSpots(0.4, true)
    await searches[1]!.answer({ ok: true, spots: [sized(1.5), sized(1.4)] })
    expect(widthOf(board.drawing.value)).toBeCloseTo(150)
    board.undo()
    expect(board.drawing.value).toBe(ONE)
    board.redo()
    expect(widthOf(board.drawing.value)).toBeCloseTo(150)
  })

  it('pencarian yang diminta user tetap jadi langkah tersendiri', async () => {
    const { board, searches } = open()
    board.replace(asked('satu'))
    void board.findSpots(0.4)
    await searches[1]!.answer({ ok: true, spots: [sized(1.5)] })
    board.undo()
    expect(board.drawing.value).toEqual(asked('satu'))
  })

  it('yang diurungkan dipaskan lagi kalau ukurannya belum pas, dan langkah berikutnya tidak hilang', async () => {
    const { board, mode, searches } = open('sepeda')
    board.replace(asked('satu'))
    board.replace(TWO)
    mode.value = 'jalan'
    await nextTick()
    expect(searches).toHaveLength(1)
    board.undo()
    expect(searches[1]!.ask).toEqual({ mode: 'jalan', drawing: asked('satu'), reach: 0 })
    await searches[1]!.answer({ ok: true, spots: [sized(1.5)] })
    expect(widthOf(board.drawing.value)).toBeCloseTo(150)
    board.redo()
    expect(board.drawing.value).toBe(TWO)
  })

  it('kegagalannya disebutkan walaupun pencariannya otomatis, dan bisa diulang persis seperti tadi', async () => {
    const { board, searches } = open()
    board.replace(asked('satu'))
    void board.findSpots(0.4, true)
    await searches[1]!.answer({ ok: false, reason: 'offline' })
    expect(board.findProblem.value).toBe('offline')
    board.retry()
    expect(board.findProblem.value).toBeNull()
    expect(searches[2]!.ask).toEqual(searches[1]!.ask)
    await searches[2]!.answer({ ok: true, spots: [sized(1.5)] })
    expect(widthOf(board.drawing.value)).toBeCloseTo(150)
    board.undo()
    expect(board.isEmpty.value).toBe(true)
  })

  it('dicari sekaligus dicocokkan, jadi gambarnya tidak dicocokkan dua kali', async () => {
    const { board, snaps, searches } = open()
    board.replace(asked('satu'))
    expect(snaps).toHaveLength(0)
    expect(searches).toHaveLength(1)
  })

  it('rute gambar sebelumnya tidak tertinggal di gambar yang baru ditaruh', async () => {
    const { board, snaps } = open()
    board.show(ONE)
    await snaps[0]!.answer(found(0.7))
    board.show(TWO)
    board.keep()
    board.replace(asked('tiga'))
    expect(board.answer.value).toBeNull()
    await snaps[1]!.answer(found(0.6))
    expect(board.answer.value).toBeNull()
  })

  it('begitu juga setelah diurungkan ke gambar yang ukurannya harus dipaskan lagi', async () => {
    const { board, snaps } = open()
    board.replace(asked('satu'))
    board.replace(TWO)
    await snaps[0]!.answer(found(0.7))
    board.undo()
    expect(board.answer.value).toBeNull()
  })

  it('rute dari tengah tarikan yang terlambat datang tidak mengganti rute di posisi yang sudah ketemu', async () => {
    const { board, snaps, searches } = open()
    board.replace(asked('satu'))
    board.show(asked('satu', 500))
    board.keep()
    await searches[1]!.answer({ ok: true, spots: [sized(1.5, 0.9)] })
    await snaps[0]!.answer(found(0.4))
    expect(board.answer.value).toMatchObject({ similarity: 0.9 })
  })

  it('selama gambarnya digeser rutenya tetap terlihat, sampai yang baru ketemu', async () => {
    const { board, snaps, searches } = open()
    board.replace(asked('satu'))
    await searches[0]!.answer({ ok: true, spots: [sized(1.5)] })
    board.show(asked('satu', 500))
    await snaps[0]!.answer(found(0.7))
    board.keep()
    expect(board.answer.value).toMatchObject({ similarity: 0.7 })
    await searches[1]!.answer({ ok: true, spots: [sized(1.4, 0.9)] })
    expect(board.answer.value).toMatchObject({ similarity: 0.9 })
  })

  describe('hasil sementara', () => {
    const search = () => {
      const setup = open()
      setup.board.replace(asked('satu'))
      void setup.board.findSpots(0.4, true)
      return { ...setup, running: setup.searches[1]! }
    }

    it('langsung ditampilkan, sambil pencariannya lanjut', async () => {
      const { board, running } = search()
      await running.better(sized(1.5, 0.8))
      expect(widthOf(board.drawing.value)).toBeCloseTo(150)
      expect(board.answer.value).toMatchObject({ similarity: 0.8 })
      expect(board.isFinding.value).toBe(true)
      await running.better(sized(1.4, 0.86))
      expect(widthOf(board.drawing.value)).toBeCloseTo(140)
      await running.answer({ ok: true, spots: [sized(1.2, 0.9), sized(1.4, 0.86)] })
      expect(widthOf(board.drawing.value)).toBeCloseTo(120)
      expect(board.spots.value!.list).toHaveLength(2)
      expect(board.isFinding.value).toBe(false)
      board.undo()
      expect(board.isEmpty.value).toBe(true)
    })

    it('terbang dari tempat gambarnya sedang terlihat, bukan dari tempat asalnya', async () => {
      const { board, running, flight } = search()
      await running.better(sized(2))
      flight.isSlow = true
      await running.better(sized(3, 0.9))
      expect(widthOf(board.drawing.value)).toBeCloseTo(250)
      flight.step(0.1)
      expect(widthOf(board.drawing.value)).toBeCloseTo(210)
      // Yang berikutnya datang di tengah penerbangan.
      await running.better(sized(4, 0.95))
      expect(widthOf(board.drawing.value)).toBeCloseTo(210 + (400 - 210) / 2)
    })

    it('dari pencarian yang diminta user hanya menambah satu langkah di riwayat', async () => {
      const { board, searches } = open()
      board.replace(asked('satu'))
      void board.findSpots(0.4)
      await searches[1]!.better(sized(1.5))
      await searches[1]!.better(sized(1.4, 0.9))
      await searches[1]!.answer({ ok: true, spots: [sized(1.4, 0.9)] })
      board.undo()
      expect(board.drawing.value).toEqual(asked('satu'))
      board.undo()
      expect(board.isEmpty.value).toBe(true)
    })

    it('tidak dipakai lagi setelah gambarnya digeser atau jadi rute', async () => {
      const dragged = search()
      await dragged.running.better(sized(1.5))
      dragged.board.show(asked('satu', 500))
      await dragged.running.better(sized(1.2, 0.95))
      expect(dragged.board.drawing.value).toEqual(asked('satu', 500))

      const done = search()
      await done.running.better(sized(1.5))
      done.finished.value = done.board.drawing.value
      await nextTick()
      await done.running.better(sized(1.2, 0.95))
      await done.running.answer({ ok: true, spots: [sized(1.2, 0.95)] })
      expect(widthOf(done.board.drawing.value)).toBeCloseTo(150)
    })
  })

  describe('selama rutenya yang dibuka', () => {
    async function finish() {
      const setup = open('sepeda')
      setup.board.replace(asked('satu'))
      void setup.board.findSpots(0.4, true)
      await setup.searches[1]!.answer({ ok: true, spots: [sized(1.5), sized(1.4)] })
      setup.finished.value = setup.board.drawing.value
      await nextTick()
      return setup
    }

    it('gambarnya dibiarkan, dan posisi-posisinya masih ada saat papannya dibuka lagi', async () => {
      const { board, finished, searches } = await finish()
      finished.value = null
      await nextTick()
      expect(searches).toHaveLength(2)
      expect(board.spots.value!.list).toHaveLength(2)
    })

    it('mode yang diganti baru dipaskan setelah papannya dibuka lagi', async () => {
      const { mode, finished, searches } = await finish()
      mode.value = 'mobil'
      await nextTick()
      expect(searches).toHaveLength(2)
      finished.value = null
      await nextTick()
      expect(searches[2]!.ask).toMatchObject({ mode: 'mobil', reach: 0 })
    })

    it('kalau rutenya dihitung dari ukuran lain, papannya mengikuti tanpa menambah riwayat', async () => {
      const { board, finished, snaps } = await finish()
      finished.value = asked('satu', 40)
      await nextTick()
      expect(board.drawing.value).toEqual(asked('satu', 40))
      expect(snaps[0]!.ask).toMatchObject({ drawing: asked('satu', 40), isMoving: false })
      finished.value = null
      await nextTick()
      board.undo()
      expect(board.isEmpty.value).toBe(true)
    })
  })
})

describe('berangkat dari tempat yang dipilih', () => {
  const placeAt = (name: string, x: number, y = 0): StartPlace => ({ name, pos: toLatLon({ x, y }) })
  const [MONAS, GAMBIR] = [placeAt('Monas', 0), placeAt('Gambir', 40, 70)]
  const square = (x: number): Drawing => ({ strokes: [[[0, 0], [100, 0], [100, 100], [0, 100], [0, 0]].map(([dx, dy]) => ({ x: x + dx!, y: dy! }))], isLoop: true, name: 'Kotak' })
  const PINNED = pin(ONE, MONAS, 1)

  it('memilih tempatnya tidak mengubah gambar yang sudah ada, dan rutenya tidak dicari ulang', async () => {
    const { board, snaps } = open()
    board.replace(TWO)
    await snaps[0]!.answer(found(0.8))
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
  })

  it('gambar-gambar di riwayatnya juga dilepas dari tempat yang lama', () => {
    const { board } = open()
    board.setStart(MONAS)
    for (const name of ['satu', 'dua', 'tiga']) board.replace({ ...PINNED, name })
    board.undo()
    board.setStart(GAMBIR)
    board.redo()
    expect(board.drawing.value).toEqual({ ...PINNED, name: 'tiga', start: undefined })
    board.undo()
    board.undo()
    expect(board.drawing.value).toEqual({ ...PINNED, name: 'satu', start: undefined })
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
    const better: Spot[] = []
    const [first, second] = [client.snap(ask), client.findSpots({ mode: 'jalan', drawing: TWO, reach: 1 }, spot => better.push(spot))]
    const [a, b] = worker.postMessage.mock.calls.map(([message]) => message)
    expect([a.type, b.type]).toEqual(['snap', 'spots'])
    worker.onmessage({ data: { id: b.id, better: 'sementara' } })
    expect(better).toEqual(['sementara'])
    worker.onmessage({ data: { id: b.id, answer: 'kedua' } })
    worker.onmessage({ data: { id: a.id, answer: 'pertama' } })
    expect(await first).toBe('pertama')
    expect(await second).toBe('kedua')
  })
})
