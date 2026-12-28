<script setup lang="ts">
import type { Planner } from '~/lib/planner'
import type { LatLon } from '~/lib/types'
import { mdiDownload } from '@mdi/js'
import { formatClimb, formatKm } from '~/lib/format'
import { buildGpx, gpxFileName } from '~/lib/gpx/build'
import { MODE_LABEL } from '~/lib/modes'
import { stopLetters, whereToLook } from '~/lib/stops'

const props = defineProps<{ planner: Planner }>()
const { link, mode, changedFrom, stops, stopToPlace, route, isRouting, canDownload } = props.planner
const { chooseMode, placeStop, moveStop, addVia } = props.planner

const map = useTemplateRef('map')

const placing = computed(() => {
  const index = stopToPlace.value
  if (index === null) return null
  return { letter: stopLetters(stops.value)[index]!, ...whereToLook(index, stops.value, link.value?.view ?? null) }
})

const modeSource = computed(() => {
  if (changedFrom.value) return `Diganti dari ${MODE_LABEL[changedFrom.value].toLowerCase()}`
  return link.value?.mode ? 'Sesuai mode di link' : 'Mode pilihan Anda'
})

const status = computed(() => {
  if (isRouting.value) return 'Menghitung rute'
  return route.value ? `Rute ${formatKm(route.value.distanceKm)} kilometer siap diunduh` : ''
})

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
  const file = new Blob([buildGpx(route.value, stops.value)], { type: 'application/gpx+xml' })
  const url = URL.createObjectURL(file)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = gpxFileName(route.value.mode, stops.value)
  anchor.click()
  // Safari baru membaca file ini setelah klik selesai, jadi alamatnya tidak boleh langsung dicabut.
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
  savedAs.value = anchor.download
}
</script>

<template>
  <main class="lg:grid lg:h-svh lg:grid-cols-[25rem_1fr] lg:grid-rows-[auto_1fr]">
    <TopBar :planner class="lg:col-span-2" />

    <!--
      Di HP, petanya hanya mengisi sisa layar, supaya jarak, mode, dan tombol unduh terlihat tanpa menggulir.
      Tempatnya sudah tersedia sebelum petanya selesai dimuat, supaya isi di bawahnya tidak melompat.
    -->
    <div class="h-[calc(100svh-25.5rem-var(--badge-room))] min-h-[calc(15rem-var(--badge-room))] border-b-2 border-ink lg:col-start-2 lg:row-start-2 lg:h-auto lg:border-b-0 lg:border-l-2">
      <LazyRouteMap
        ref="map"
        class="size-full"
        :route
        :stops
        :is-routing
        :placing
        :position
        @add-via="addVia"
        @move-stop="moveStop"
      />
    </div>

    <PlaceStop
      v-if="stopToPlace !== null"
      :key="stopToPlace"
      :planner
      :zoom="map?.zoom ?? 0"
      class="lg:col-start-1 lg:row-start-2 lg:overflow-y-auto"
      @confirm="placeStop(stopToPlace, map!.center())"
      @go-to="pos => map?.goTo(pos)"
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
        <StopList :planner />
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
