<script setup lang="ts">
import { readKm } from '~/lib/sketch/distance'

const props = defineProps<{ current: string }>()
const emit = defineEmits<{ choose: [km: number], close: [] }>()

const text = ref(props.current)
const km = computed(() => readKm(text.value))
const field = useTemplateRef('field')
onMounted(() => field.value!.focus())
</script>

<template>
  <ModalDialog title="Ubah jarak" @close="$emit('close')">
    <form class="px-5 pb-5" @submit.prevent="km && emit('choose', km)">
      <DistanceField ref="field" v-model="text" hint="Gambarnya dibesarkan atau dikecilkan sampai rutenya kira-kira sepanjang ini." />
      <button type="submit" class="btn-main mt-4 w-full disabled:btn-idle" :disabled="!km">Ubah jarak</button>
    </form>
  </ModalDialog>
</template>
