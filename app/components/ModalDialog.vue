<script setup lang="ts">
import { mdiClose } from '@mdi/js'

/** Kerangka modal: judul, tombol tutup, dan isinya. Muncul dari bawah di HP, di tengah di layar lebar. */
defineProps<{ title: string, reason?: string }>()
defineEmits<{ close: [] }>()

const id = useId()
const dialog = useTemplateRef('dialog')

onMounted(() => dialog.value!.showModal())
</script>

<template>
  <!-- Klik di luar modal dikirim browser ke elemen dialog itu sendiri. -->
  <dialog
    ref="dialog"
    :aria-labelledby="`${id}-title`"
    :aria-describedby="reason ? `${id}-reason` : undefined"
    class="m-auto mb-4 w-[calc(100%-2rem)] max-w-md border-2 border-ink bg-paper text-ink shadow-hard transition duration-150 backdrop:bg-ink/50 backdrop:transition-opacity backdrop:duration-150 sm:mb-auto starting:translate-y-4 starting:opacity-0 starting:backdrop:opacity-0"
    @close="$emit('close')"
    @click.self="dialog!.close()"
  >
    <div class="p-5">
      <div class="flex items-start justify-between gap-3">
        <h2 :id="`${id}-title`" tabindex="-1" autofocus class="text-[1.4rem] leading-tight">{{ title }}</h2>
        <button type="button" class="-my-2 -mr-2.5 grid size-11 shrink-0 place-items-center text-2xl" aria-label="Tutup" @click="dialog!.close()">
          <SvgIcon :path="mdiClose" />
        </button>
      </div>
      <p v-if="reason" :id="`${id}-reason`" class="mt-2 leading-normal">{{ reason }}</p>
    </div>
    <slot />
  </dialog>
</template>
