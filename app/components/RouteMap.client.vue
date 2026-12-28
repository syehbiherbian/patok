<script setup lang="ts">
import type { GeoJSONSource, MapMouseEvent } from 'maplibre-gl'
import type { LatLon, Route, Stop } from '~/lib/types'
import { LngLatBounds, Map as MapLibreMap, Marker, NavigationControl, setWorkerUrl } from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import { nearestOnRoute } from '~/lib/geo'
import { mapStyle } from '~/lib/map-style'
import { MODE_COLOR } from '~/lib/modes'
import { labelStops, stopLetters } from '~/lib/stops'
import { StopPost } from '#components'
import { h, render } from 'vue'
import 'maplibre-gl/dist/maplibre-gl.css'

const PADDING = { top: 60, right: 48, bottom: 40, left: 48 }

const props = defineProps<{
  route: Route | null
  stops: Stop[]
  isRouting: boolean
  /** Titik yang sedang ditentukan lokasinya. Petanya digeser di bawah pin yang diam di tengah. */
  placing: { letter: string, center: LatLon, zoom: number } | null
  /** Titik yang sedang ditunjuk di grafik elevasi. */
  position: LatLon | null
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
  center: () => toLatLon(map!.getCenter()),
  goTo: (pos: LatLon) => map?.flyTo({ center: toLngLat(pos), zoom: 16 }),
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
})

onBeforeUnmount(() => map?.remove())

watch(() => props.route, (route, previous) => {
  drawRoute()
  // Setelah itu kameranya dibiarkan, karena user mungkin sedang mengedit dari dekat.
  if (route && !previous) fit(route.line)
})
watch(() => props.isRouting, drawRoute)
watch(() => props.stops, drawMarkers)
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
  const known = props.route?.line ?? props.stops.flatMap(stop => stop.pos ?? [])
  return { bounds: boundsOf(known), fitBoundsOptions: { padding: PADDING, maxZoom: 16 } }
}

function boundsOf(points: LatLon[]) {
  return points.reduce((bounds, point) => bounds.extend(toLngLat(point)), new LngLatBounds())
}

function fit(points: LatLon[]) {
  map?.fitBounds(boundsOf(points), { padding: PADDING, maxZoom: 16, duration: 700 })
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
  setLine('route', props.route?.line ?? [], props.route ? MODE_COLOR[props.route.mode] : '')
  const opacity = props.isRouting ? 0.35 : 1
  map!.setPaintProperty('route', 'line-opacity', opacity)
  map!.setPaintProperty('route-edge', 'line-opacity', opacity)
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
      draggable: props.placing === null,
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
  const canEdit = isStyleReady && props.route && !props.isRouting && !props.placing && !isOverStop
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
  <div class="relative isolate overflow-hidden" @pointerleave="onPointerLeave">
    <div ref="box" class="size-full" />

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

.maplibregl-map .maplibregl-ctrl-attrib {
  background: var(--color-white);
  font-size: 0.72rem;
  line-height: 1.5;
}
</style>
