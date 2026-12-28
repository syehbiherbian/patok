<script setup lang="ts">
import type { MapSpot, Place } from '~/lib/places'
import type { Planner } from '~/lib/planner'
import type { Board } from '~/lib/sketch/board'
import { mdiChevronDown } from '@mdi/js'
import { MODE_LABEL } from '~/lib/modes'
import { startLabel } from '~/lib/stops'

/** Bilah atas di papan gambar: mencari tempat mulainya dan mengganti mode. */
const props = defineProps<{ planner: Planner, board: Board, near: () => MapSpot }>()
defineEmits<{ goTo: [place: Place] }>()
const { start, setStart } = props.board
</script>

<template>
  <header class="relative z-20 flex items-start gap-3 border-b-2 border-ink bg-(--mode) px-4 py-2.5 transition-colors duration-300 lg:gap-6 lg:px-6">
    <SiteMark compact />
    <PlaceSearch :near :picked="start && startLabel(start)" class="min-w-0 flex-1 lg:max-w-md" @pick="$emit('goTo', $event)" @clear="setStart(null)" />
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
