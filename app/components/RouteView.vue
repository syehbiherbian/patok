<script setup lang="ts">
import type { Planner } from '~/lib/planner'
import type { Place } from '~/lib/places'
import type { Board } from '~/lib/sketch/board'
import type { Tool } from '~/lib/sketch/tools'
import type { LatLon, Stop } from '~/lib/types'
import { mdiDownload, mdiPencil, mdiRedo, mdiTrashCanOutline, mdiUndo } from '@mdi/js'
import { formatClimb, formatKm } from '~/lib/format'
import { buildGpx, gpxFileName } from '~/lib/gpx/build'
import { MODE_LABEL } from '~/lib/modes'
import { similarity } from '~/lib/sketch/similarity'
import { toPlane } from '~/lib/sketch/plane'
import { stopLetters, whereToLook } from '~/lib/stops'

const props = defineProps<{ planner: Planner, board: Board }>()
const { phase, link, drawing, mode, changedFrom, stops, stopToPlace, route, isRouting, canDownload } = props.planner
const { chooseMode, placeStop, moveStop, addVia } = props.planner
const { canUndo, canRedo, undo, redo, clear, isEmpty } = props.board

const map = useTemplateRef('map')

const tool = ref<Tool>('pencil')
const isSketch = computed(() => phase.value === 'draw' || drawing.value !== null)
/** Rute dari gambar tidak punya titik bernama. Yang ditandai hanya tempat mulainya. */
const shownStops = computed((): Stop[] => {
  if (!isSketch.value) return stops.value
  const start = phase.value === 'map' && route.value?.line[0]
  return start ? [{ name: 'Titik mulai', via: false, pos: start, guess: null }] : []
})

// Dari jarak ini gambar selebar layar HP jadi rute yang wajar: lari di bawah 15 km, atau lebih jauh
// kalau berkendara.
const sketchZoom = computed(() => mode.value === 'jalan' ? 13.3 : 12.5)
/** Kota langsung didekati supaya bisa segera digambari. Yang seluas provinsi ditampilkan utuh dulu. */
const WIDE_DEGREES = 0.5
const goToPlace = ({ pos, extent }: Place) => steer((map) => {
  if (extent && Math.max(extent[2] - extent[0], extent[1] - extent[3]) > WIDE_DEGREES) map.goToArea(extent)
  else map.goTo(pos, sketchZoom.value)
})

/** Petanya dimuat belakangan, jadi tujuan yang dipilih sebelum itu disimpan dulu. */
type MapView = NonNullable<typeof map.value>
let waiting: ((map: MapView) => void) | null = null
function steer(move: (map: MapView) => void) {
  if (map.value) move(map.value)
  else waiting = move
}
watch(map, (ready) => {
  if (ready) waiting?.(ready)
  waiting = null
})
// Posisi yang baru ditemukan bisa berada di luar layar.
watch(props.board.isFlying, isFlying => isFlying || map.value?.showSketch())
const closeSketch = () => history.back()
const zoom = computed(() => map.value?.zoom ?? 0)
const near = () => zoom.value > 8 ? map.value!.center() : null

const placing = computed(() => {
  const index = stopToPlace.value
  if (index === null) return null
  return { letter: stopLetters(stops.value)[index]!, ...whereToLook(index, stops.value, link.value?.view ?? null) }
})

const modeSource = computed(() => {
  if (drawing.value) return route.value ? `Mirip ${Math.round(likeness(route.value.line, drawing.value.strokes) * 100)}% dengan gambarnya` : 'Dari gambar Anda'
  if (changedFrom.value) return `Diganti dari ${MODE_LABEL[changedFrom.value].toLowerCase()}`
  return link.value?.mode ? 'Sesuai mode di link' : 'Mode pilihan Anda'
})

const status = computed(() => {
  if (isRouting.value) return 'Menghitung rute'
  return route.value ? `Rute ${formatKm(route.value.distanceKm)} kilometer siap diunduh` : ''
})

function likeness(line: LatLon[], strokes: { x: number, y: number }[][]) {
  return similarity(Float64Array.from(line.flatMap((point) => {
    const { x, y } = toPlane(point)
    return [x, y]
  })), strokes)
}

// Titik yang sedang ditunjuk di grafik elevasi.
const position = shallowRef<LatLon | null>(null)
const savedAs = ref('')
watch(route, () => {
  savedAs.value = ''
  position.value = null
})

/** Isinya diambil dari rute yang sama dengan yang digambar di peta. */
function download() {
  if (!route.value) return
  const title = drawing.value ? drawing.value.name || 'Gambar rute' : undefined
  const file = new Blob([buildGpx(route.value, stops.value, title)], { type: 'application/gpx+xml' })
  const url = URL.createObjectURL(file)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = gpxFileName(route.value.mode, stops.value, title)
  anchor.click()
  // Safari baru membaca file ini setelah klik selesai, jadi alamatnya tidak boleh langsung dicabut.
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
  savedAs.value = anchor.download
}
</script>

