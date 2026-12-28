<script setup lang="ts">
import type { Planner } from '~/lib/planner'
import type { Board } from '~/lib/sketch/board'
import type { Box, Drawing } from '~/lib/sketch/drawing'
import type { Tool } from '~/lib/sketch/tools'
import type { LatLon } from '~/lib/types'
import { mdiAutoFix, mdiChevronLeft, mdiChevronRight, mdiCrosshairsGps, mdiCursorMove, mdiFormatText, mdiHeartOutline, mdiPencil, mdiRefresh } from '@mdi/js'
import { formatKm } from '~/lib/format'
import { pin } from '~/lib/sketch/drawing'
import { drawShape, drawText } from '~/lib/sketch/shapes'
import { RECOGNIZABLE } from '~/lib/sketch/snap'
import { MIN_ZOOM } from '~/lib/sketch/tools'
import { startLabel } from '~/lib/stops'

/** Alat gambar di bawah peta, dan di sampingnya pada layar lebar. */
const props = defineProps<{ planner: Planner, board: Board, zoom: number, view: () => Box, isVisible: (pos: LatLon) => boolean }>()
const emit = defineEmits<{ locate: [pos: LatLon, accuracyM: number], placed: [] }>()
const tool = defineModel<Tool>('tool', { required: true })
const { answer, drawing, start, isEmpty, spots, isFinding, findProblem, replace, retry, findSpots, goToSpot } = props.board

// Bentuk siap pakai hanya digeser sedikit, supaya tetap di tempat yang dipilih user. Yang berangkat dari
// patok A boleh lebih jauh, karena tempatnya sudah dipegang patoknya.
const NEARBY = 0.2
const AROUND = 0.45

const { state: location, find } = useMyLocation()
const isFar = computed(() => props.zoom < MIN_ZOOM)
const picking = ref<'shape' | 'text' | null>(null)

const tools = computed(() => [
  { label: 'Pensil', icon: mdiPencil, isOn: tool.value === 'pencil', isOff: false, use: () => tool.value = 'pencil' },
  { label: 'Geser', icon: mdiCursorMove, isOn: tool.value === 'move', isOff: false, use: () => tool.value = 'move' },
  { label: 'Bentuk', icon: mdiHeartOutline, isOn: null, isOff: isFar.value, use: () => picking.value = 'shape' },
  { label: 'Tulisan', icon: mdiFormatText, isOn: null, isOff: isFar.value, use: () => picking.value = 'text' },
])

function place(ready: Drawing) {
  picking.value = null
  tool.value = 'move'
  replace(ready)
  emit('placed')
  void findSpots(ready.start ? AROUND : NEARBY, true)
}
/** Bentuknya berangkat dari patok A, kecuali kalau user sudah menggeser petanya ke tempat lain. */
const placeNew = (ready: Drawing) =>
  place(start.value && props.isVisible(start.value.pos) ? pin(ready, start.value, Infinity) : ready)
const moveToStart = () => place(pin(drawing.value, start.value!, Infinity))

const snap = computed(() => answer.value?.ok ? answer.value : null)
const isRecognizable = computed(() => snap.value !== null && snap.value.similarity >= RECOGNIZABLE)

// Di HP pesannya paling panjang tiga baris di samping tombolnya, supaya tinggi panel ini tetap.
const PROBLEMS = {
  'no-roads': 'Tidak ada jalan di sini',
  'too-big': 'Terlalu besar, kecilkan dulu',
  'offline': 'Data jalannya gagal diunduh',
}
const problem = computed(() => answer.value?.ok === false ? answer.value.reason : null)
const message = computed(() => {
  if (findProblem.value === 'too-big') return 'Terlalu besar untuk pencarian'
  if (findProblem.value) return PROBLEMS[findProblem.value]
  if (isFar.value && tool.value === 'pencil') return 'Perbesar peta untuk menggambar'
  if (problem.value) return PROBLEMS[problem.value]
  if (!snap.value) return 'Mencari jalannya'
  return isRecognizable.value ? `Mirip ${Math.round(snap.value.similarity * 100)}%` : 'Jalannya terlalu jarang'
})

