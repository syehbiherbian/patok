<script setup lang="ts">
import type { Planner } from '~/lib/planner'
import type { ModeIssue } from '~/lib/types'
import { mdiClose } from '@mdi/js'
import { MODE_COLOR, MODE_LABEL, MODES } from '~/lib/modes'

/** Menanyakan mode untuk link yang tidak menyebutnya, di atas halaman yang sedang terbuka. */
const props = defineProps<{ planner: Planner }>()
const { linkWithoutMode, chooseMode, dropLinkWithoutMode } = props.planner

const REASONS: Record<ModeIssue, string> = {
  missing: 'Link ini tidak menyebut mode perjalanannya, jadi Anda yang memilih.',
  unknown: 'Mode perjalanan di link ini tidak dikenali, jadi Anda yang memilih.',
  unsupported: 'Link ini memakai angkutan umum atau pesawat, yang tidak bisa diubah jadi GPX di sini. Pilih mode lain untuk titik-titiknya.',
}

const id = useId()
const reason = REASONS[linkWithoutMode.value?.modeIssue ?? 'missing']
const dialog = useTemplateRef('dialog')

onMounted(() => dialog.value!.showModal())
</script>

<template>
  <!-- Klik di luar modal dikirim browser ke elemen dialog itu sendiri. -->
  <dialog
    ref="dialog"
    :aria-labelledby="`${id}-title`"
    :aria-describedby="`${id}-reason`"
    class="m-auto mb-4 w-[calc(100%-2rem)] max-w-md border-2 border-ink bg-paper text-ink shadow-hard transition duration-150 backdrop:bg-ink/50 backdrop:transition-opacity backdrop:duration-150 sm:mb-auto starting:translate-y-4 starting:opacity-0 starting:backdrop:opacity-0"
    @close="dropLinkWithoutMode"
    @click.self="dialog!.close()"
  >
    <div class="p-5">
      <div class="flex items-start justify-between gap-3">
        <h2 :id="`${id}-title`" tabindex="-1" autofocus class="text-[1.4rem] leading-tight">Rutenya untuk apa?</h2>
        <button type="button" class="-my-2 -mr-2.5 grid size-11 shrink-0 place-items-center text-2xl" aria-label="Tutup" @click="dialog!.close()">
          <SvgIcon :path="mdiClose" />
        </button>
      </div>
      <p :id="`${id}-reason`" class="mt-2 leading-normal">{{ reason }}</p>
    </div>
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
  </dialog>
</template>
