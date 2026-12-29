<script setup lang="ts">
import type { GeoJSONSource, MapMouseEvent } from 'maplibre-gl'
import type { Board } from '~/lib/sketch/board'
import type { Box } from '~/lib/sketch/drawing'
import type { Tool } from '~/lib/sketch/tools'
import type { LatLon, Mode, Route, Stop } from '~/lib/types'
import { LngLatBounds, Map as MapLibreMap, Marker, NavigationControl, setWorkerUrl } from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import { nearestOnRoute } from '~/lib/geo'
import { INK, mapStyle } from '~/lib/map-style'
import { MODE_COLOR } from '~/lib/modes'
import { boxOf } from '~/lib/sketch/drawing'
import { toLatLon as fromPlane, pixelsPerUnit, toPlane } from '~/lib/sketch/plane'
import { INDONESIA, labelStops, stopLetters } from '~/lib/stops'
import { StopPost } from '#components'
import { h, render } from 'vue'
import 'maplibre-gl/dist/maplibre-gl.css'

const PADDING = { top: 60, right: 48, bottom: 40, left: 48 }
/** Di papan gambar, kotak pengaturnya tidak boleh tertutup tombol di kiri dan kanan atau atribusi di bawah. */
const BOARD_PADDING = { top: 26, right: 72, bottom: 72, left: 72 }
/** Rute dari gambar yang sudah jadi, dengan satu penanda di tempat mulainya. */
const DRAWN_PADDING = { top: 52, right: 40, bottom: 34, left: 28 }
/** Tinggi satu patok di layar, dan setengah lebarnya. */
const POST_PX = { height: 50, side: 18 }
const REVEAL_MS = 1100
/** Gambar yang lebih kecil dari bagian layar ini sulit dilihat jalan-jalannya. */
const TOO_SMALL = 0.35

const props = defineProps<{
  route: Route | null
  stops: Stop[]
  isRouting: boolean
  /** Titik yang sedang ditentukan lokasinya. Petanya digeser di bawah pin yang diam di tengah. */
  placing: { letter: string, center: LatLon, zoom: number } | null
  /** Titik yang sedang ditunjuk di grafik elevasi. */
  position: LatLon | null
  mode: Mode | null
  /** Papan gambar, kalau rutenya berasal dari gambar. Garisnya tidak bisa digeser. */
  board: Board | null
  /** Alat yang sedang dipakai di papan gambar. null di luar papan gambar. */
  tool: Tool | null
}>()

const emit = defineEmits<{
  addVia: [leg: number, pos: LatLon]
  moveStop: [index: number, pos: LatLon]
}>()

const box = useTemplateRef<HTMLElement>('box')
const zoom = ref(0)
const isUnsupported = ref(false)

// Objek MapLibre sengaja tidak reaktif: Vue tidak perlu, dan tidak boleh, membungkusnya.
let map: MapLibreMap | undefined
/** Sama dengan `map`, untuk lapisan gambar yang baru dipasang setelah petanya ada. */
const readyMap = shallowRef<MapLibreMap>()
let markers: Marker[] = []
let grip: Marker | undefined
let positionMarker: Marker | undefined
let gripLeg = 0
let isDragging = false
let isStyleReady = false

const toLatLon = ({ lat, lng }: { lat: number, lng: number }): LatLon => ({ lat, lon: lng })
const toLngLat = ({ lat, lon }: LatLon): [number, number] => [lon, lat]

defineExpose({
  zoom,
  /** Bagian peta yang tidak tertutup apa pun, di bidang gambar. Kalau petanya masih terbang, ditunggu sampai diam. */
  async view() {
    if (map!.isMoving()) await map!.once('moveend')
    return clearView()
  },
  center: () => toLatLon(map!.getCenter()),
  isVisible: (pos: LatLon) => map!.getBounds().contains(toLngLat(pos)),
  goTo: (pos: LatLon, zoom = 16) => map?.flyTo({ center: toLngLat(pos), zoom, duration: 1400 }),
  goToArea: ([west, north, east, south]: [number, number, number, number]) =>
    map?.fitBounds([west, south, east, north], { padding: PADDING, duration: 1400 }),
  /** Menggeser kamera kalau ada bagian gambar yang tidak terlihat, atau kalau gambar yang baru ditaruh tampak terlalu kecil. */
  showSketch,
})

