import type { LatLon } from '../types'

// Penanda protobuf: field 2 dan 3, masing-masing fixed32.
const LAT_TAG = 0x15
const LON_TAG = 0x1D

/** Membaca satu entri `geocode=` di link iPhone: koordinat dalam sepersejuta derajat. */
export function decodeGeocodeEntry(entry: string): LatLon | null {
  const bytes = fromBase64Url(entry)
  if (!bytes || bytes.length < 10 || bytes[0] !== LAT_TAG || bytes[5] !== LON_TAG) return null
  const view = new DataView(bytes.buffer)
  return { lat: view.getInt32(1, true) / 1e6, lon: view.getInt32(6, true) / 1e6 }
}

function fromBase64Url(text: string): Uint8Array | null {
  try {
    const binary = atob(text.replaceAll('-', '+').replaceAll('_', '/'))
    return Uint8Array.from(binary, char => char.charCodeAt(0))
  }
  catch {
    return null
  }
}
