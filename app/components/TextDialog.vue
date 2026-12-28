<script setup lang="ts">
import { layText, writable } from '~/lib/sketch/shapes'

const emit = defineEmits<{ write: [text: string], close: [] }>()

/** Lebih panjang dari ini hurufnya terlalu kecil untuk mengikuti jalan. */
const MAX_LENGTH = 10

const inputId = useId()
const text = ref('')
const written = computed(() => writable(text.value).trim())
const strokes = computed(() => layText(text.value))
const width = computed(() => Math.max(10, ...strokes.value.flat().map(({ x }) => x)))
/** Huruf yang diketik tapi tidak ada bentuknya. */
const isDropping = computed(() => writable(text.value).length < [...text.value].length)
</script>

<template>
  <ModalDialog title="Tulis nama atau kata" @close="$emit('close')">
    <form class="px-5 pb-5" @submit.prevent="written && emit('write', text)">
      <label :for="inputId" class="sr-only">Tulisannya</label>
      <div class="flex">
        <input
          :id="inputId"
          v-model="text"
          type="text"
          :maxlength="MAX_LENGTH"
          enterkeyhint="done"
          autocomplete="off"
          autocapitalize="characters"
          spellcheck="false"
          placeholder="HALO"
          class="h-14 min-w-0 flex-1 border-2 border-ink bg-white px-4 font-display text-xl uppercase placeholder:text-ink/35"
        >
        <button type="button" class="grid size-14 shrink-0 place-items-center border-2 border-l-0 border-ink bg-white text-2xl hover:bg-sun active:bg-sun" aria-label="Tambah hati" @click="text = `${text}♥`.slice(0, MAX_LENGTH)">♥</button>
      </div>
      <div class="mt-4 grid h-24 place-items-center border-2 border-ink bg-white p-3">
        <svg v-if="strokes.length" :viewBox="`-1 -1 ${width + 2} 12.5`" class="size-full" fill="none" stroke="currentColor" stroke-width="0.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path v-for="(stroke, i) in strokes" :key="i" :d="stroke.map(({ x, y }, k) => `${k ? 'L' : 'M'}${x} ${y}`).join('')" />
        </svg>
        <p v-else class="text-center leading-snug text-balance">Paling jelas dengan 1 sampai 5 huruf.</p>
      </div>
      <p v-if="isDropping" role="status" class="mt-3 leading-snug">Hanya huruf A sampai Z, angka, dan ♥ yang bisa digambar.</p>
      <button type="submit" class="btn-main mt-4 w-full disabled:btn-idle" :disabled="!written">Taruh di peta</button>
    </form>
  </ModalDialog>
</template>
