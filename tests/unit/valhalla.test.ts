import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Mode, RouteRequest } from '~/lib/types'
import { fetchRoute } from '~/lib/routing/valhalla'

const fixture = (name: string) => readFileSync(new URL(`../fixtures/${name}`, import.meta.url), 'utf8')
const TWO_LEGS = fixture('valhalla-two-legs.json')
const ERRORS = JSON.parse(fixture('valhalla-errors.json'))

const request = (mode: Mode): RouteRequest => ({
  mode,
  stops: [
    { pos: { lat: -6.1754, lon: 106.8272 }, via: false },
    { pos: { lat: -6.156, lon: 106.817 }, via: true },
    { pos: { lat: -6.1352, lon: 106.8133 }, via: false },
  ],
})

/** Pengganti server rute: mencatat permintaan dan membalas dengan jawaban asli yang direkam. */
function server(answer: () => Response | Promise<Response>) {
  const calls: { url: string, headers: Headers, body: any }[] = []
  const fetch = async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), headers: new Headers(init?.headers), body: JSON.parse(String(init?.body)) })
    return answer()
  }
  return { calls, options: { baseUrl: 'https://rute.test/', clientId: 'patok.test', fetch } }
}

const ok = () => new Response(TWO_LEGS, { status: 200 })

describe('permintaan ke mesin rute', () => {
  it.each([
    ['jalan', 'pedestrian', undefined],
    ['sepeda', 'bicycle', undefined],
    ['motor', 'motorcycle', { motorcycle: { use_tolls: 0 } }],
    ['mobil', 'auto', undefined],
  ] as const)('mode %s memakai profil %s', async (mode, costing, options) => {
    const { calls, options: io } = server(ok)
    await fetchRoute(request(mode), io)
    expect(calls).toHaveLength(1)
    expect(calls[0]!.url).toBe('https://rute.test/route')
    expect(calls[0]!.body.costing).toBe(costing)
    expect(calls[0]!.body.costing_options).toEqual(options)
  })

  it('mengirim titik geser sebagai titik lewat, bukan tujuan', async () => {
    const { calls, options } = server(ok)
    await fetchRoute(request('jalan'), options)
    expect(calls[0]!.body.locations).toEqual([
      { lat: -6.1754, lon: 106.8272, type: 'break' },
      { lat: -6.156, lon: 106.817, type: 'break_through' },
      { lat: -6.1352, lon: 106.8133, type: 'break' },
    ])
  })

  it('mengirim identitas situs hanya kalau sudah diatur', async () => {
    const named = server(ok)
    await fetchRoute(request('jalan'), named.options)
    expect(named.calls[0]!.headers.get('x-client-id')).toBe('patok.test')

    const anonymous = server(ok)
    await fetchRoute(request('jalan'), { ...anonymous.options, clientId: '' })
    expect(anonymous.calls[0]!.headers.has('x-client-id')).toBe(false)
  })
})

describe('jawaban mesin rute', () => {
  it('menyambung semua ruas jadi satu garis tanpa titik ganda di sambungan', async () => {
    const result = await fetchRoute(request('jalan'), server(ok).options)
    if (!result.ok) throw new Error(result.reason)
    const { route } = result
    expect(route).toMatchObject({ mode: 'jalan', distanceKm: 6.041, hasToll: false, ascentM: 30, legEnds: [152, 266] })
    expect(route.descentM).toBeGreaterThanOrEqual(0)
    expect(route.line).toHaveLength(267)
    expect(route.line[0]).toEqual({ lat: -6.175298, lon: 106.827173, ele: 2.5 })
    expect(route.line[152]).toMatchObject({ lat: -6.155814, lon: 106.816984, ele: 3.2 })
    expect(route.line[266]).toEqual({ lat: -6.135033, lon: 106.812955, ele: 7.5 })
  })

  it('menghitung turunan terpisah dari tanjakan', async () => {
    const answer = JSON.parse(TWO_LEGS)
    answer.trip.legs[0].elevation = [0, 100, 60]
    answer.trip.legs[1].elevation = [60, 20]
    const result = await fetchRoute(request('jalan'), server(() => Response.json(answer)).options)
    expect(result).toMatchObject({ ok: true, route: { ascentM: 100, descentM: 80 } })
  })

  it('meneruskan tanda tol dari server', async () => {
    const answer = JSON.parse(TWO_LEGS)
    answer.trip.summary.has_toll = true
    const result = await fetchRoute(request('motor'), server(() => Response.json(answer)).options)
    expect(result).toMatchObject({ ok: true, route: { hasToll: true } })
  })
})

describe('mesin rute gagal', () => {
  const reply = (error: { status: number, body: unknown }) => () => Response.json(error.body, { status: error.status })

  it.each([
    ['jarak melewati batas server', reply(ERRORS.tooFar), { ok: false, reason: 'too-far', limitKm: 100 }],
    ['titik lebih banyak dari batas server', reply(ERRORS.tooManyStops), { ok: false, reason: 'too-many-stops', maxStops: 10 }],
    ['titik di pulau yang tidak terhubung', reply(ERRORS.noPath), { ok: false, reason: 'no-path' }],
    ['titik jauh dari jalan', reply(ERRORS.noRoadNearby), { ok: false, reason: 'no-road-nearby' }],
    ['terlalu banyak permintaan', () => new Response('Too Many Requests', { status: 429 }), { ok: false, reason: 'rate-limited' }],
    ['server sedang rusak', () => new Response('<html>502</html>', { status: 502 }), { ok: false, reason: 'network' }],
    ['koneksi putus', () => Promise.reject(new TypeError('Failed to fetch')), { ok: false, reason: 'network' }],
    ['jawaban sukses tapi isinya bukan rute', () => new Response('{}', { status: 200 }), { ok: false, reason: 'network' }],
  ])('%s: melaporkan sebabnya dan tidak mencoba mode lain', async (_, answer, expected) => {
    const { calls, options } = server(answer)
    expect(await fetchRoute(request('jalan'), options)).toEqual(expected)
    expect(calls).toHaveLength(1)
    expect(calls[0]!.body.costing).toBe('pedestrian')
  })
})
