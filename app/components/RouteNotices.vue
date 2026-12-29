<script setup lang="ts">
import type { Planner } from '~/lib/planner'
import { formatKm } from '~/lib/format'
import { MODE_LABEL } from '~/lib/modes'
import { MAX_KM } from '~/lib/sketch/distance'

const props = defineProps<{ planner: Planner }>()
const { mode, link, drawing, route, routeProblem, retry } = props.planner

const modeName = computed(() => mode.value ? MODE_LABEL[mode.value].toLowerCase() : '')

const failure = computed((): { title: string, text: string, canRetry: boolean } | null => {
  const problem = routeProblem.value
  if (!problem) return null
  switch (problem.reason) {
    case 'too-far':
      return {
        title: `Terlalu jauh untuk ${modeName.value}`,
        text: `Server rute gratis yang dipakai situs ini membatasi ${modeName.value}${problem.limitKm ? ` sampai ${formatKm(problem.limitKm)} km` : ''}. Pecah rutenya jadi beberapa bagian di Google Maps, lalu ubah satu per satu.`,
        canRetry: false,
      }
    case 'too-many-stops':
      return {
        title: 'Titiknya terlalu banyak',
        text: `Server rute gratis yang dipakai situs ini hanya menerima ${problem.maxStops ? `${problem.maxStops} titik` : 'sedikit titik'} per rute, termasuk titik geser. Hapus beberapa titik geser, atau pecah rutenya jadi beberapa bagian di Google Maps.`,
        canRetry: false,
      }
    case 'no-roads':
      return {
        title: `Jalan untuk ${modeName.value} terlalu jarang di sini`,
        text: 'Ubah gambarnya, lalu geser ke daerah yang jalannya lebih rapat.',
        canRetry: false,
      }
    case 'too-big':
      return { title: 'Rutenya terlalu panjang', text: `Paling jauh ${MAX_KM} km. Ubah gambarnya, lalu kurangi jaraknya.`, canRetry: false }
    case 'no-path':
      if (drawing.value) {
        return {
          title: `Gambar ini terputus untuk ${modeName.value}`,
          text: 'Banyak jalannya yang searah atau tidak boleh dibeloki. Geser sedikit gambarnya, atau pilih mode lain.',
          canRetry: false,
        }
      }
      return {
        title: `Tidak ada jalur ${modeName.value} yang tersambung`,
        text: 'Di data OpenStreetMap, titik-titik ini tidak terhubung untuk mode itu. Geser salah satu titiknya di peta.',
        canRetry: false,
      }
    case 'no-road-nearby':
      return {
        title: `Ada titik yang jauh dari jalur ${modeName.value}`,
        text: 'Geser titik itu di peta ke jalan yang terdekat.',
        canRetry: false,
      }
    case 'rate-limited':
      return { title: 'Server rute sedang ramai', text: 'Tunggu sekitar satu menit, lalu coba lagi.', canRetry: true }
    case 'network':
      return { title: 'Server rute tidak menjawab', text: 'Periksa koneksi internet, lalu coba lagi.', canRetry: true }
  }
})

const warnings = computed(() => {
  if (!route.value) return []
  return [
    route.value.mode === 'motor' && route.value.hasToll
    && 'Rute motor ini masih melewati jalan tol. Geser garisnya sampai keluar dari tol.',
    link.value?.pickedAlternative
    && 'Anda memilih rute alternatif di Google Maps. Pilihan itu tidak tersimpan di link, jadi cek garisnya dan geser kalau berbeda.',
  ].filter(text => text !== false && text !== undefined)
})
</script>

<template>
  <div class="empty:hidden">
    <div v-if="failure" role="alert" class="border-2 border-ink bg-white p-4">
      <h2 class="text-lg leading-tight">{{ failure.title }}</h2>
      <p class="mt-2 leading-normal">{{ failure.text }}</p>
      <button v-if="failure.canRetry" type="button" class="btn-side mt-3" @click="retry">Coba lagi</button>
    </div>
    <div v-else-if="warnings.length" class="space-y-3" role="status">
      <p v-for="text in warnings" :key="text" class="border-2 border-ink bg-white p-4 leading-normal">
        {{ text }}
      </p>
    </div>
  </div>
</template>
