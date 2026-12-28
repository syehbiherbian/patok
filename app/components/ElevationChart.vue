<script setup lang="ts">
import type { LatLon, Route } from '~/lib/types'
import { slopeClass, SLOPES } from '~/lib/chart-colors'
import { formatAltitude, formatClimb, formatKm, formatSlope } from '~/lib/format'
import { elevationProfile } from '~/lib/profile'

const props = defineProps<{ route: Route }>()
const emit = defineEmits<{ point: [pos: LatLon | null] }>()

const profile = computed(() => elevationProfile(props.route.line, props.route.distanceKm))
const lastStep = computed(() => (profile.value?.points.length ?? 1) - 1)

const step = ref<number | null>(null)
const active = computed(() => step.value === null ? null : profile.value?.points[step.value] ?? null)
watch(() => props.route, () => step.value = null)
watch(active, point => emit('point', point && { lat: point.lat, lon: point.lon }))

/** Tinggi di grafik, 0 di atas dan 100 di bawah. Dasarnya disisakan sedikit supaya garisnya tidak terpotong. */
function depth(ele: number) {
  const { floor, ceiling } = profile.value!
  return 96 - (ele - floor) / (ceiling - floor) * 92
}

const outline = computed(() => profile.value!.points.map((point, i) => `${i},${depth(point.ele).toFixed(2)}`).join(' '))

/** Potongan grafik yang kemiringannya sekelas, digambar sebagai satu bidang. */
const areas = computed(() => {
  const { points } = profile.value!
  const list: { color: string, from: number, to: number }[] = []
  for (let i = 0; i + 1 < points.length; i++) {
    const { color } = slopeClass((points[i]!.slope + points[i + 1]!.slope) / 2)
    const last = list.at(-1)
    if (last?.color === color) last.to = i + 1
    else list.push({ color, from: i, to: i + 1 })
  }
  return list.map(({ color, from, to }) => ({
    color,
    shape: `${from},100 ${points.slice(from, to + 1).map((point, i) => `${from + i},${depth(point.ele).toFixed(2)}`).join(' ')} ${to},100`,
  }))
})

const plot = useTemplateRef<HTMLElement>('plot')
function follow(event: PointerEvent) {
  const { clientLeft: border, clientWidth: width } = plot.value!
  const along = event.clientX - plot.value!.getBoundingClientRect().left - border
  const share = Math.min(Math.max(along / width, 0), 1)
  step.value = Math.round(share * lastStep.value)
}

/** Setelah jari diangkat, posisinya dibiarkan supaya user bisa menggulir ke peta dan melihatnya. */
function leave(event: PointerEvent) {
  if (event.pointerType === 'mouse') step.value = null
}

const spoken = computed(() => {
  const point = active.value ?? profile.value!.points[0]!
  return `${formatKm(point.km)} km, ketinggian sekitar ${formatAltitude(point.ele)} m, ${formatSlope(point.slope).toLowerCase()}`
})
</script>

<template>
  <section v-if="profile">
    <div class="flex items-center justify-between gap-3">
      <h2 class="text-lg">Elevasi</h2>
      <span v-if="active" class="border-2 border-ink px-2 text-sm leading-5 font-semibold tabular-nums" :style="{ background: slopeClass(active.slope).color }">
        {{ formatSlope(active.slope) }}
      </span>
    </div>
    <p class="mt-1 leading-normal">
      <template v-if="active">Ketinggian sekitar {{ formatAltitude(active.ele) }} m <span class="whitespace-nowrap">di km {{ formatKm(active.km) }}</span></template>
      <template v-else>Naik {{ formatClimb(route.ascentM ?? 0) }} m, turun {{ formatClimb(route.descentM ?? 0) }} m</template>
    </p>

    <div class="mt-3 grid grid-cols-[auto_1fr] gap-x-2 text-sm leading-none tabular-nums">
      <div class="flex flex-col justify-between text-right" aria-hidden="true">
        <span>{{ formatAltitude(profile.ceiling) }} m</span>
        <span>{{ formatAltitude(profile.floor) }} m</span>
      </div>
      <!-- Menggeser jari ke samping membaca grafik, ke atas dan bawah tetap menggulir halaman. -->
      <div
        ref="plot"
        class="relative h-32 cursor-crosshair touch-pan-y border-2 border-ink bg-white select-none has-focus-visible:outline-3 has-focus-visible:outline-offset-3 has-focus-visible:outline-ink"
        @pointerdown="follow"
        @pointermove="follow"
        @pointerleave="leave"
      >
        <svg class="absolute inset-0 size-full" :viewBox="`0 0 ${lastStep} 100`" preserveAspectRatio="none" aria-hidden="true">
          <polygon v-for="(area, i) in areas" :key="i" :points="area.shape" :fill="area.color" shape-rendering="crispEdges" />
          <polyline :points="outline" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round" vector-effect="non-scaling-stroke" />
        </svg>
        <template v-if="active && step !== null">
          <span class="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 bg-ink" :style="{ left: `${step / lastStep * 100}%` }" />
          <span
            class="pointer-events-none absolute size-3.5 -translate-1/2 rounded-full border-3 border-ink bg-white"
            :style="{ left: `${step / lastStep * 100}%`, top: `${depth(active.ele)}%` }"
          />
        </template>
        <!-- Pengganti mouse untuk keyboard dan pembaca layar. -->
        <input
          type="range"
          class="pointer-events-none absolute inset-0 size-full opacity-0"
          aria-label="Posisi di sepanjang rute"
          :aria-valuetext="spoken"
          min="0"
          :max="lastStep"
          :value="step ?? 0"
          @input="step = Number(($event.target as HTMLInputElement).value)"
          @blur="step = null"
        >
      </div>
      <div class="col-start-2 mt-2 flex justify-between" aria-hidden="true">
        <span>0 km</span>
        <span>{{ formatKm(profile.points.at(-1)!.km) }} km</span>
      </div>
    </div>
    <ul class="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-sm leading-tight" aria-label="Arti warna kemiringan">
      <li v-for="slope in SLOPES" :key="slope.label" class="flex items-center gap-1.5">
        <span class="size-3.5 border-2 border-ink" :style="{ background: slope.color }" aria-hidden="true" />{{ slope.label }}
      </li>
    </ul>
  </section>
</template>
