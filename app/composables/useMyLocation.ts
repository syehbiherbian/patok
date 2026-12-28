import type { LatLon } from '~/lib/types'

/** Lokasi perangkat, hanya dibaca saat user memintanya. */
export function useMyLocation() {
  const state = ref<'idle' | 'waiting' | 'failed'>('idle')

  function find(onFound: (pos: LatLon, accuracyM: number) => void) {
    state.value = 'waiting'
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        state.value = 'idle'
        onFound({ lat: coords.latitude, lon: coords.longitude }, coords.accuracy)
      },
      () => state.value = 'failed',
      { enableHighAccuracy: true, timeout: 10_000 },
    )
  }

  return { state, find }
}
