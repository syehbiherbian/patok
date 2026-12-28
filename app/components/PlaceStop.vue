<script setup lang="ts">
import type { Planner } from '~/lib/planner'
import type { LatLon } from '~/lib/types'
import { mdiCrosshairsGps } from '@mdi/js'
import { MODE_LABEL } from '~/lib/modes'
import { stopLetters } from '~/lib/stops'

/** Meminta user menunjukkan lokasi titik yang koordinatnya tidak ada di link. */
const props = defineProps<{ planner: Planner, zoom: number }>()
const emit = defineEmits<{ confirm: [], goTo: [pos: LatLon] }>()

// Dari lebih jauh lagi, satu piksel di layar sudah belasan meter dan titiknya pasti meleset.
const CLOSE_ENOUGH = 13

const { mode, stops, stopToPlace } = props.planner
const index = stopToPlace.value!
const stop = stops.value[index]!
const letter = stopLetters(stops.value)[index]!
const remaining = stops.value.filter(other => !other.pos).length - 1
const role = index === 0 ? 'titik awal' : index === stops.value.length - 1 ? 'tujuan' : 'persinggahan'
const reason = stop.guess
  ? 'Posisinya sekarang hanya perkiraan dan bisa meleset ratusan meter, jadi cocokkan nama jalannya.'
  : stop.name
    ? 'Lokasi persisnya tidak ada di link ini.'
    : `Link ini tidak menyebut ${role}nya.`

const location = ref<'idle' | 'waiting' | 'failed'>('idle')

function findMe() {
  location.value = 'waiting'
  navigator.geolocation.getCurrentPosition(
    ({ coords }) => {
      location.value = 'idle'
      emit('goTo', { lat: coords.latitude, lon: coords.longitude })
    },
    () => location.value = 'failed',
    { enableHighAccuracy: true, timeout: 10_000 },
  )
}
</script>

<template>
  <section class="flex flex-col">
    <div class="flex-1 space-y-4 px-5 py-6 lg:p-6">
      <h1 tabindex="-1" data-view-heading class="text-[1.7rem] leading-tight">Tandai {{ role }}</h1>
      <p v-if="stop.name" class="-mt-2 text-lg leading-snug font-semibold">{{ stop.name }}</p>
      <p class="leading-normal">
        Geser peta sampai ujung bawah patok {{ letter }} tepat di tempatnya. {{ reason }}
      </p>
      <button type="button" class="btn-side" @click="findMe">
        <SvgIcon :path="mdiCrosshairsGps" />
        {{ location === 'waiting' ? 'Mencari lokasi' : 'Ke lokasi saya' }}
      </button>
      <p v-if="location === 'failed'" role="alert" class="leading-normal">
        Lokasi Anda tidak terbaca. Izinkan akses lokasi di browser, atau geser petanya saja.
      </p>
      <p v-if="mode" class="flex items-center gap-2 leading-normal">
        <ModeIcon :mode class="text-xl" />
        Rutenya nanti dihitung untuk {{ MODE_LABEL[mode].toLowerCase() }}.
      </p>
      <p v-if="remaining > 0" class="leading-normal">Setelah ini masih ada {{ remaining }} titik lagi.</p>
    </div>
    <div class="sticky bottom-0 z-10 border-t-2 border-ink bg-paper px-5 pt-3 pb-[calc(1rem+var(--badge-room))] lg:px-6">
      <button type="button" class="btn-main w-full disabled:btn-idle" :disabled="zoom < CLOSE_ENOUGH" @click="emit('confirm')">
        {{ zoom < CLOSE_ENOUGH ? 'Perbesar peta dulu' : 'Sudah pas' }}
      </button>
    </div>
  </section>
</template>
