import tailwindcss from '@tailwindcss/vite'

const title = 'Patok: link rute Google Maps jadi GPX'
const description
  = 'Ubah link rute Google Maps jadi file GPX tanpa mengubah mode perjalanannya. Jalan kaki tetap jalan kaki, motor tetap motor.'

export default defineNuxtConfig({
  compatibilityDate: '2026-12-01',
  devtools: { enabled: false },
  css: ['~/assets/css/main.css'],
  vite: { plugins: [tailwindcss()] },
  app: {
    head: {
      htmlAttrs: { lang: 'id' },
      title,
      meta: [
        { name: 'description', content: description },
        { property: 'og:title', content: title },
        { property: 'og:description', content: description },
        { property: 'og:locale', content: 'id_ID' },
      ],
      link: [{ rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' }],
    },
  },
  // Halaman awal jangan di-prerender. Nilai di bawah ini akan terkunci saat build, dan NUXT_PUBLIC_*
  // yang diisi saat server dijalankan akan diabaikan tanpa pesan apa pun.
  runtimeConfig: {
    public: {
      // Ganti lewat NUXT_PUBLIC_ROUTING_URL kalau pindah ke server Valhalla sendiri.
      routingUrl: 'https://valhalla1.openstreetmap.de',
      // Nama situs untuk header X-Client-Id, diminta pengelola Valhalla publik.
      routingClientId: '',
      // Wajib diisi sebelum situs dibuka untuk umum (syarat server FOSSGIS).
      contactEmail: '',
    },
  },
})