onMounted(() => {
  setWorkerUrl(workerUrl)
  try {
    map = new MapLibreMap({
      container: box.value!,
      style: mapStyle(),
      ...startingCamera(),
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
      attributionControl: { compact: false },
      locale: {
        'Map.Title': 'Peta rute',
        'NavigationControl.ZoomIn': 'Perbesar peta',
        'NavigationControl.ZoomOut': 'Perkecil peta',
      },
    })
  }
  catch {
    isUnsupported.value = true
    return
  }
  map.touchZoomRotate.disableRotation()
  map.keyboard.disableRotation()
  map.addControl(new NavigationControl({ showCompass: false }), 'top-right')

  zoom.value = map.getZoom()
  map.on('zoomend', () => zoom.value = map!.getZoom())
  map.on('style.load', () => {
    isStyleReady = true
    drawRoute()
  })
  addGrip(map)
  addPositionMarker(map)
  drawMarkers()
  readyMap.value = markRaw(map)
})

onBeforeUnmount(() => {
  readyMap.value = undefined
  map?.remove()
})

/** Di papan gambar, yang terlihat adalah rute hasil pencocokan. Selama server menghitung, rute itu diredupkan. */
const line = computed((): LatLon[] => {
  if (props.route && !props.tool) return props.route.line
  return props.tool || props.isRouting ? props.board?.route.value ?? [] : []
})

watch(() => props.route, (route, previous) => {
  // Setelah itu kameranya dibiarkan, karena user mungkin sedang mengedit dari dekat.
  if (!route || previous) return
  fit(props.board ? [...route.line, ...positions()] : route.line)
  if (props.board) reveal(MODE_COLOR[route.mode])
})
watch([line, () => props.isRouting, () => props.mode], drawRoute)
watch(() => props.stops, drawMarkers)
// Kembali dari rute yang sudah jadi, atau gambarnya mau diatur padahal sebagian ada di luar layar.
watch(() => props.tool, async (tool, previous) => {
  if (!tool || !props.board) return
  await nextTick()
  map?.resize()
  if (previous) showSketch()
  else fit(corners())
})

function clearView(): Box {
  const { clientWidth, clientHeight } = map!.getContainer()
  const { top, right, bottom, left } = BOARD_PADDING
  const [start, end] = [map!.unproject([left, top]), map!.unproject([clientWidth - right, clientHeight - bottom])]
  const [a, b] = [toPlane(toLatLon(start)), toPlane(toLatLon(end))]
  return { left: a.x, top: a.y, right: b.x, bottom: b.y }
}

function showSketch(isResized = false) {
  if (!map || !props.board || props.board.isEmpty.value) return
  // Posisi baru bisa ketemu saat user sedang menggeser petanya sendiri. Petanya jangan direbut dari jarinya.
  if (map.dragPan.isActive() || map.touchZoomRotate.isActive()) return
  const view = clearView()
  const { left, top, right, bottom } = sketchBox(props.board, pixelsPerUnit(map.getZoom()))
  const isOutside = left < view.left || top < view.top || right > view.right || bottom > view.bottom
  const share = Math.max((right - left) / (view.right - view.left), (bottom - top) / (view.bottom - view.top))
  if (isOutside || (isResized && share < TOO_SMALL)) {
    fit([fromPlane({ x: left, y: top }), fromPlane({ x: right, y: bottom })])
  }
}

/** Kotak yang memuat gambarnya, beserta patok A kalau gambarnya berangkat dari sana. */
function sketchBox({ drawing }: Board, scale = Infinity): Box {
  const { strokes, start } = drawing.value
  if (!start) return boxOf(strokes)
  const { x, y } = toPlane(start.pos)
  const side = POST_PX.side / scale
  return boxOf([...strokes, [{ x: x - side, y: y - POST_PX.height / scale }, { x: x + side, y }]])
}
watch(() => props.position, (position) => {
  if (position) positionMarker?.setLngLat(toLngLat(position))
  if (positionMarker) positionMarker.getElement().hidden = !position
})
watch(() => props.placing, (placing) => {
  drawMarkers()
  if (placing) map?.flyTo({ center: toLngLat(placing.center), zoom: placing.zoom })
})

function startingCamera() {
  if (props.placing) return { center: toLngLat(props.placing.center), zoom: props.placing.zoom }
  const known = props.route?.line ?? (props.board ? corners() : positions())
  if (known.length === 0) return { center: toLngLat(INDONESIA.center), zoom: INDONESIA.zoom }
  return { bounds: boundsOf(known), fitBoundsOptions: { padding: padding(), maxZoom: 16 } }
}

const positions = () => props.stops.flatMap(stop => stop.pos ?? [])

/** Dua sudut yang memuat gambarnya. */
function corners(): LatLon[] {
  if (!props.board || props.board.isEmpty.value) return []
  const { left, top, right, bottom } = sketchBox(props.board)
  return [fromPlane({ x: left, y: top }), fromPlane({ x: right, y: bottom })]
}

const padding = () => props.tool ? BOARD_PADDING : props.board ? DRAWN_PADDING : PADDING

