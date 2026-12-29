import { computed, shallowRef } from 'vue'
import type { ExpandResult } from '#shared/google-links'
import type { Drawing } from './sketch/drawing'
import type { LatLon, Mode, ParsedLink, RoadsResult, Route, RouteFailure, RouteRequest, RouteResult, Stop } from './types'
import { isShortLink } from '#shared/google-links'
import { findMapsLink } from './gmaps/extract'
import { parseMapsLink } from './gmaps/parse'
import { prepareRequest } from './routing/request'

export interface PlannerIo {
  expand: (shortLink: string) => Promise<ExpandResult>
  route: (request: RouteRequest) => Promise<RouteResult>
  /** Mengubah gambar jadi rute, dengan mode yang sama persis. */
  draw: (mode: Mode, drawing: Drawing) => Promise<DrawnResult>
  roads: (route: Route) => Promise<RoadsResult>
}

/** `drawing` diisi kalau ukuran gambarnya berubah supaya jaraknya tetap seperti yang diminta. */
export type DrawnResult = RouteResult & { drawing?: Drawing }
export type Phase = 'start' | 'draw' | 'place-stop' | 'map'
export type LinkProblem = 'no-link' | 'not-directions' | 'my-maps' | 'short-link-not-found' | 'short-link-unreadable'
export type Planner = ReturnType<typeof createPlanner>

/**
 * Semua keputusan antara link atau gambar dan garis rute. Tiga aturan yang tidak boleh dilanggar di
 * sini: mode hanya datang dari link atau pilihan user, mode kosong ditanyakan, dan rute yang gagal
 * tidak pernah dicoba lagi dengan mode lain.
 */
