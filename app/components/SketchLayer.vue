<script setup lang="ts">
import type { Map as MapLibreMap } from 'maplibre-gl'
import type { Board } from '~/lib/sketch/board'
import type { Drawing, Move } from '~/lib/sketch/drawing'
import type { Point } from '~/lib/sketch/plane'
import type { Tool } from '~/lib/sketch/tools'
import { mdiResize } from '@mdi/js'
import { addStroke, boxOf, centerOf, closeLoop, moveByHand, pin, simplify, tieEnds, transformPoint } from '~/lib/sketch/drawing'
import { pixelsPerUnit, toPlane } from '~/lib/sketch/plane'
import { MIN_ZOOM } from '~/lib/sketch/tools'

/** Gambar user di atas peta, beserta pensil dan kotak untuk menggeser, memutar, dan membesarkannya. */
const props = defineProps<{ map: MapLibreMap, board: Board, tool: Tool | null }>()
const { drawing, start: place, show, keep, cancel } = props.board

// Semuanya dalam piksel layar.
const JOIN = 26
const MIN_STEP = 2.5
const SMOOTHING = 1.1
const FRAME_GAP = 14
/** Patok A, dihitung dari ujung bawahnya: setengah lebarnya dan tingginya. */
const POST = { side: 22, height: 56 }
/** Lebih dekat dari ini ke porosnya, gerakan kecil di pegangan sudah memutar gambarnya terlalu jauh. */
const MIN_LEVER = 64

const host = props.map.getCanvasContainer()
const layer = useTemplateRef<HTMLElement>('layer')

/** Bagian bidang peta yang sedang terlihat. */
const view = shallowRef(readView())
function readView() {
  const { clientWidth, clientHeight } = props.map.getContainer()
  const scale = pixelsPerUnit(props.map.getZoom())
  const { lat, lng } = props.map.getCenter()
  const center = toPlane({ lat, lon: lng })
  return { scale, left: center.x - clientWidth / 2 / scale, top: center.y - clientHeight / 2 / scale }
}
const updateView = () => view.value = readView()
onMounted(() => {
  props.map.on('move', updateView)
  props.map.on('resize', updateView)
})
onBeforeUnmount(() => {
  props.map.off('move', updateView)
  props.map.off('resize', updateView)
  props.map.doubleClickZoom.enable()
})
// Cubitan kecil yang cepat dianggap MapLibre sebagai ketukan dua jari, lalu petanya malah mengecil.
watch(() => props.tool, (tool) => {
  if (tool) props.map.doubleClickZoom.disable()
  else props.map.doubleClickZoom.enable()
}, { immediate: true })

const toScreen = ({ x, y }: Point): Point => ({ x: (x - view.value.left) * view.value.scale, y: (y - view.value.top) * view.value.scale })
function planeAt(event: PointerEvent): Point {
  const box = props.map.getContainer().getBoundingClientRect()
  return { x: view.value.left + (event.clientX - box.left) / view.value.scale, y: view.value.top + (event.clientY - box.top) / view.value.scale }
}

// Koordinat bidang terlalu besar untuk SVG, jadi garisnya ditulis relatif terhadap titik pertamanya.
const origin = computed(() => drawing.value.strokes[0]?.[0] ?? { x: 0, y: 0 })
const lines = computed(() => drawing.value.strokes.map(stroke =>
  stroke.map(({ x, y }, i) => `${i ? 'L' : 'M'}${(x - origin.value.x).toFixed(1)} ${(y - origin.value.y).toFixed(1)}`).join('')))
const placement = computed(() => {
  const { x, y } = toScreen(origin.value)
  return `matrix(${view.value.scale} 0 0 ${view.value.scale} ${x} ${y})`
})

const canDraw = computed(() => props.tool === 'pencil' && view.value.scale >= pixelsPerUnit(MIN_ZOOM))
const isDrawing = ref(false)
const isClosing = ref(false)
/** Titik tempat rutenya mulai. Selama belum ada gambarnya, titiknya di tempat yang dipilih user. */
const dot = computed(() => {
  const first = drawing.value.strokes[0]?.[0] ?? (place.value && toPlane(place.value.pos))
  return props.tool && first ? toScreen(first) : null
})