function boundsOf(points: LatLon[]) {
  return points.reduce((bounds, point) => bounds.extend(toLngLat(point)), new LngLatBounds())
}

function fit(points: LatLon[]) {
  if (points.length === 0) return
  map?.fitBounds(boundsOf(points), { padding: padding(), maxZoom: 16, duration: 700 })
}

function setLine(source: 'route' | 'draft', points: LatLon[], color = '') {
  if (!isStyleReady) return
  map!.getSource<GeoJSONSource>(source)!.setData({
    type: 'FeatureCollection',
    features: points.length < 2
      ? []
      : [{
          type: 'Feature',
          properties: { color },
          geometry: { type: 'LineString', coordinates: points.map(toLngLat) },
        }],
  })
}

function drawRoute() {
  hideGrip()
  if (!isStyleReady) return
  // Warnanya mengikuti rute yang digambar, bukan mode yang baru dipilih dan belum selesai dihitung.
  const mode = props.tool ? props.mode : props.route?.mode ?? props.mode
  setLine('route', line.value, mode ? MODE_COLOR[mode] : '')
  const opacity = props.isRouting ? 0.35 : 1
  map!.setPaintProperty('route', 'line-opacity', opacity)
  map!.setPaintProperty('route-edge', 'line-opacity', opacity)
}