export function createPlanner(io: PlannerIo) {
  const link = shallowRef<ParsedLink | null>(null)
  // Link baru yang modenya masih ditanyakan. Sampai dijawab, rute yang sedang tampil tidak berubah.
  const linkWithoutMode = shallowRef<ParsedLink | null>(null)
  const linkProblem = shallowRef<LinkProblem | null>(null)
  const isReading = shallowRef(false)

  // User ingin menggambar, tapi modenya belum dipilih.
  const wantsToDraw = shallowRef(false)
  // User membuka pilihan mode dari papan gambar.
  const wantsOtherMode = shallowRef(false)
  const isDrawing = shallowRef(false)
  /** Gambar yang jadi asal rute ini. null kalau rutenya dari link. */
  const drawing = shallowRef<Drawing | null>(null)

  const mode = shallowRef<Mode | null>(null)
  const stops = shallowRef<Stop[]>([])
  const history = shallowRef<Stop[][]>([])

  const route = shallowRef<Route | null>(null)
  const routeProblem = shallowRef<RouteFailure | null>(null)
  const isRouting = shallowRef(false)

  // Disimpan bersama rutenya, jadi data rute lama tidak bisa tampil di rute baru.
  const roadsAnswer = shallowRef<{ route: Route, result: RoadsResult | null } | null>(null)
  const currentRoads = computed(() => roadsAnswer.value?.route === route.value ? roadsAnswer.value : null)
  const roads = computed(() => currentRoads.value?.result ?? null)
  const isReadingRoads = computed(() => currentRoads.value !== null && currentRoads.value.result === null)

  // Keadaan lengkap pertama dari link ini, tujuan tombol "Kembali ke rute awal".
  let original: { mode: Mode, stops: Stop[] } | null = null
  // Jawaban dari link atau permintaan rute yang sudah digantikan harus diabaikan.
  let latestRead = 0
  let latestRoute = 0

  const stopToPlace = computed(() => {
    const index = stops.value.findIndex(stop => !stop.pos)
    return index < 0 ? null : index
  })

  const phase = computed<Phase>(() => {
    if (isDrawing.value) return 'draw'
    if (drawing.value) return 'map'
    if (!link.value) return 'start'
    return stopToPlace.value === null ? 'map' : 'place-stop'
  })

  /** Mode yang tertulis di link, kalau user sudah menggantinya. */
  const changedFrom = computed(() => {
    const fromLink = link.value?.mode ?? null
    return fromLink === mode.value ? null : fromLink
  })

  async function readText(text: string) {
    const run = ++latestRead
    linkProblem.value = null
    isReading.value = true
    const result = await openLink(text)
    if (run !== latestRead) return
    isReading.value = false
    if (!result.ok) {
      linkProblem.value = result.problem
      return
    }
    if (result.link.mode === null) {
      linkWithoutMode.value = result.link
      return
    }
    load(result.link, result.link.mode)
    await calculate()
  }

  async function openLink(text: string): Promise<{ ok: true, link: ParsedLink } | { ok: false, problem: LinkProblem }> {
    let url = findMapsLink(text)
    if (!url) return { ok: false, problem: 'no-link' }
    if (isShortLink(url)) {
      const expanded = await io.expand(url.href)
      if (!expanded.ok) {
        return { ok: false, problem: expanded.reason === 'not-found' ? 'short-link-not-found' : 'short-link-unreadable' }
      }
      url = new URL(expanded.url)
    }
    const parsed = parseMapsLink(url)
    return parsed.ok ? parsed : { ok: false, problem: parsed.reason }
  }

  function load(next: ParsedLink | null, itsMode: Mode | null) {
    dropQuestion()
    isDrawing.value = false
    drawing.value = null
    link.value = next
    mode.value = itsMode
    stops.value = next?.stops ?? []
    history.value = []
    original = null
    dropRoute()
  }

  function dropRoute() {
    latestRoute++
    route.value = null
    routeProblem.value = null
    isRouting.value = false
  }

  async function calculate() {
    if (drawing.value) {
      if (mode.value) await finish(io.draw(mode.value, drawing.value))
      return
    }
    const request = prepareRequest(mode.value, stops.value)
    if (!request) return
    original ??= { mode: request.mode, stops: stops.value }
    await finish(io.route(request))
  }

  /** Hasil yang datang setelah permintaan berikutnya dikirim sudah tidak berlaku. */
  async function finish(answer: Promise<DrawnResult>) {
    const run = ++latestRoute
    routeProblem.value = null
    isRouting.value = true
    const result = await answer
    if (run !== latestRoute) return
    isRouting.value = false
    if (result.drawing) drawing.value = result.drawing
    route.value = result.ok ? result.route : null
    routeProblem.value = result.ok ? null : result
  }

  /**
   * Tipe dan permukaan jalan butuh satu permintaan lagi ke server, dan kuota server gratisnya kecil.
   * Karena itu datanya hanya diminta saat user ingin melihatnya.
   */
  async function loadRoads() {
    const asked = route.value
    if (!asked || isReadingRoads.value || roads.value?.ok) return
    roadsAnswer.value = { route: asked, result: null }
    const result = await io.roads(asked)
    if (roadsAnswer.value?.route === asked) roadsAnswer.value = { route: asked, result }
  }

  /** Menjawab pertanyaan mode untuk link atau gambar baru, atau mengganti mode yang sedang dipakai. */
  async function chooseMode(next: Mode) {
    wantsOtherMode.value = false
    if (wantsToDraw.value) {
      load(null, next)
      isDrawing.value = true
      return
    }
    if (linkWithoutMode.value) load(linkWithoutMode.value, next)
    else if (next === mode.value) return
    else mode.value = next
    if (!isDrawing.value) await calculate()
  }

  /** Pertanyaan modenya ditutup tanpa dijawab. */
  function dropQuestion() {
    linkWithoutMode.value = null
    wantsToDraw.value = false
    wantsOtherMode.value = false
  }

  /** Modenya ditanyakan dulu, karena rute dari gambar tidak punya mode bawaan. */
  function startDrawing() {
    dropQuestion()
    wantsToDraw.value = true
  }

  function askMode() {
    dropQuestion()
    wantsOtherMode.value = true
  }

  /** Alasan modenya sedang ditanyakan. null kalau tidak ada pertanyaan. */
  const question = computed(() => {
    if (linkWithoutMode.value) return linkWithoutMode.value.modeIssue ?? 'missing'
    if (wantsToDraw.value) return 'new-drawing'
    return wantsOtherMode.value ? 'other-mode' : null
  })

  async function finishDrawing(finished: Drawing) {
    if (!isDrawing.value || finished.strokes.length === 0) return
    drawing.value = finished
    isDrawing.value = false
    await calculate()
  }

  /** Kembali ke papan gambar. Rute lamanya dibuang karena gambarnya akan berubah. */
  function editDrawing() {
    if (!drawing.value) return
    drawing.value = null
    isDrawing.value = true
    dropRoute()
  }

  async function edit(next: Stop[]) {
    history.value = [...history.value, stops.value]
    stops.value = next
    await calculate()
  }

  const moved = (index: number, pos: LatLon) => stops.value.map((stop, i) => i === index ? { ...stop, pos } : stop)

  /** Menentukan lokasi titik yang koordinatnya tidak ada di link. */
  async function placeStop(index: number, pos: LatLon) {
    stops.value = moved(index, pos)
    await calculate()
  }

  async function moveStop(index: number, pos: LatLon) {
    await edit(moved(index, pos))
  }

  /** Menyisipkan titik geser di ruas yang menghubungkan titik `leg` dan `leg + 1`. */
  async function addVia(leg: number, pos: LatLon) {
    // Selama rute baru dihitung, ruas di garis lama tidak lagi cocok dengan daftar titiknya.
    if (isRouting.value) return
    const via: Stop = { name: '', via: true, pos, guess: null }
    await edit([...stops.value.slice(0, leg + 1), via, ...stops.value.slice(leg + 1)])
  }

  async function removeVia(index: number) {
    if (!stops.value[index]?.via) return
    await edit(stops.value.filter((_, i) => i !== index))
  }

  async function undo() {
    const previous = history.value.at(-1)
    if (!previous) return
    history.value = history.value.slice(0, -1)
    stops.value = previous
    await calculate()
  }

  async function reset() {
    if (!original) return
    mode.value = original.mode
    stops.value = original.stops
    history.value = []
    await calculate()
  }

  function startOver() {
    latestRead++
    isReading.value = false
    linkProblem.value = null
    load(null, null)
  }

  return {
    phase,
    link,
    question,
    linkProblem,
    isReading,
    drawing,
    mode,
    changedFrom,
    stops,
    stopToPlace,
    route,
    routeProblem,
    isRouting,
    roads,
    isReadingRoads,
    canUndo: computed(() => history.value.length > 0),
    // Yang diunduh harus sama dengan garis di peta, jadi tidak boleh saat rutenya sedang berganti.
    canDownload: computed(() => route.value !== null && !isRouting.value),
    readText,
    chooseMode,
    dropQuestion,
    startDrawing,
    askMode,
    finishDrawing,
    editDrawing,
    placeStop,
    moveStop,
    addVia,
    removeVia,
    undo,
    reset,
    retry: calculate,
    loadRoads,
    startOver,
  }
}
