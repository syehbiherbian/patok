<script setup lang="ts">
import type { LinkProblem, Planner } from '~/lib/planner'
import { findMapsLink } from '~/lib/gmaps/extract'

const props = defineProps<{ planner: Planner, compact?: boolean }>()
const { isReading, link, linkProblem, readText } = props.planner

const PROBLEMS: Record<LinkProblem, string> = {
  'no-link': 'Tidak ada link Google Maps di teks itu. Link-nya diawali maps.app.goo.gl atau google.com/maps.',
  'not-directions': 'Link ini bukan link rute. Buka dulu rutenya di Google Maps, dari titik awal sampai tujuan, lalu bagikan dari sana.',
  'my-maps': 'Ini link My Maps, dan situs ini hanya bisa membaca rute dari Google Maps biasa.',
  'short-link-not-found': 'Google tidak mengenali link pendek ini. Salin ulang dari Google Maps dan pastikan tidak terpotong.',
  'short-link-unreadable': 'Link pendek ini tidak bisa dibuka dari sini. Buka link-nya di browser, lalu salin alamat panjang dari address bar ke sini.',
}

const inputId = useId()
// Di HP yang lambat, link bisa sudah ditempel sebelum halaman ini siap. Isinya dipertahankan, dan
// tombolnya baru aktif setelah siap, karena browser akan memuat ulang halaman kalau ditekan lebih awal.
const early = import.meta.client ? document.getElementById(inputId) as HTMLInputElement | null : null
const text = ref(early?.value ?? '')
const isReady = ref(false)

onMounted(() => {
  isReady.value = true
  if (findMapsLink(text.value)) void readText(text.value)
})

// Dikosongkan setelah link-nya dipakai, bukan saat modenya masih ditanyakan.
watch(link, () => text.value = '')

/** Link yang ditempel langsung dibaca. Teks aslinya dipakai karena input membuang baris baru. */
function onPaste(event: ClipboardEvent) {
  const pasted = event.clipboardData?.getData('text/plain') ?? ''
  if (!findMapsLink(pasted)) return
  event.preventDefault()
  text.value = pasted.trim()
  void readText(pasted)
}
</script>

<template>
  <form @submit.prevent="readText(text)">
    <label :for="inputId" :class="compact ? 'sr-only' : 'mb-2 block font-semibold'">Link rute Google Maps</label>
    <div class="flex" :class="compact ? 'gap-2' : 'flex-col gap-3 sm:flex-row'">
      <input
        :id="inputId"
        v-model="text"
        type="text"
        inputmode="url"
        enterkeyhint="go"
        autocomplete="off"
        autocapitalize="off"
        spellcheck="false"
        class="min-w-0 border-2 border-ink bg-white px-4 placeholder:text-ink/60"
        :class="compact ? 'h-11 flex-1' : 'h-14 text-lg sm:flex-1'"
        :placeholder="compact ? 'Tempel link rute lain' : 'https://maps.app.goo.gl/...'"
        :aria-invalid="linkProblem !== null"
        :aria-describedby="linkProblem ? `${inputId}-problem` : undefined"
        @paste="onPaste"
      >
      <button
        type="submit"
        :class="compact ? 'btn-side' : 'btn-main'"
        :disabled="!isReady"
      >
        {{ isReading ? 'Membaca' : 'Baca link' }}
      </button>
    </div>
    <p
      v-if="linkProblem"
      :id="`${inputId}-problem`"
      role="alert"
      class="mt-4 max-w-prose border-2 border-ink bg-white p-4 leading-normal"
    >
      {{ PROBLEMS[linkProblem] }}
    </p>
  </form>
</template>
