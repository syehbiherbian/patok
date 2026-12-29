import type { Ref } from 'vue'
import type { LatLon, Mode } from '../types'
import type { OnBetter, SnapAnswer, SnapAsk, Spot, SpotsAnswer, SpotsAsk } from './client'
import type { Drawing, Move, StartPlace } from './drawing'
import { computed, shallowRef, watch } from 'vue'
import { NO_DRAWING, NO_MOVE, place, transform, unpin } from './drawing'
import { toLatLon } from './plane'

export interface BoardIo {
  snap: (ask: SnapAsk) => Promise<SnapAnswer>
  findSpots: (ask: SpotsAsk, onBetter: OnBetter) => Promise<SpotsAnswer>
  /** Menjalankan `step` berkali-kali dengan nilai dari 0 ke 1, lalu selesai. */
  animate: (step: (share: number) => void) => Promise<void>
}

export type Board = ReturnType<typeof createBoard>

/** Setelah gambarnya diam, rute yang lama boleh terlihat selama ini supaya angkanya tidak berkedip. */
const LATE_MS = 500

/**
 * Papan gambar: gambarnya, riwayat perubahannya, dan rute yang mengikuti gambarnya. Rute di sini baru
 * pencocokan di browser. Rute yang diunduh tetap dihitung server lewat planner. `finished` adalah gambar
 * yang jadi asal rute itu, dan null selama papannya terbuka.
 */