// Pensil.
let pencil = -1
let stroke: Point[] = []
let base: Drawing = drawing.value

/** Satu jari untuk menggambar, jadi petanya baru diberi tahu begitu ada jari kedua. */
let isMapGesture = false
function passToMap(event: TouchEvent) {
  if (event.touches.length > 1) isMapGesture = true
  if (!isMapGesture) event.stopPropagation()
  if (event.touches.length === 0) isMapGesture = false
}

function press(event: PointerEvent) {
  if (!canDraw.value) return
  if (!event.isPrimary) return stopDrawing()
  if (event.button !== 0) return
  pencil = event.pointerId
  layer.value!.setPointerCapture(pencil)
  base = drawing.value
  stroke = [planeAt(event)]
}

function draw(event: PointerEvent) {
  if (event.pointerId !== pencil) return
  const { scale } = view.value
  // Titik di antara dua frame. Di sebagian browser daftarnya tidak ada, atau kosong.
  const steps = event.getCoalescedEvents?.() ?? []
  for (const step of steps.length > 0 ? steps : [event]) {
    const point = planeAt(step)
    const last = stroke.at(-1)!
    if (Math.hypot(point.x - last.x, point.y - last.y) * scale >= MIN_STEP) stroke.push(point)
  }
  // Ketukan dan awal cubitan dua jari belum dianggap goresan.
  if (stroke.length < 4) return
  isDrawing.value = true
  const changed = finished(stroke)
  if (changed.isLoop && !isClosing.value) navigator.vibrate?.(12)
  isClosing.value = changed.isLoop
  show(changed)
}

function lift(event: PointerEvent) {
  if (event.pointerId !== pencil) return
  if (isDrawing.value) {
    show(finished(simplify(stroke, SMOOTHING / view.value.scale)))
    keep()
  }
  pencil = -1
  isDrawing.value = isClosing.value = false
}

function stopDrawing() {
  if (pencil < 0) return
  pencil = -1
  isDrawing.value = isClosing.value = false
  cancel()
}

function finished(points: Point[]) {
  const reach = JOIN / view.value.scale
  if (!place.value) return closeLoop(addStroke(base, points, reach), reach)
  const anchor = anchorOf(base)
  const tied = tieEnds(points, anchor, point => isAtPost(point) || Math.hypot(point.x - anchor.x, point.y - anchor.y) <= reach)
  return pin(closeLoop(addStroke(base, tied, reach), reach), place.value, EXACT, anchor)
}

// Tempat mulai. Rutenya bisa berangkat dari jalan di dekatnya, jadi titik pertama gambar yang sudah
// terpasang tidak selalu tepat di patoknya.
/** Selisih pembulatan, dalam satuan bidang. */
const EXACT = 0.5
const anchorOf = ({ start, strokes }: Drawing) => start ? strokes[0]![0]! : toPlane(place.value!.pos)

function isAtPost(point: Point) {
  const post = toScreen(toPlane(place.value!.pos))
  const { x, y } = toScreen(point)
  return Math.hypot(x - post.x, y - post.y) <= JOIN || (Math.abs(x - post.x) <= POST.side && y <= post.y && y >= post.y - POST.height)
}

// Kotak untuk mengatur. Ikut miring saat gambarnya diputar, dan kembali tegak kalau gambarnya berganti.
const corners = shallowRef<Point[]>([])
/** Sudut tempat pegangannya: kanan bawah, atau kiri atas kalau patok A ada di dekat kanan bawah. */
const handleCorner = shallowRef<0 | 2>(2)
let framed: Drawing | null = null
watch([drawing, () => props.tool], () => {
  if (drawing.value === framed) return
  framed = drawing.value
  if (drawing.value.strokes.length === 0) {
    corners.value = []
    return
  }
  const { left, top, right, bottom } = boxOf(drawing.value.strokes)
  corners.value = [{ x: left, y: top }, { x: right, y: top }, { x: right, y: bottom }, { x: left, y: bottom }]
  placeHandle()
}, { immediate: true })

