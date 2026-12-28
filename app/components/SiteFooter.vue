<script setup lang="ts">
const { contactEmail } = useRuntimeConfig().public
</script>

<template>
  <footer class="space-y-3 text-[0.9375rem] leading-relaxed *:max-w-prose after:block after:h-(--badge-room)">
    <p>
      Link, gambar, dan rute tidak disimpan di situs ini. Untuk menghitung rute, semua titiknya dikirim ke
      server FOSSGIS, dan server itu mencatat permintaan yang masuk. Kalau Anda mencari tempat, nama yang
      diketik dan perkiraan posisi petanya dikirim ke Photon.
    </p>
    <p>
      Peta dari <a href="https://openfreemap.org/">OpenFreeMap</a> dan
      <a href="https://openmaptiles.org/">OpenMapTiles</a>, rute dari
      <a href="https://github.com/valhalla/valhalla">Valhalla</a> di server
      <a href="https://www.fossgis.de/">FOSSGIS</a>, dan pencarian tempat dari
      <a href="https://photon.komoot.io/">Photon</a>. Semuanya memakai data
      <a href="https://www.openstreetmap.org/copyright">kontributor OpenStreetMap</a>.
      <a href="https://www.openstreetmap.org/fixthemap">Laporkan kesalahan peta</a>.
    </p>
    <p v-if="contactEmail">
      Kontak: <a :href="`mailto:${contactEmail}`">{{ contactEmail }}</a>
    </p>
  </footer>
</template>
