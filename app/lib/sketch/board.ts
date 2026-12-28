import type { Ref } from 'vue'
import type { LatLon, Mode } from '../types'
import type { SnapAnswer, SnapAsk, Spot, SpotsAnswer, SpotsAsk } from './client'
import type { Drawing, Move, StartPlace } from './drawing'
import { computed, shallowRef, watch } from 'vue'
import { NO_DRAWING, NO_MOVE, pin, transform, unpin } from './drawing'
import { toLatLon } from './plane'

export interface BoardIo {
  snap: (ask: SnapAsk) => Promise<SnapAnswer>
  findSpots: (ask: SpotsAsk) => Promise<SpotsAnswer>
  /** Menjalankan `step` berkali-kali dengan nilai dari 0 ke 1, lalu selesai. */
  animate: (step: (share: number) => void) => Promise<void>
}

export type Board = ReturnType<typeof createBoard>

/**
 * Papan gambar: gambarnya, riwayat perubahannya, dan rute yang mengikuti gambarnya. Rute di sini baru
 * pencocokan di browser. Rute yang diunduh tetap dihitung server lewat planner.
 */
export function createBoard(mode: Readonly<Ref<Mode | null>>, io: BoardIo) {
  const drawing = shallowRef<Drawing>(NO_DRAWING)
  const past = shallowRef<Drawing[]>([])
  const future = shallowRef<Drawing[]>([])
  const answer = shallowRef<SnapAnswer | null>(null)
  const isSnapping = shallowRef(false)
  /** Tempat mulai yang dipilih user. Gambar yang terpasang selalu terpasang di sini, bukan di tempat lain. */
  const start = shallowRef<StartPlace | null>(null)

  /** Posisi-posisi yang ditemukan untuk gambar `from`. Hilang begitu gambarnya diubah sendiri. */
  const spots = shallowRef<{ from: Drawing, list: Spot[], index: number } | null>(null)
  const isFinding = shallowRef(false)
  const isFlying = shallowRef(false)
  const findProblem = shallowRef<'no-roads' | 'too-big' | 'offline' | null>(null)

  /** Gambar sebelum jari mulai bergerak. null kalau tidak ada gerakan yang sedang berjalan. */
  let before: Drawing | null = null
  let next: SnapAsk | null = null

  const isEmpty = computed(() => drawing.value.strokes.length === 0)
  const route = computed((): LatLon[] => {
    // Selama gambarnya berpindah, rute tujuannya belum menempel di gambarnya.
    if (!answer.value?.ok || isFlying.value) return []
    const { line } = answer.value
    return Array.from({ length: line.length / 2 }, (_, i) => toLatLon({ x: line[i * 2]!, y: line[i * 2 + 1]! }))
  })

  /**
   * Mencocokkan gambar yang sekarang dengan jalan. Selama satu pencocokan berjalan, hanya permintaan
   * terakhir yang disimpan, jadi rutenya tidak pernah tertinggal lebih dari satu langkah.
   */
  async function follow(isMoving: boolean) {
    spots.value = null
    findProblem.value = null
    if (mode.value === null || isEmpty.value) {
      next = null
      answer.value = null
      return
    }
    next = { mode: mode.value, drawing: drawing.value, isMoving }
    if (isSnapping.value) return
    isSnapping.value = true
    while (next) {
      const ask: SnapAsk = next
      next = null
      const result = await io.snap(ask)
      // Posisi dari pencarian sudah membawa rutenya sendiri.
      if (ask.mode === mode.value && !isEmpty.value && !spots.value) answer.value = result
    }
    isSnapping.value = false
  }

  watch(mode, () => {
    answer.value = null
    void follow(false)
  })

  /** Memilih tempat mulai yang lain. Gambarnya dibiarkan, dan yang terpasang di tempat lama dilepas. */
  function setStart(place: StartPlace | null) {
    const { value: old } = start
    if (place && old && place.pos.lat === old.pos.lat && place.pos.lon === old.pos.lon) return
    start.value = place
    past.value = past.value.map(unpin)
    future.value = future.value.map(unpin)
    if (!drawing.value.start) return
    drawing.value = unpin(drawing.value)
    void follow(false)
  }

  /** Gambar yang masih berubah selama jari bergerak. Belum masuk riwayat sampai `keep`. */
  function show(changed: Drawing) {
    before ??= drawing.value
    drawing.value = changed
    void follow(true)
  }

  /** Jarinya diangkat, jadi gambarnya sekarang satu langkah di riwayat. */
  function keep() {
    const original = before
    before = null
    if (original === null || original === drawing.value) return
    past.value = [...past.value, original]
    future.value = []
    void follow(false)
  }

  /** Gerakannya batal, misalnya karena ternyata user ingin menggeser peta dengan dua jari. */
  function cancel() {
    if (before === null) return
    drawing.value = before
    before = null
    void follow(false)
  }

  function replace(changed: Drawing) {
    before ??= drawing.value
    drawing.value = changed
    keep()
  }

  function step(from: Ref<Drawing[]>, to: Ref<Drawing[]>) {
    const wanted = from.value.at(-1)
    if (!wanted) return
    from.value = from.value.slice(0, -1)
    to.value = [...to.value, drawing.value]
    drawing.value = wanted
    before = null
    void follow(false)
  }

  /**
   * Mencari posisi di sekitar sini yang jalannya paling cocok dengan bentuknya, lalu pindah ke sana.
   * `isQuiet` untuk pencarian yang tidak diminta user, jadi kegagalannya juga tidak perlu disebutkan.
   */
  async function findSpots(reach: number, isQuiet = false) {
    if (mode.value === null || isEmpty.value || isFinding.value) return
    const from = drawing.value
    const itsMode = mode.value
    findProblem.value = null
    isFinding.value = true
    const result = await io.findSpots({ mode: itsMode, drawing: from, reach })
    isFinding.value = false
    if (drawing.value !== from || mode.value !== itsMode) return
    if (!result.ok) {
      if (result.reason !== 'replaced' && !isQuiet) findProblem.value = result.reason
      return
    }
    spots.value = { from, list: result.spots, index: 0 }
    past.value = [...past.value, from]
    future.value = []
    await fly({ ...result.spots[0]!.move, ...NO_MOVE }, result.spots[0]!)
  }

  /** Pindah ke posisi lain dari pencarian terakhir. */
  async function goToSpot(index: number) {
    const current = spots.value
    if (!current?.list[index] || index === current.index) return
    spots.value = { ...current, index }
    await fly(current.list[current.index]!.move, current.list[index]!)
  }

  async function fly(origin: Move, spot: Spot) {
    const { move, snap } = spot
    const target = spots.value
    if (!target) return
    answer.value = { ok: true, ...snap }
    isFlying.value = true
    const mix = (key: 'dx' | 'dy' | 'angle' | 'scale', share: number) => origin[key] + (move[key] - origin[key]) * share
    await io.animate((share) => {
      if (spots.value !== target) return
      drawing.value = transform(target.from, { pivot: move.pivot, dx: mix('dx', share), dy: mix('dy', share), angle: mix('angle', share), scale: mix('scale', share) })
    })
    // Kalau sudah ada tujuan baru, penerbangan itu yang menyelesaikannya.
    if (spots.value && spots.value !== target) return
    isFlying.value = false
    if (spots.value) drawing.value = land(target.from, spot)
  }

  /** Garis tertutup bisa melewati tempat mulainya di bagian lain dari yang semula. */
  function land(from: Drawing, { move, start: street }: Spot) {
    const moved = transform(from, move)
    return from.start && street ? pin(moved, from.start, Infinity, street) : moved
  }

  /** Mencocokkan gambar yang sama sekali lagi, misalnya setelah koneksinya kembali. */
  function retry() {
    answer.value = null
    void follow(false)
  }

  return {
    drawing,
    isEmpty,
    start,
    setStart,
    answer,
    route,
    isSnapping,
    spots,
    isFinding,
    isFlying,
    findProblem,
    canUndo: computed(() => past.value.length > 0),
    canRedo: computed(() => future.value.length > 0),
    show,
    keep,
    cancel,
    replace,
    clear: () => replace(NO_DRAWING),
    undo: () => step(past, future),
    redo: () => step(future, past),
    retry,
    findSpots,
    goToSpot,
  }
}
