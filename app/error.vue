<script setup lang="ts">
import type { NuxtError } from '#app'

const props = defineProps<{ error: NuxtError }>()

const isMissing = props.error.status === 404
const title = isMissing ? 'Halaman ini tidak ada' : 'Halaman ini gagal dimuat'

useHead({ title: `${title} | Patok` })
</script>

<template>
  <main>
    <header class="border-b-2 border-ink bg-(--mode)">
      <div class="wrap py-1.5"><SiteMark /></div>
    </header>
    <div class="wrap py-10 lg:py-16">
      <h1 class="text-[clamp(1.7rem,8.6vw,3rem)] leading-[1.08]">{{ title }}</h1>
      <p class="mt-4 max-w-[46ch] text-lg leading-normal">
        {{ isMissing ? 'Alamatnya mungkin salah ketik. Semua isi Patok ada di halaman awal.' : 'Tunggu sebentar, lalu buka lagi dari halaman awal.' }}
      </p>
      <!-- Link biasa, supaya halamannya dimuat ulang dari awal. -->
      <a href="/" class="btn-main mt-7 no-underline">Ke halaman awal</a>
    </div>
  </main>
</template>
