<script setup lang="ts">
import type { Planner } from '~/lib/planner'
import exampleDrawing from '~/assets/contoh-gambar.svg'
import exampleMap from '~/assets/contoh-rute.svg'

const props = defineProps<{ planner: Planner }>()
const { readText, startDrawing } = props.planner

// Titiknya tertulis lengkap di link ini, jadi contohnya tidak bergantung pada server Google.
const EXAMPLE = 'https://www.google.com/maps/dir/Monumen+Nasional/Museum+Fatahillah/data=!4m14!4m13!1m5!1m1!1s0x0:0x0!2m2!1d106.8272!2d-6.1754!1m5!1m1!1s0x0:0x0!2m2!1d106.8133!2d-6.1352!3e2'
</script>

<template>
  <main>
    <header class="border-b-2 border-ink bg-(--mode)">
      <div class="wrap flex items-center justify-between gap-3 py-1.5">
        <SiteMark />
        <CoffeeLink class="btn-side text-sm no-underline sm:text-base" />
      </div>
    </header>

    <div class="wrap grid gap-x-16 gap-y-10 py-8 lg:grid-cols-[1fr_24rem] lg:py-14">
      <div>
        <h1 class="text-[clamp(1.7rem,8.6vw,4rem)] leading-[1.08]">Rute Google&nbsp;Maps jadi GPX</h1>
        <p class="mt-4 max-w-[34ch] text-lg leading-normal sm:max-w-[46ch] lg:text-xl">
          Jalan kaki tetap jalan kaki, motor tetap motor. Modenya tidak pernah diganti <span class="whitespace-nowrap">diam-diam</span>.
        </p>
        <LinkForm :planner class="mt-7 max-w-2xl" />
        <button
          type="button"
          class="pressable mt-7 grid w-full max-w-2xl grid-cols-[1fr_46%] bg-white text-left sm:grid-cols-[1fr_17rem]"
          @click="startDrawing"
        >
          <span class="flex flex-col gap-1 p-4 lg:p-5">
            <span class="font-display text-xl leading-tight text-balance">Gambar rute sendiri</span>
            <span class="mt-1 leading-snug">Dino ini rute jalan kaki 9 km di Jogja. Gambar apa pun bisa.</span>
            <span class="mt-auto pt-3 font-semibold underline underline-offset-3 min-[22.5rem]:whitespace-nowrap">Mulai menggambar</span>
          </span>
          <img :src="exampleDrawing" width="800" height="1040" alt="" class="size-full min-h-56 border-l-2 border-ink object-cover sm:aspect-5/4">
        </button>
      </div>

      <button
        type="button"
        class="pressable grid max-w-md grid-cols-[1fr_46%] bg-white text-left lg:row-span-2 lg:max-w-none lg:grid-cols-1 lg:grid-rows-[auto_1fr]"
        @click="readText(EXAMPLE)"
      >
        <span class="flex flex-col gap-1 p-4 lg:p-5">
          <span class="leading-snug">Belum punya link?</span>
          <span class="font-display text-xl leading-tight text-balance">Monas ke Kota Tua</span>
          <span class="mt-2 flex items-center gap-1.5"><ModeIcon mode="jalan" /> Jalan kaki</span>
          <span class="mt-auto pt-3 font-semibold underline underline-offset-3 min-[22.5rem]:whitespace-nowrap">Coba rute contoh</span>
        </span>
        <img :src="exampleMap" width="800" height="1040" alt="" class="size-full min-h-52 border-l-2 border-ink object-cover lg:border-t-2 lg:border-l-0">
      </button>

      <div class="grid gap-10 lg:grid-cols-2">
        <section>
          <h2 class="text-xl">Cara menyalin link</h2>
          <ol class="mt-4">
            <li v-for="(step, i) in 3" :key="step" class="relative flex gap-4 pb-6 last:pb-0">
              <span v-if="i < 2" class="absolute top-6 bottom-0 left-3.25 w-2 border-x-2 border-ink bg-sun" aria-hidden="true" />
              <StopPost :letter="String(step)" class="relative" aria-hidden="true" />
              <p class="pt-1 text-[1.0625rem] leading-normal">
                <template v-if="step === 1">Buka rutenya di Google Maps, lalu pilih mode perjalanannya.</template>
                <template v-else-if="step === 2">
                  <span class="not-pointer-coarse:hidden">Buka menu titik tiga, lalu bagikan rutenya dan salin link-nya.</span>
                  <span class="pointer-coarse:hidden">Salin alamat dari address bar.</span>
                </template>
                <template v-else>Tempel di halaman ini. Rutenya langsung tampil.</template>
              </p>
            </li>
          </ol>
        </section>
        <section>
          <h2 class="text-xl">Garisnya bisa sedikit berbeda</h2>
          <p class="mt-3 max-w-prose text-[1.0625rem] leading-relaxed">
            Link Google Maps hanya menyimpan titiknya, bukan bentuk garisnya. Rutenya dihitung ulang di peta
            OpenStreetMap dengan mode yang sama, dan bisa Anda geser sebelum diunduh.
          </p>
        </section>
      </div>
    </div>

    <div class="border-t-2 border-ink">
      <SiteFooter class="wrap py-8" />
    </div>
  </main>
</template>
