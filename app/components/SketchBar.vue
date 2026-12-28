<script setup lang="ts">
import type { Place } from '~/lib/places'
import type { Planner } from '~/lib/planner'
import type { LatLon } from '~/lib/types'
import { mdiChevronDown } from '@mdi/js'
import { MODE_LABEL } from '~/lib/modes'

/** Bilah atas di papan gambar: mencari tempat dan mengganti mode. */
defineProps<{ planner: Planner, near: () => LatLon | null }>()
defineEmits<{ goTo: [place: Place] }>()
</script>

<template>
  <header class="relative z-20 flex items-start gap-3 border-b-2 border-ink bg-(--mode) px-4 py-2.5 transition-colors duration-300 lg:gap-6 lg:px-6">
    <SiteMark compact />
    <PlaceSearch :near class="min-w-0 flex-1 lg:max-w-md" @pick="$emit('goTo', $event)" />
    <button type="button" class="btn-side px-2.5 lg:ml-auto lg:px-3.5" @click="planner.askMode()">
      <template v-if="planner.mode.value">
        <ModeIcon :mode="planner.mode.value" class="text-xl" />
        <span class="sr-only lg:not-sr-only">{{ MODE_LABEL[planner.mode.value] }}</span>
      </template>
      <SvgIcon :path="mdiChevronDown" class="-mx-1" />
      <span class="sr-only">Ganti mode</span>
    </button>
  </header>
</template>