/** Satu garis bisa diperbaiki sebagian dengan menggambar di atasnya. */
const isElsewhere = computed(() => start.value !== null && !drawing.value.start)
const canRedraw = computed(() => tool.value === 'pencil' && !isFar.value && isRecognizable.value && !findProblem.value && drawing.value.strokes.length === 1)

/** Kalau unduhannya gagal, tombol pencariannya jadi tombol untuk mencoba lagi yang gagal itu. */
const isOffline = computed(() => (findProblem.value ?? problem.value) === 'offline')
const isTooBig = computed(() => (findProblem.value ?? problem.value) === 'too-big')
const search = () => isOffline.value && !findProblem.value ? retry() : findSpots(AROUND)

const spotCount = computed(() => spots.value?.list.length ?? 0)
const turnSpot = (by: number) => goToSpot((spots.value!.index + by + spotCount.value) % spotCount.value)
</script>

<template>
  <section v-if="isEmpty && isFar" class="flex flex-col">
    <div class="flex-1 px-5 pt-5 pb-4 lg:p-6">
      <h1 tabindex="-1" data-view-heading class="text-[1.7rem] leading-tight">Mau gambar di mana?</h1>
      <p v-if="location === 'failed'" role="alert" class="mt-2 leading-normal">
        Lokasi Anda tidak terbaca. Izinkan akses lokasi di browser, atau cari nama tempatnya di atas.
      </p>
      <p v-else class="mt-2 leading-normal">Cari tempat mulainya di atas, atau perbesar petanya sampai jalan-jalannya terlihat.</p>
    </div>
    <div class="px-4 pb-[calc(1rem+var(--badge-room))] lg:px-6 lg:pb-6">
      <button type="button" class="btn-main w-full" @click="find((pos, accuracyM) => emit('locate', pos, accuracyM))">
        <SvgIcon :path="mdiCrosshairsGps" />
        {{ location === 'waiting' ? 'Mencari lokasi' : 'Ke lokasi saya' }}
      </button>
    </div>
  </section>

  <section v-else class="flex flex-col gap-3 px-4 pt-3 pb-[calc(1rem+var(--badge-room))] lg:gap-6 lg:p-6">
    <!-- Tinggi baris ini tetap di HP. Kalau petanya berubah ukuran, cubitan yang sedang berjalan akan batal. -->
    <div v-if="isEmpty" class="min-h-15">
      <template v-if="start">
        <h1 tabindex="-1" data-view-heading class="truncate text-lg leading-tight lg:text-[1.7rem] lg:whitespace-normal">Mulai dari {{ startLabel(start) }}</h1>
        <p class="mt-0.5 text-sm leading-tight lg:mt-3 lg:text-base lg:leading-snug">
          Gambar dari patok A, atau pilih Bentuk.
          <span class="not-pointer-coarse:hidden max-[21.5rem]:hidden">Dua jari untuk menggeser peta.</span>
        </p>
      </template>
      <template v-else-if="tool === 'pencil'">
        <h1 tabindex="-1" data-view-heading class="text-lg leading-tight lg:text-[1.7rem]">
          <span class="not-pointer-coarse:hidden">Gambar pakai satu jari</span>
          <span class="pointer-coarse:hidden">Tahan dan tarik untuk menggambar</span>
        </h1>
        <p class="mt-1 leading-snug lg:mt-3">
          <span class="not-pointer-coarse:hidden">Dua jari untuk menggeser peta.</span>
          <span class="pointer-coarse:hidden">Untuk memindahkan petanya, pakai alat Geser.</span>
        </p>
      </template>
      <template v-else>
        <h1 tabindex="-1" data-view-heading class="text-lg leading-tight lg:text-[1.7rem]">Geser peta ke tempatnya</h1>
        <p class="mt-1 leading-snug lg:mt-3">Lalu pakai Pensil, Bentuk, atau Tulisan.</p>
      </template>
    </div>
    <template v-else>
      <h1 tabindex="-1" data-view-heading class="sr-only">Papan gambar</h1>
      <div class="flex min-h-15 items-center gap-3 lg:contents">
        <!-- Di HP patoknya berdiri di tepi atas panel ini, di atas petanya. -->
        <div class="contents lg:flex lg:items-end lg:gap-4 lg:border-b-2 lg:border-ink">
          <p class="patok absolute bottom-full left-4 w-24 text-center lg:static lg:-mb-0.5 lg:w-32 lg:shrink-0">
            <span class="patok-cap flex h-9 items-end justify-center pb-0.5 leading-none lg:h-14 lg:pb-1.5 lg:text-xl">km</span>
            <span class="patok-body flex h-11 items-center justify-center text-2xl leading-none tracking-tight lg:h-18 lg:text-[2.5rem]">
              <template v-if="snap">{{ formatKm(snap.lengthM / 1000) }}</template>
              <span v-else aria-hidden="true" class="animate-pulse">...</span>
            </span>
          </p>
          <div class="min-w-0 flex-1 leading-tight lg:pb-3">
            <p role="status" class="font-semibold lg:text-xl">{{ message }}</p>
            <button v-if="isElsewhere" type="button" class="-my-1.5 py-1.5 text-left text-sm leading-tight underline underline-offset-2 lg:text-base" @click="moveToStart">Pindah ke patok A</button>
            <p v-else-if="canRedraw" class="mt-0.5 text-sm leading-tight max-[21.5rem]:hidden lg:mt-2 lg:text-base">Timpa garisnya untuk memperbaiki</p>
            <p v-else-if="start" class="mt-0.5 line-clamp-2 text-sm leading-tight lg:mt-2 lg:text-base">Mulai dari {{ startLabel(start) }}</p>
          </div>
        </div>
        <div v-if="spotCount > 1" class="flex shrink-0 items-center border-2 border-ink bg-white lg:justify-between">
          <button type="button" class="grid size-11 place-items-center text-2xl hover:bg-sun active:bg-sun" aria-label="Posisi sebelumnya" @click="turnSpot(-1)"><SvgIcon :path="mdiChevronLeft" /></button>
          <span class="px-0.5 text-sm font-semibold whitespace-nowrap">Posisi {{ spots!.index + 1 }}/{{ spotCount }}</span>
          <button type="button" class="grid size-11 place-items-center text-2xl hover:bg-sun active:bg-sun" aria-label="Posisi berikutnya" @click="turnSpot(1)"><SvgIcon :path="mdiChevronRight" /></button>
        </div>
        <button v-else type="button" class="btn-side shrink-0 px-3" :disabled="isFinding || isTooBig" @click="search">
          <SvgIcon :path="isOffline ? mdiRefresh : mdiAutoFix" :class="{ 'animate-pulse': isFinding }" />
          {{ isFinding ? 'Mencari' : isOffline ? 'Coba lagi' : 'Cari posisi pas' }}
        </button>
      </div>
    </template>
    <div role="group" aria-label="Alat gambar" class="grid grid-cols-4 border-2 border-ink">
      <button
        v-for="option in tools"
        :key="option.label"
        type="button"
        class="flex min-h-14 flex-col items-center justify-center gap-0.5 border-ink text-sm font-semibold not-last:border-r-2 disabled:text-ink/35"
        :class="option.isOn ? 'bg-(--mode) shadow-[inset_0_-5px_0_0_var(--color-ink)]' : 'bg-white enabled:hover:bg-paper'"
        :aria-pressed="option.isOn ?? undefined"
        :aria-haspopup="option.isOn === null ? 'dialog' : undefined"
        :disabled="option.isOff"
        @click="option.use"
      >
        <SvgIcon :path="option.icon" class="text-xl" />
        {{ option.label }}
      </button>
    </div>
    <button type="button" class="btn-main w-full disabled:btn-idle" :disabled="!snap" @click="planner.finishDrawing(drawing)">Jadikan rute</button>

    <ShapeDialog v-if="picking === 'shape'" @pick="shape => placeNew(drawShape(shape, view()))" @close="picking = null" />
    <TextDialog v-if="picking === 'text'" @write="text => placeNew(drawText(text, view()))" @close="picking = null" />
  </section>
</template>