function placeHandle() {
  const { x, y } = corners.value[2]!
  const pivot = drawing.value.start && anchorOf(drawing.value)
  handleCorner.value = pivot && Math.hypot(x - pivot.x, y - pivot.y) * view.value.scale < MIN_LEVER ? 0 : 2
}

/** Kotaknya di layar, sedikit di luar gambarnya. */
const frame = computed(() => {
  if (props.tool !== 'move' || corners.value.length === 0) return null
  const [a, b, c, d] = corners.value.map(toScreen) as [Point, Point, Point, Point]
  const across = unit(a, b)
  const down = unit(a, d, { x: -across.y, y: across.x })
  const push = ({ x, y }: Point, i: number, j: number) => ({ x: x + (across.x * i + down.x * j) * FRAME_GAP, y: y + (across.y * i + down.y * j) * FRAME_GAP })
  return [push(a, -1, -1), push(b, 1, -1), push(c, 1, 1), push(d, -1, 1)]
})
function unit(from: Point, to: Point, fallback: Point = { x: 1, y: 0 }): Point {
  const length = Math.hypot(to.x - from.x, to.y - from.y)
  return length < 0.01 ? fallback : { x: (to.x - from.x) / length, y: (to.y - from.y) / length }
}

const fingers = new Map<number, Point>()
let from: Point[] = []
let isTurning = false
let startCorners: Point[] = []

function grab(event: PointerEvent, isHandle: boolean) {
  if (event.button !== 0) return
  fingers.clear()
  isTurning = isHandle
  holdMap(true)
  window.addEventListener('pointerdown', addFinger, true)
  window.addEventListener('pointermove', moveFinger)
  window.addEventListener('pointerup', dropFinger)
  window.addEventListener('pointercancel', dropFinger)
  addFinger(event)
}

/** Selama gambarnya dipegang, petanya diam. */
function holdMap(isHeld: boolean) {
  const { dragPan, touchZoomRotate } = props.map
  if (isHeld) {
    dragPan.disable()
    touchZoomRotate.disable()
    return
  }
  dragPan.enable()
  touchZoomRotate.enable()
  touchZoomRotate.disableRotation()
}

function addFinger(event: PointerEvent) {
  if (fingers.has(event.pointerId) || fingers.size === 2) return
  fingers.set(event.pointerId, planeAt(event))
  rebase()
}

/** Jumlah jarinya berubah, jadi gerakan berikutnya dihitung dari keadaan yang sekarang. */
function rebase() {
  base = drawing.value
  startCorners = corners.value
  from = [...fingers.values()]
}

function moveFinger(event: PointerEvent) {
  if (!fingers.has(event.pointerId)) return
  fingers.set(event.pointerId, planeAt(event))
  const move = moveBetween(from, [...fingers.values()])
  const moved = moveByHand(base, move)
  framed = attach(moved)
  // Magnetnya hanya menggeser, jadi bingkainya cukup ikut digeser sejauh itu.
  const [free, held] = [boxOf(moved.strokes), boxOf(framed.strokes)]
  corners.value = startCorners.map((corner) => {
    const { x, y } = transformPoint(corner, move)
    return { x: x + held.left - free.left, y: y + held.top - free.top }
  })
  show(framed)
}

/** Gambar yang digeser sampai ke dekat tempat mulainya menempel di sana seperti magnet. */
function attach(moved: Drawing) {
  if (!place.value) return moved
  const held = pin(moved, place.value, JOIN / view.value.scale, anchorOf(base))
  if (held.start && !drawing.value.start) navigator.vibrate?.(12)
  return held
}