<template>
  <main class="lg:grid lg:h-svh lg:grid-cols-[25rem_1fr] lg:grid-rows-[auto_1fr]" :class="{ 'max-lg:flex max-lg:h-svh max-lg:flex-col': phase === 'draw' }">
    <SketchBar v-if="phase === 'draw'" :planner :near class="lg:col-span-2" @go-to="goToPlace" />
    <TopBar v-else :planner class="lg:col-span-2" />

    <!--
      Di HP, petanya hanya mengisi sisa layar, supaya jarak, mode, dan tombol unduh terlihat tanpa menggulir.
      Tempatnya sudah tersedia sebelum petanya selesai dimuat, supaya isi di bawahnya tidak melompat.
    -->
    <div
      class="relative border-b-2 border-ink lg:col-start-2 lg:row-start-2 lg:h-auto lg:border-b-0 lg:border-l-2"
      :class="phase === 'draw' ? 'min-h-0 flex-1' : 'h-[calc(100svh-25.5rem-var(--badge-room))] min-h-[calc(15rem-var(--badge-room))]'"
    >
      <LazyRouteMap
        ref="map"
        class="size-full"
        :route
        :stops="shownStops"
        :is-routing
        :placing
        :position
        :mode
        :board="isSketch ? board : null"
        :tool="phase === 'draw' ? tool : null"
        @add-via="addVia"
        @move-stop="moveStop"
      />
      <div v-if="phase === 'draw' && (canUndo || canRedo)" class="absolute top-2.5 left-2.5 grid border-2 border-ink bg-white text-xl *:grid *:size-11 *:place-items-center *:not-last:border-b-2 *:not-last:border-ink *:hover:bg-sun *:active:bg-sun *:disabled:bg-white *:disabled:text-ink/30">
        <button type="button" aria-label="Urungkan" :disabled="!canUndo" @click="undo"><SvgIcon :path="mdiUndo" /></button>
        <button type="button" aria-label="Ulangi" :disabled="!canRedo" @click="redo"><SvgIcon :path="mdiRedo" /></button>
        <button type="button" aria-label="Hapus gambar" :disabled="isEmpty" @click="clear"><SvgIcon :path="mdiTrashCanOutline" /></button>
      </div>
    </div>

    <SketchPanel
      v-if="phase === 'draw'"
      v-model:tool="tool"
      :planner
      :board
      :zoom
      :view="() => map!.view()"
      class="relative lg:col-start-1 lg:row-start-2 lg:overflow-y-auto"
      @go-to="pos => steer(map => map.goTo(pos, sketchZoom))"
    />

    <PlaceStop
      v-else-if="stopToPlace !== null"
      :key="stopToPlace"
      :planner
      :zoom
      class="lg:col-start-1 lg:row-start-2 lg:overflow-y-auto"
      @confirm="placeStop(stopToPlace, map!.center())"
      @go-to="pos => steer(map => map.goTo(pos))"
    />

    <section v-else class="flex flex-col lg:col-start-1 lg:row-start-2 lg:overflow-y-auto">
      <p role="status" class="sr-only">{{ status }}</p>
      <div class="flex flex-1 flex-col gap-6 px-5 py-6 lg:p-6">
        <div class="flex items-end gap-4 border-b-2 border-ink">
          <KmPost :km="route?.distanceKm ?? null" :is-routing class="-mb-0.5" />
          <div class="min-w-0 pb-3">
            <h1 tabindex="-1" data-view-heading class="text-[1.7rem] leading-none">{{ mode && MODE_LABEL[mode] }}</h1>
            <p class="mt-2 leading-tight">{{ modeSource }}</p>
            <p v-if="route && route.ascentM !== null && !isRouting" class="mt-1 leading-tight">Naik sekitar {{ formatClimb(route.ascentM) }} m</p>
          </div>
        </div>
        <RouteNotices :planner />
        <ModeSwitch v-if="mode" :mode @choose="chooseMode" />
        <button v-if="drawing" type="button" class="btn-side w-full" @click="closeSketch">
          <SvgIcon :path="mdiPencil" /> Ubah gambar
        </button>
        <StopList v-else :planner />
        <template v-if="route">
          <!-- Sama seperti garis di peta, isinya dari rute lama sampai yang baru selesai dihitung. -->
          <ElevationChart :route :class="{ 'opacity-35': isRouting }" @point="position = $event" />
          <RoadSummary :planner />
        </template>
      </div>

      <div v-if="route || isRouting" class="sticky bottom-0 z-10 border-t-2 border-ink bg-paper px-5 pt-3 pb-[calc(1rem+var(--badge-room))] lg:px-6">
        <button type="button" class="btn-main w-full disabled:btn-idle" :disabled="!canDownload" @click="download">
          <SvgIcon v-if="canDownload" :path="mdiDownload" />
          {{ canDownload ? 'Unduh GPX' : 'Menghitung rute' }}
        </button>
        <p v-if="savedAs" role="status" class="mt-2 text-sm leading-snug break-words">
          Terunduh sebagai {{ savedAs }}. Di Garmin Connect, impor lewat menu Courses.
        </p>
      </div>

      <SiteFooter class="border-t-2 border-ink px-5 py-6 lg:p-6" />
    </section>
  </main>
</template>
