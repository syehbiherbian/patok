import tailwindcss from '@tailwindcss/vite'

export default defineNuxtConfig({
  compatibilityDate: '2026-12-01',
  devtools: { enabled: false },
  css: ['~/assets/css/main.css'],
  vite: { plugins: [tailwindcss()] },
  app: {
    head: {
      htmlAttrs: { lang: 'id' },
      // Judul, deskripsi, dan gambar untuk link yang dibagikan ada di app/composables/useSiteMeta.ts.
      link: [
        { rel: 'icon', sizes: '48x48', href: '/favicon.ico' },
        { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' },
        { rel: 'apple-touch-icon', href: '/apple-touch-icon.png' },
      ],
    },
  },
  // Halaman awal jangan di-prerender. Nilai di bawah ini akan terkunci saat build, dan NUXT_PUBLIC_*
  // yang diisi saat server dijalankan akan diabaikan tanpa pesan apa pun.
  runtimeConfig: {
    public: {
      // Alamat resmi situs, misalnya https://patok.example. Kosong berarti alamat yang sedang dibuka.
      siteUrl: '',
      // Ganti lewat NUXT_PUBLIC_ROUTING_URL kalau pindah ke server Valhalla sendiri.
      routingUrl: 'https://valhalla1.openstreetmap.de',
      // Nama situs untuk header X-Client-Id, diminta pengelola Valhalla publik.
      routingClientId: '',
      // Wajib diisi sebelum situs dibuka untuk umum (syarat server FOSSGIS).
      contactEmail: '',
    },
  },
})
