<script setup lang="ts">
import type { Planner } from '~/lib/planner'
import type { RoadShare } from '~/lib/types'
import { ROAD_COLOR } from '~/lib/chart-colors'
import { formatKm, formatShare } from '~/lib/format'

const props = defineProps<{ planner: Planner }>()
const { roads, isReadingRoads, isRouting, loadRoads } = props.planner

const heading = useTemplateRef<HTMLElement>('heading')
const id = useId()

const failure = computed(() => {
  if (!roads.value || roads.value.ok) return null
  return roads.value.reason === 'rate-limited'
    ? 'Server rute sedang ramai. Tunggu sekitar satu menit, lalu coba lagi.'
    : 'Data jalannya tidak bisa dimuat. Rute dan GPX-nya tidak terpengaruh.'
})

const groups = computed(() => {
  if (!roads.value?.ok) return []
  const { kinds, surfaces } = roads.value.roads
  return [{ title: 'Tipe jalan', rows: withShare(kinds) }, { title: 'Permukaan', rows: withShare(surfaces) }]
})

function withShare(list: RoadShare[]) {
  const total = list.reduce((sum, { km }) => sum + km, 0)
  return list.map(({ label, km }) => ({ label, km, share: km / total }))
}

async function load() {
  await loadRoads()
  await nextTick()
  // Tombolnya sudah hilang, jadi fokusnya dipindahkan ke isi yang menggantikannya.
  if (roads.value?.ok) heading.value?.focus({ preventScroll: true })
}
</script>

<template>
  <section>
    <h2 ref="heading" tabindex="-1" class="text-lg">Jalan yang dilewati</h2>
    <template v-if="groups.length">
      <div v-for="(group, i) in groups" :key="group.title" class="mt-3">
        <h3 :id="`${id}-${i}`" class="font-semibold">{{ group.title }}</h3>
        <ul :aria-labelledby="`${id}-${i}`" class="mt-2 space-y-3">
          <li v-for="row in group.rows" :key="row.label">
            <div class="flex items-baseline gap-3 leading-snug tabular-nums">
              <span class="min-w-0 flex-1">{{ row.label }}</span>
              <span class="shrink-0">{{ formatKm(row.km) }} km</span>
              <span class="w-11 shrink-0 text-right font-semibold">{{ formatShare(row.share) }}</span>
            </div>
            <div class="mt-1 h-3 border-2 border-ink bg-white" aria-hidden="true">
              <div class="h-full" :class="{ 'border-r-2 border-ink': row.share < 0.99 }" :style="{ width: `${row.share * 100}%`, background: ROAD_COLOR[row.label] }" />
            </div>
          </li>
        </ul>
      </div>
      <p class="mt-4 text-sm leading-normal">
        Dari data OpenStreetMap. Permukaan yang belum dicatat di sana ditebak dari tipe jalannya, jadi anggap sebagai perkiraan.
      </p>
    </template>
    <template v-else>
      <p v-if="failure" role="alert" class="mt-2 leading-normal">{{ failure }}</p>
      <button type="button" class="btn-side mt-3 disabled:btn-idle" :disabled="isReadingRoads || isRouting" @click="load">
        {{ isReadingRoads ? 'Memuat data jalan' : failure ? 'Coba lagi' : 'Lihat tipe dan permukaan jalan' }}
      </button>
    </template>
  </section>
</template>
