import type { LatLon } from './types'

export interface Place {
  name: string
  /** Wilayah tempatnya, untuk membedakan nama yang sama. */
  area: string
  pos: LatLon
  /** Batas barat, utara, timur, dan selatan. null untuk tempat yang hanya berupa titik. */
  extent: [number, number, number, number] | null
  /** Seluas kota atau lebih, jadi titik tengahnya bukan tempat mulai. */
  isArea: boolean
}

/** Bagian peta yang sedang terlihat. */
export interface MapSpot {
  center: LatLon
  zoom: number
}

export type PlacesResult = { ok: true, places: Place[] } | { ok: false }

interface PhotonFeature {
  geometry: { coordinates: [number, number] }
  properties: Partial<Record<'name' | 'street' | 'housenumber' | 'district' | 'city' | 'county' | 'state' | 'country', string>> & { extent?: [number, number, number, number] }
}

const PHOTON = 'https://photon.komoot.io/api/'
const TIMEOUT_MS = 10_000
/** Dari lebih jauh lagi, yang terlihat sudah seluas pulau. */
const NEAR_ZOOM = 8

/** Sekitar 7 km. Bandara dan kebun raya masih di bawahnya. */
const AREA_DEGREES = 0.06

/**
 * Mencari tempat menurut namanya. Servernya gratis dan dipakai bersama, jadi pencarian hanya dikirim
 * saat user menekan tombolnya, bukan di tiap huruf.
 */
export async function searchPlaces(query: string, { center, zoom }: MapSpot, fetch: typeof globalThis.fetch = globalThis.fetch.bind(globalThis)): Promise<PlacesResult> {
  const params = new URLSearchParams({ q: query, limit: '6', lat: center.lat.toFixed(2), lon: center.lon.toFixed(2) })
  if (zoom <= NEAR_ZOOM) {
    // Photon menghitung zoom untuk petak 256 piksel, MapLibre untuk 512 piksel.
    params.set('zoom', String(Math.round(zoom) + 1))
    params.set('location_bias_scale', '0.1')
  }
  try {
    const response = await fetch(`${PHOTON}?${params}`, { signal: AbortSignal.timeout(TIMEOUT_MS) })
    if (!response.ok) return { ok: false }
    const { features = [] }: { features?: PhotonFeature[] } = await response.json()
    const places = features.map(toPlace).filter(place => place.name !== '')
    const isNew = (place: Place, i: number) => places.findIndex(other => other.name === place.name && other.area === place.area) === i
    return { ok: true, places: places.filter(isNew) }
  }
  catch {
    return { ok: false }
  }
}

function toPlace({ geometry, properties }: PhotonFeature): Place {
  const { street = '', housenumber = '', district, city, county, state, country, extent = null } = properties
  const name = properties.name ?? `${street} ${housenumber}`.trim()
  const area = [...new Set([district, city ?? county, state, country])].filter(part => part && part !== name).slice(0, 3).join(', ')
  const [lon, lat] = geometry.coordinates
  const isArea = extent !== null && Math.max(extent[2] - extent[0], extent[1] - extent[3]) > AREA_DEGREES
  return { name, area, pos: { lat, lon }, extent, isArea }
}