function moveBetween(before: Point[], now: Point[]): Move {
  const [a, b] = before as [Point, Point?]
  const [p, q] = now as [Point, Point?]
  if (b && q) return turn({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, a, b, p, q)
  if (isTurning) {
    const middle = base.start ? anchorOf(base) : centerOf(boxOf([startCorners]))
    return turn(middle, middle, a, middle, p)
  }
  return { pivot: a, dx: p.x - a.x, dy: p.y - a.y, angle: 0, scale: 1 }
}

/** Gerakan yang membawa pasangan titik a-b ke p-q. */
function turn(pivot: Point, a: Point, b: Point, p: Point, q: Point): Move {
  const angle = Math.atan2(q.y - p.y, q.x - p.x) - Math.atan2(b.y - a.y, b.x - a.x)
  const scale = Math.hypot(q.x - p.x, q.y - p.y) / Math.max(Math.hypot(b.x - a.x, b.y - a.y), 1)
  const moved = transformPoint(a, { pivot, dx: 0, dy: 0, angle, scale })
  return { pivot, dx: p.x - moved.x, dy: p.y - moved.y, angle, scale }
}

function dropFinger(event: PointerEvent) {
  if (!fingers.delete(event.pointerId)) return
  if (fingers.size > 0) return rebase()
  letGo()
  placeHandle()
  keep()
}

function letGo() {
  holdMap(false)
  window.removeEventListener('pointerdown', addFinger, true)
  window.removeEventListener('pointermove', moveFinger)
  window.removeEventListener('pointerup', dropFinger)
  window.removeEventListener('pointercancel', dropFinger)
}
onBeforeUnmount(() => {
  if (fingers.size > 0) letGo()
})
</script>

<template>
  <Teleport :to="host">
    <div
      ref="layer"
      data-sketch
      class="absolute inset-0 z-1 touch-none"
      :class="canDraw ? 'cursor-crosshair' : 'pointer-events-none'"
      @pointerdown="press"
      @pointermove="draw"
      @pointerup="lift"
      @pointercancel="stopDrawing"
      @touchstart="passToMap"
      @touchmove="passToMap"
      @touchend="passToMap"
      @touchcancel="passToMap"
      @mousedown.left.stop
      @dblclick.stop
    >
      <svg class="pointer-events-none size-full overflow-visible" fill="none" aria-hidden="true">
        <g :transform="placement" stroke-linecap="round" stroke-linejoin="round">
          <path v-for="(d, i) in lines" :key="i" :d vector-effect="non-scaling-stroke" class="sketch-line" :class="{ 'is-quiet': !isDrawing }" />
        </g>
        <circle v-if="dot" :cx="dot.x" :cy="dot.y" :r="isClosing ? 13 : 6" class="fill-sun stroke-ink transition-[r] duration-150" stroke-width="3" />
        <g v-if="frame" class="pointer-events-auto">
          <polygon
            :points="frame.map(({ x, y }) => `${x},${y}`).join(' ')"
            data-sketch-frame
            class="cursor-move fill-transparent stroke-ink"
            stroke-width="2"
            stroke-dasharray="7 6"
            @pointerdown.prevent="grab($event, false)"
            @mousedown.stop
            @touchstart.stop
          />
          <g
            :transform="`translate(${frame[handleCorner]!.x} ${frame[handleCorner]!.y})`"
            data-sketch-handle
            class="cursor-nwse-resize"
            @pointerdown.prevent="grab($event, true)"
            @mousedown.stop
            @touchstart.stop
          >
            <circle r="26" class="fill-transparent" />
            <circle r="17" class="fill-white stroke-ink" stroke-width="2.5" />
            <path :d="mdiResize" transform="translate(-10 -10) scale(0.8333)" class="fill-ink" />
          </g>
        </g>
      </svg>
    </div>
  </Teleport>
</template>

<style>
.sketch-line {
  stroke: var(--color-ink);
  stroke-width: 4;
  transition: opacity 0.2s;
}

/* Setelah jarinya diangkat, rutenya yang harus menonjol. */
.sketch-line.is-quiet {
  stroke-width: 2.5;
  stroke-dasharray: 1 6;
  opacity: 0.75;
}
</style>
