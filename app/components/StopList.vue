<script setup lang="ts">
import type { Planner } from '~/lib/planner'
import { labelStops, stopLetters } from '~/lib/stops'

const props = defineProps<{ planner: Planner }>()
const { stops, route, canUndo, removeVia, undo, reset } = props.planner

const rows = computed(() => {
  const labels = labelStops(stops.value)
  const letters = stopLetters(stops.value)
  return stops.value.map((stop, i) => ({ via: stop.via, label: labels[i]!, letter: letters[i] ?? null }))
})
</script>

<template>
  <div>
    <h2 class="text-lg">Titik yang dilewati</h2>
    <ol class="mt-1">
      <li
        v-for="(row, i) in rows"
        :key="i"
        class="flex min-h-14 items-center gap-3 border-ink/20 py-2 not-last:border-b"
      >
        <span class="flex w-9 shrink-0 justify-center" aria-hidden="true">
          <StopPost v-if="row.letter" :letter="row.letter" />
          <span v-else class="size-4 rounded-full border-3 border-ink bg-white" />
        </span>
        <span class="min-w-0 flex-1 leading-snug" :class="{ 'font-semibold': !row.via }">{{ row.label }}</span>
        <button v-if="row.via" type="button" class="btn-side" @click="removeVia(i)">
          Hapus<span class="sr-only"> titik ke-{{ i + 1 }}</span>
        </button>
      </li>
    </ol>
    <p v-if="route" class="mt-3 leading-normal">
      <span class="pointer-coarse:hidden">Rutenya kurang pas? Geser garisnya di peta.</span>
      <span class="not-pointer-coarse:hidden">Rutenya kurang pas? Ketuk garisnya di peta, lalu geser titik yang muncul.</span>
    </p>
    <div v-if="canUndo" class="mt-3 flex flex-wrap gap-3">
      <button type="button" class="btn-side" @click="undo">Urungkan</button>
      <button type="button" class="btn-side" @click="reset">Kembali ke rute awal</button>
    </div>
  </div>
</template>
