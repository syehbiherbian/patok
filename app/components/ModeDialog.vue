<script setup lang="ts">
import type { Planner } from '~/lib/planner'
import { MODE_COLOR, MODE_LABEL, MODES } from '~/lib/modes'

/** Menanyakan mode di atas halaman yang sedang terbuka, untuk link yang tidak menyebutnya atau untuk gambar. */
const props = defineProps<{ planner: Planner }>()
const { question, chooseMode, dropQuestion } = props.planner

const REASONS: Record<NonNullable<typeof question.value>, string> = {
  'missing': 'Link ini tidak menyebut mode perjalanannya, jadi Anda yang memilih.',
  'unknown': 'Mode perjalanan di link ini tidak dikenali, jadi Anda yang memilih.',
  'unsupported': 'Link ini memakai angkutan umum atau pesawat, yang tidak bisa diubah jadi GPX di sini. Pilih mode lain untuk titik-titiknya.',
  'new-drawing': 'Gambarnya hanya akan memakai jalan yang boleh dilewati mode ini.',
  'other-mode': 'Rutenya dicocokkan ulang dengan jalan untuk mode yang Anda pilih.',
}

const reason = REASONS[question.value ?? 'missing']
</script>

<template>
  <ModalDialog title="Rutenya untuk apa?" :reason @close="dropQuestion">
    <button
      v-for="option in MODES"
      :key="option"
      type="button"
      class="flex w-full items-stretch border-t-2 border-ink bg-white text-left font-display text-lg hover:bg-(--mode) focus-visible:-outline-offset-5 active:bg-(--mode)"
      :style="{ '--mode': MODE_COLOR[option] }"
      @click="chooseMode(option)"
    >
      <span class="grid h-15 w-16 shrink-0 place-items-center border-r-2 border-ink bg-(--mode) text-2xl"><ModeIcon :mode="option" /></span>
      <span class="self-center px-4">{{ MODE_LABEL[option] }}</span>
    </button>
  </ModalDialog>
</template>