export function createBoard(mode: Readonly<Ref<Mode | null>>, finished: Readonly<Ref<Drawing | null>>, io: BoardIo) {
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
  /** Pencocokan yang jawabannya masih ditunggu. null kalau jawabannya nanti tidak berlaku lagi. */
  let awaited: SnapAsk | null = null
  let latestSearch = 0
  let searchAgain = () => {}
  /** Posisi gambar yang sedang terlihat, dihitung dari `spots.from`. Di tengah penerbangan pun tetap benar. */
  let shown: Move | null = null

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
    stopSearch()
    spots.value = null
    findProblem.value = null
    if (mode.value === null || isEmpty.value) {
      next = null
      answer.value = null
      return
    }
    const ask: SnapAsk = { mode: mode.value, drawing: drawing.value, isMoving }
    next = ask
    if (!isMoving) setTimeout(() => dropOld(ask), LATE_MS)
    if (isSnapping.value) return
    isSnapping.value = true
    while (next) {
      const current: SnapAsk = awaited = next
      next = null
      const result = await io.snap(current)
      if (awaited !== current) continue
      awaited = null
      // Posisi dari pencarian sudah membawa rutenya sendiri.
      if (!isEmpty.value && !spots.value) answer.value = result
    }
    isSnapping.value = false
  }

  /** Rute yang diminta ini belum datang juga, jadi yang masih terlihat adalah rute untuk gambar yang lama. */
  function dropOld(ask: SnapAsk) {
    if (spots.value) return
    if (next === ask) forget()
    else if (awaited === ask) answer.value = null
  }

  /** Hasil pencarian yang belum selesai tidak dipakai lagi. */
  function stopSearch() {
    latestSearch++
    isFinding.value = false
  }

  /** Rute yang terlihat dan yang masih ditunggu bukan untuk gambar atau mode yang sekarang. */
  function forget() {
    answer.value = null
    awaited = null
  }

  /**
   * Gambarnya sudah diam di tempat atau di mode yang baru. Kalau jaraknya diminta, ukurannya dipaskan
   * lagi, karena di jalan yang lain gambar yang sama menghasilkan rute dengan panjang yang berbeda.
   */
  function settle() {
    if (!drawing.value.km || finished.value) return void follow(false)
    // Pencarian ini sekaligus mencocokkan gambarnya.
    next = null
    spots.value = null
    void findSpots(0, true)
  }

  watch(mode, () => {
    // Posisi yang masih dicari untuk mode lama tetap dicarikan di mode yang baru.
    const search = isFinding.value ? searchAgain : null
    forget()
    settle()
    search?.()
  })
  watch(finished, (used) => {
    // Gambar yang sudah jadi rute tidak boleh pindah lagi.
    stopSearch()
    if (used && used !== drawing.value) {
      drawing.value = used
      settle()
    }
    // Kalau tadi modenya diganti di halaman rute, ukurannya baru dipaskan setelah papannya dibuka lagi.
    if (!used && drawing.value.km && !spots.value) settle()
  })

  /** Memilih tempat mulai yang lain. Gambarnya dibiarkan, dan yang terpasang di tempat lama dilepas. */
  function setStart(chosen: StartPlace | null) {
    const { value: old } = start
    if (chosen && old && chosen.pos.lat === old.pos.lat && chosen.pos.lon === old.pos.lon) return
    start.value = chosen
    past.value = past.value.map(unpin)
    future.value = future.value.map(unpin)
    if (!drawing.value.start) return
    drawing.value = unpin(drawing.value)
    settle()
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
    settle()
  }

  /** Gerakannya batal, misalnya karena ternyata user ingin menggeser peta dengan dua jari. */
  function cancel() {
    if (before === null) return
    drawing.value = before
    before = null
    settle()
  }

  function replace(changed: Drawing) {
    before ??= drawing.value
    drawing.value = changed
    if (changed.km) forget()
    keep()
  }

  function step(from: Ref<Drawing[]>, to: Ref<Drawing[]>) {
    const wanted = from.value.at(-1)
    if (!wanted) return
    from.value = from.value.slice(0, -1)
    to.value = [...to.value, land()]
    drawing.value = wanted
    before = null
    if (wanted.km) forget()
    settle()
  }

  /**
   * Mencari posisi di sekitar sini yang jalannya paling cocok dengan bentuknya, lalu pindah ke sana.
   * `isQuiet` untuk pencarian yang tidak diminta user, jadi kegagalannya juga tidak perlu disebutkan.
   */
  async function findSpots(reach: number, isQuiet = false) {
    if (mode.value === null || isEmpty.value) return
    const run = ++latestSearch
    searchAgain = () => void findSpots(reach, isQuiet)
    const from = land()
    const ask: SpotsAsk = { mode: mode.value, drawing: from, reach }
    // Sebelum jaraknya sesuai dengan yang diminta, perubahan terakhir dari user belum selesai.
    const isUnfinished = isQuiet && from.km !== undefined
    const isWanted = () => run === latestSearch && mode.value === ask.mode
    const offer = (list: Spot[]) => {
      if (spots.value?.from !== from) {
        shown = null
        if (!isUnfinished) {
          past.value = [...past.value, from]
          future.value = []
        }
      }
      spots.value = { from, list, index: 0 }
      void fly()
    }
    const search = () => io.findSpots(ask, (better) => {
      if (isWanted()) offer([better])
    })
    findProblem.value = null
    isFinding.value = true
    let result = await search()
    // Pencocokan yang terlambat dikirim ikut menghentikan pencariannya, walaupun gambarnya masih sama.
    while (isWanted() && !result.ok && result.reason === 'replaced') result = await search()
    if (!isWanted()) return
    isFinding.value = false
    if (result.ok) offer(result.spots)
    else if (result.reason !== 'replaced' && (!isQuiet || isUnfinished)) findProblem.value = result.reason
  }

  /** Pindah ke posisi lain dari pencarian terakhir. */
  async function goToSpot(index: number) {
    const current = spots.value
    if (!current?.list[index] || index === current.index) return
    spots.value = { ...current, index }
    await fly()
  }

  /** Terbang dari tempat gambarnya sedang terlihat ke posisi yang baru dipilih di `spots`. */
  async function fly() {
    const target = spots.value!
    const { move, snap } = target.list[target.index]!
    const origin = shown ?? { ...NO_MOVE, pivot: move.pivot }
    answer.value = { ok: true, ...snap }
    if (!isSame(origin, move)) {
      isFlying.value = true
      const mix = (key: 'dx' | 'dy' | 'angle' | 'scale', share: number) => origin[key] + (move[key] - origin[key]) * share
      await io.animate((share) => {
        if (spots.value !== target) return
        shown = { pivot: move.pivot, dx: mix('dx', share), dy: mix('dy', share), angle: mix('angle', share), scale: mix('scale', share) }
        drawing.value = transform(target.from, shown)
      })
      // Kalau sudah ada tujuan baru, penerbangan itu yang menyelesaikannya.
      if (spots.value && spots.value !== target) return
    }
    arrive()
  }

  function arrive() {
    isFlying.value = false
    if (!spots.value) return
    const { from, list, index } = spots.value
    shown = list[index]!.move
    drawing.value = place(from, list[index]!)
  }

  /** Gambar yang sekarang. Kalau masih terbang, langsung sampai di tujuannya. */
  function land(): Drawing {
    if (isFlying.value && spots.value) {
      // Penerbangan yang masih berjalan berhenti karena tujuannya sudah diganti.
      spots.value = { ...spots.value }
      arrive()
    }
    return drawing.value
  }

  /** Mengulang yang gagal, misalnya setelah koneksinya kembali. */
  function retry() {
    if (findProblem.value) return searchAgain()
    answer.value = null
    settle()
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
    land,
  }
}

/** Selisih yang tidak terlihat, dalam satuan bidang peta dan perbandingan ukuran. */
const isSame = (a: Move, b: Move) => Math.hypot(a.dx - b.dx, a.dy - b.dy) < 1 && Math.abs(a.angle - b.angle) + Math.abs(a.scale - b.scale) < 1e-6
