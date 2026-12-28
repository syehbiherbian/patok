<script setup lang="ts">
import type { Place } from '~/lib/places'
import type { LatLon } from '~/lib/types'
import { mdiMagnify } from '@mdi/js'
import { searchPlaces } from '~/lib/places'

const props = defineProps<{ near: () => LatLon | null }>()
const emit = defineEmits<{ pick: [place: Place] }>()

const inputId = useId()
const text = ref('')
const isSearching = ref(false)
const places = shallowRef<Place[] | null>(null)
const problem = ref('')

async function search() {
  const query = text.value.trim()
  if (!query || isSearching.value) return
  isSearching.value = true
  problem.value = ''
  const result = await searchPlaces(query, props.near())
  isSearching.value = false
  places.value = result.ok ? result.places : null
  if (!result.ok) problem.value = 'Pencarian tempat sedang tidak bisa dipakai. Geser dan perbesar petanya saja.'
  else if (result.places.length === 0) problem.value = `Tidak ada tempat bernama "${query}". Coba nama jalan atau kotanya.`
}

function pick(place: Place) {
  close()
  text.value = place.name
  ;(document.activeElement as HTMLElement | null)?.blur()
  emit('pick', place)
}

function close() {
  places.value = null
  problem.value = ''
}
</script>

<template>
  <form role="search" class="relative" @submit.prevent="search" @keydown.esc="close">
    <label :for="inputId" class="sr-only">Cari tempat</label>
    <div class="flex">
      <input
        :id="inputId"
        v-model="text"
        type="text"
        enterkeyhint="search"
        autocomplete="off"
        spellcheck="false"
        placeholder="Cari tempat atau jalan"
        class="h-11 min-w-0 flex-1 border-2 border-r-0 border-ink bg-white px-3 placeholder:text-ink/60"
        :aria-describedby="problem ? `${inputId}-problem` : undefined"
      >
      <button type="submit" class="grid size-11 shrink-0 place-items-center border-2 border-ink bg-white text-xl hover:bg-sun active:bg-sun" aria-label="Cari">
        <SvgIcon :path="mdiMagnify" :class="{ 'animate-pulse': isSearching }" />
      </button>
    </div>
    <div v-if="places?.length || problem" class="absolute inset-x-0 top-full z-20 mt-2 border-2 border-ink bg-white shadow-hard">
      <p v-if="problem" :id="`${inputId}-problem`" role="alert" class="p-4 leading-normal">{{ problem }}</p>
      <button
        v-for="(place, i) in places"
        :key="i"
        type="button"
        class="block w-full border-ink px-4 py-2.5 text-left not-first:border-t-2 hover:bg-sun focus-visible:-outline-offset-5 active:bg-sun"
        @click="pick(place)"
      >
        <span class="block leading-snug font-semibold">{{ place.name }}</span>
        <span v-if="place.area" class="block text-sm leading-snug">{{ place.area }}</span>
      </button>
    </div>
  </form>
</template>