/** Menggambar garisnya dari titik mulai sampai selesai, supaya arah jalannya terlihat. */
function reveal(color: string) {
  if (!isStyleReady || matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const start = performance.now()
  const paint = (share: number | null) => {
    for (const [layer, ink] of [['route', color], ['route-edge', INK]] as const) {
      map!.setPaintProperty(layer, 'line-gradient', share === null ? undefined : ['step', ['line-progress'], ink, share, 'transparent'])
    }
  }
  const frame = (now: number) => {
    // Halamannya bisa saja sudah berganti, atau rutenya dihitung ulang.
    if (!readyMap.value) return
    const share = (now - start) / REVEAL_MS
    if (share >= 1 || !props.route) return paint(null)
    paint(Math.max(0.001, 1 - (1 - share) ** 2))
    requestAnimationFrame(frame)
  }
  paint(0.001)
  requestAnimationFrame(frame)
}

function drawMarkers() {
  if (!map) return
  markers.forEach(marker => marker.remove())
  const letters = stopLetters(props.stops)
  const labels = labelStops(props.stops)
  markers = props.stops.flatMap((stop, i) => {
    if (!stop.pos) return []
    const marker = new Marker({
      element: createMarkerElement(letters[i] ?? null, labels[i]!),
      anchor: stop.via ? 'center' : 'bottom',
      draggable: props.placing === null && !props.board,
    })
    watchDrag(marker, i - 1, i + 1, pos => emit('moveStop', i, pos))
    return marker.setLngLat(toLngLat(stop.pos)).addTo(map!)
  })
}

function createMarkerElement(letter: string | null, label: string) {
  const element = document.createElement('div')
  element.dataset.stop = letter ?? 'via'
  element.setAttribute('role', 'img')
  element.setAttribute('aria-label', letter ? `${letter}: ${label}` : label)
  element.className = letter ? 'stop-marker' : 'via-marker'
  // Goresan boleh dimulai tepat di patoknya.
  if (props.tool) element.classList.add('pointer-events-none')
  if (letter) render(h(StopPost, { letter }), element)
  return element
}

/** Menggambar garis bantu ke dua titik tetangga selama digeser. Rute baru dihitung saat dilepas. */
function watchDrag(marker: Marker, before: number, after: number, onDrop: (pos: LatLon) => void) {
  marker.on('dragstart', () => isDragging = true)
  marker.on('drag', () => {
    const [from, to] = [props.stops[before]?.pos, props.stops[after]?.pos]
    setLine('draft', [from, toLatLon(marker.getLngLat()), to].flatMap(pos => pos ?? []))
  })
  marker.on('dragend', () => {
    isDragging = false
    setLine('draft', [])
    onDrop(toLatLon(marker.getLngLat()))
  })
}

/**
 * Pegangan untuk menggeser garis. Dengan mouse, pegangannya mengikuti kursor di sepanjang garis.
 * Dengan jari, pegangannya muncul di tempat garis diketuk, supaya menggeser peta tidak mengubah rute.
 */
function addGrip(map: MapLibreMap) {
  const element = document.createElement('div')
  element.className = 'via-marker'
  element.dataset.grip = ''
  element.hidden = true
  grip = new Marker({ element, draggable: true }).setLngLat([0, 0]).addTo(map)

  map.on('mousemove', followLine)
  map.on('click', (event) => {
    if (props.placing) map.easeTo({ center: event.lngLat })
  })

  grip.on('dragstart', () => isDragging = true)
  grip.on('drag', () => setLine('draft', [
    props.stops[gripLeg]!.pos!,
    toLatLon(grip!.getLngLat()),
    props.stops[gripLeg + 1]!.pos!,
  ]))
  grip.on('dragend', () => {
    isDragging = false
    setLine('draft', [])
    hideGrip()
    emit('addVia', gripLeg, toLatLon(grip!.getLngLat()))
  })
}

function addPositionMarker(map: MapLibreMap) {
  const element = document.createElement('div')
  element.className = 'position-marker'
  element.dataset.position = ''
  element.hidden = true
  positionMarker = new Marker({ element }).setLngLat([0, 0]).addTo(map)
}

/**
 * Dipanggil saat mouse bergerak, dan juga saat layar diketuk karena browser meniru mouse di situ.
 * `mouseleave` milik layer tidak bisa dipakai: pegangan yang muncul di bawah kursor ikut memicunya.
 */
function followLine(event: MapMouseEvent) {
  if (isDragging) return
  const isOverStop = (event.originalEvent.target as Element).closest('[data-stop]') !== null
  const canEdit = isStyleReady && props.route && !props.board && !props.isRouting && !props.placing && !isOverStop
  if (!canEdit || map!.queryRenderedFeatures(event.point, { layers: ['route-grip'] }).length === 0) {
    return hideGrip()
  }
  const hit = nearestOnRoute(props.route!, toLatLon(event.lngLat))
  gripLeg = hit.leg
  grip!.setLngLat(toLngLat(hit.pos)).getElement().hidden = false
}

/** Setelah layar diketuk, browser juga mengirim event keluar. Pegangannya harus tetap ada untuk digeser. */
function onPointerLeave(event: PointerEvent) {
  if (event.pointerType === 'mouse') hideGrip()
}

function hideGrip() {
  if (grip && !isDragging) grip.getElement().hidden = true
}
</script>

<template>
  <div class="relative isolate overflow-hidden" :class="{ 'has-post': tool }" @pointerleave="onPointerLeave">
    <div ref="box" class="size-full" />
    <SketchLayer v-if="readyMap && board" :map="readyMap" :board :tool />

    <div v-if="placing" class="stop-marker pointer-events-none absolute bottom-1/2 left-1/2 -translate-x-1/2" data-pin>
      <StopPost :letter="placing.letter" />
    </div>

    <p v-if="isUnsupported" class="absolute inset-0 grid place-content-center p-6 text-center font-medium">
      Peta tidak bisa ditampilkan karena browser ini tidak mendukung WebGL 2. GPX-nya tetap bisa diunduh.
    </p>
  </div>
</template>

<style>
.stop-marker {
  z-index: 2;
  padding-bottom: 9px;
}

/* Batang kecil di bawah patok. Ujungnya menunjuk lokasi yang tepat. */
.stop-marker::after {
  position: absolute;
  bottom: 0;
  left: calc(50% - 2px);
  width: 4px;
  height: 9px;
  background: var(--color-ink);
  content: '';
}

.via-marker {
  width: 22px;
  height: 22px;
  border: 5px solid var(--color-ink);
  border-radius: 50%;
  background: var(--color-white);
}

.position-marker {
  z-index: 3;
  width: 20px;
  height: 20px;
  border: 4px solid var(--color-white);
  border-radius: 50%;
  background: var(--color-ink);
  outline: 2px solid var(--color-ink);
  pointer-events: none;
}

/* Daerah sentuhnya lebih besar daripada gambarnya. */
.via-marker::before,
.stop-marker::before {
  position: absolute;
  inset: -12px;
  border-radius: inherit;
  content: '';
}

.stop-marker::before {
  inset: -5px;
}

.maplibregl-marker-draggable {
  cursor: grab;
}

.maplibregl-map {
  font: inherit;
}

.maplibregl-map .maplibregl-ctrl-group {
  border: 2px solid var(--color-ink);
  border-radius: 0;
  box-shadow: none;
}

.maplibregl-map .maplibregl-ctrl-group button {
  width: 2.75rem;
  height: 2.75rem;
}

.maplibregl-map .maplibregl-ctrl-group button + button {
  border-top: 2px solid var(--color-ink);
}

/* Di HP, patok kilometer papan gambar berdiri di pojok kiri bawah peta. */
@media (width < 64rem) {
  .has-post .maplibregl-ctrl-bottom-right {
    max-width: calc(100% - 8rem);
    text-align: right;
  }
}

.maplibregl-map .maplibregl-ctrl-attrib {
  background: var(--color-white);
  font-size: 0.72rem;
  line-height: 1.5;
}
</style>
