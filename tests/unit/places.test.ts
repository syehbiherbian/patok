import { describe, expect, it } from 'vitest'
import { searchPlaces } from '~/lib/places'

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
  const result = await searchPlaces('x', null, server(() => Response.json({ features })).fetch)
  return result.ok ? result.places : null
}

describe('mencari tempat', () => {
  it('mengirim posisi peta hanya sebagai perkiraan', async () => {
    const { urls, fetch } = server(() => Response.json({ features: [] }))
    await searchPlaces('alun-alun & taman', { lat: -6.914744, lon: 107.60981 }, fetch)
    expect(Object.fromEntries(urls[0]!.searchParams)).toEqual({ q: 'alun-alun & taman', limit: '6', lat: '-6.91', lon: '107.61' })
  })

  it('tanpa posisi kalau petanya masih jauh', async () => {
    const { urls, fetch } = server(() => Response.json({ features: [] }))
    await searchPlaces('Bandung', null, fetch)
    expect(Object.fromEntries(urls[0]!.searchParams)).toEqual({ q: 'Bandung', limit: '6' })
  })

  it('menyebut wilayahnya supaya nama yang sama bisa dibedakan', async () => {
    const extent = [107.5, -6.8, 107.7, -7.0]
    expect(await search(feature({ name: 'Bandung', county: 'Kota Bandung', state: 'Jawa Barat', country: 'Indonesia', extent }, [107.6, -6.9]))).toEqual([
      { name: 'Bandung', area: 'Kota Bandung, Jawa Barat, Indonesia', pos: { lat: -6.9, lon: 107.6 }, extent },
    ])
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
    expect(await searchPlaces('x', null, server(answer).fetch)).toEqual({ ok: false })
  })
})
