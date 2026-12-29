<script setup lang="ts">
import { MAX_KM, MIN_KM, readKm } from '~/lib/sketch/distance'

/** Jarak rute yang diminta, seperti yang diketik user. */
const text = defineModel<string>({ required: true })
defineProps<{ hint: string }>()

const id = useId()
const input = useTemplateRef('input')
const isWrong = computed(() => text.value.trim() !== '' && readKm(text.value) === null)

defineExpose({
  /** Isinya ikut dipilih, jadi angka barunya bisa langsung diketik. */
  focus() {
    input.value!.focus()
    input.value!.select()
  },
})
</script>

<template>
  <div>
    <div class="flex items-center justify-between gap-4">
      <label :for="id" class="font-semibold">Jarak rute</label>
      <div class="flex font-display text-xl">
        <input
          :id
          ref="input"
          v-model="text"
          type="text"
          inputmode="decimal"
          maxlength="7"
          enterkeyhint="done"
          autocomplete="off"
          :aria-invalid="isWrong"
          :aria-describedby="`${id}-hint`"
          class="h-12 w-24 border-2 border-ink bg-white px-3 text-right"
        >
        <span class="grid w-14 place-items-center border-2 border-l-0 border-ink bg-sun text-base">km</span>
      </div>
    </div>
    <p :id="`${id}-hint`" role="status" class="mt-2 text-sm leading-snug">{{ isWrong ? `Isi ${MIN_KM} sampai ${MAX_KM} km.` : hint }}</p>
  </div>
</template>
