import type { LatLon } from './types'

export interface Place {
  name: string
  /** Wilayah tempatnya, untuk membedakan nama yang sama. */
  area: string
  pos: LatLon
  /** Batas barat, utara, timur, dan selatan. null untuk tempat yang hanya berupa titik. */
  extent: [number, number, number, number] | null
}

export type PlacesResult = { ok: true, places: Place[] } | { ok: false }

interface PhotonFeature {
  geometry: { coordinates: [number, number] }
  properties: Partial<Record<'name' | 'street' | 'housenumber' | 'district' | 'city' | 'county' | 'state' | 'country', string>> & { extent?: [number, number, number, number] }
}

const PHOTON = 'https://photon.komoot.io/api/'
const TIMEOUT_MS = 10_000

/**
 * Mencari tempat menurut namanya. Servernya gratis dan dipakai bersama, jadi pencarian hanya dikirim
 * saat user menekan tombolnya, bukan di tiap huruf.
 */
export async function searchPlaces(query: string, near: LatLon | null, fetch: typeof globalThis.fetch = globalThis.fetch.bind(globalThis)): Promise<PlacesResult> {
  const params = new URLSearchParams({ q: query, limit: '6' })
  if (near) {
    params.set('lat', near.lat.toFixed(2))
    params.set('lon', near.lon.toFixed(2))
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
  const { street = '', housenumber = '', district, city, county, state, country, extent } = properties
  const name = properties.name ?? `${street} ${housenumber}`.trim()
  const area = [...new Set([district, city ?? county, state, country])].filter(part => part && part !== name).slice(0, 3).join(', ')
  const [lon, lat] = geometry.coordinates
  return { name, area, pos: { lat, lon }, extent: extent ?? null }
}
