import { describe, expect, it } from 'vitest'
import type { MapSpot } from '~/lib/places'
import { searchPlaces } from '~/lib/places'
import { INDONESIA } from '~/lib/stops'

const feature = (properties: object, coordinates = [106.8, -6.2]) => ({ type: 'Feature', geometry: { type: 'Point', coordinates }, properties })

function server(answer: () => Response) {
  const urls: URL[] = []
  const fetch = async (url: string | URL | Request) => {
    urls.push(new URL(String(url)))
    return answer()
  }
  return { urls, fetch }
}

const search = async (...features: object[]) => {
  const result = await searchPlaces('x', INDONESIA, server(() => Response.json({ features })).fetch)
  return result.ok ? result.places : null
}

describe('mencari tempat', () => {
  const paramsFor = async (near: MapSpot) => {
    const { urls, fetch } = server(() => Response.json({ features: [] }))
    await searchPlaces('alun-alun & taman', near, fetch)
    return Object.fromEntries(urls[0]!.searchParams)
  }

  it('posisi petanya dikirim hanya sebagai perkiraan', async () => {
    expect(await paramsFor({ center: { lat: -6.914744, lon: 107.60981 }, zoom: 13.3 }))
      .toEqual({ q: 'alun-alun & taman', limit: '6', lat: '-6.91', lon: '107.61' })
  })

  // Tanpa ini "Monas" dari peta seluruh Indonesia menghasilkan desa-desa di Italia. Dari dekat jangan
  // dipakai: di Bandung, "Jakarta" jadi hanya menghasilkan Jalan Jakarta.
  it('dari peta yang masih jauh, yang ada di sekitarnya lebih didahulukan', async () => {
    expect(await paramsFor(INDONESIA))
      .toEqual({ q: 'alun-alun & taman', limit: '6', lat: '-2.50', lon: '118.00', zoom: '5', location_bias_scale: '0.1' })
  })

  it('menyebut wilayahnya supaya nama yang sama bisa dibedakan', async () => {
    const extent = [107.5, -6.8, 107.7, -7.0]
    expect(await search(feature({ name: 'Bandung', county: 'Kota Bandung', state: 'Jawa Barat', country: 'Indonesia', extent }, [107.6, -6.9]))).toEqual([
      { name: 'Bandung', area: 'Kota Bandung, Jawa Barat, Indonesia', pos: { lat: -6.9, lon: 107.6 }, extent, isArea: true },
    ])
  })

  it.each<[string, number[] | undefined, boolean]>([
    ['bangunan atau kampung yang hanya berupa titik', undefined, false],
    ['taman', [106.79, -6.59, 106.805, -6.605], false],
    ['kota', [107.55, -6.86, 107.67, -6.97], true],
  ])('%s: apakah terlalu luas untuk jadi tempat mulai', async (_, extent, isArea) => {
    expect(await search(feature({ name: 'X', extent }))).toMatchObject([{ isArea }])
  })

  it('alamat tanpa nama memakai nama jalannya', async () => {
    const places = await search(feature({ street: 'Jalan Braga', housenumber: '12', city: 'Bandung' }))
    expect(places).toMatchObject([{ name: 'Jalan Braga 12', area: 'Bandung', extent: null }])
  })

  it('hasil yang kembar atau tanpa nama tidak ditampilkan', async () => {
    const braga = { name: 'Braga', city: 'Bandung' }
    expect(await search(feature(braga), feature(braga, [1, 2]), feature({ city: 'Bandung' }))).toHaveLength(1)
  })

  it.each([
    ['server menolak', () => new Response('', { status: 503 })],
    ['jawabannya bukan JSON', () => new Response('<html>')],
    ['koneksi putus', () => { throw new TypeError('Failed to fetch') }],
  ])('gagal dengan jelas kalau %s', async (_, answer) => {
    expect(await searchPlaces('x', INDONESIA, server(answer).fetch)).toEqual({ ok: false })
  })
})
