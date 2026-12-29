import { describe, expect, it } from 'vitest'
import type { Mode } from '~/lib/types'
import { fetchTrace } from '~/lib/routing/trace'

const POINTS = Array.from({ length: 5 }, (_, i) => ({ lat: -6.2 + i / 1000, lon: 106.8123456789 }))

/** Satu perjalanan dari titik kiriman ke-`from` sampai ke-`to`. Garisnya dari 0,0 ke 0,000001 berulang. */
const trip = (from: number, to: number, length = 1.5) => ({
  legs: [{ shape: '??AA', elevation: [10, 25], elevation_interval: 30 }],
  summary: { length, has_toll: false },
  locations: [{ original_index: from }, { original_index: to }],
})

function server(answer: () => Response) {
  const calls: { url: string, body: any }[] = []
  const fetch = async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), body: JSON.parse(String(init?.body)) })
    return answer()
  }
  return { calls, options: { baseUrl: 'https://rute.test', clientId: '', fetch } }
}

describe('menjadikan garis gambar rute sungguhan', () => {
  it.each([
    ['jalan', 'pedestrian', undefined],
    ['sepeda', 'bicycle', undefined],
    ['motor', 'motorcycle', { motorcycle: { use_tolls: 0 } }],
    ['mobil', 'auto', undefined],
  ] as const)('mode %s memakai profil %s', async (mode: Mode, costing, options) => {
    const { calls, options: io } = server(() => Response.json({ trip: trip(0, 4) }))
    const result = await fetchTrace(mode, POINTS, false, io)
    expect(calls).toHaveLength(1)
    expect(calls[0]!.url).toBe('https://rute.test/trace_route')
    expect(calls[0]!.body).toMatchObject({ costing, shape_match: 'map_snap' })
    expect(calls[0]!.body.costing_options).toEqual(options)
    expect(result.ok && result.parts.map(part => part.route.mode)).toEqual([mode])
  })

  it('mengirim semua titiknya berurutan, tanpa angka yang tidak perlu', async () => {
    const { calls, options } = server(() => Response.json({ trip: trip(0, 4) }))
    await fetchTrace('jalan', POINTS, false, options)
    expect(calls[0]!.body.shape).toHaveLength(5)
    expect(calls[0]!.body.shape[1]).toEqual({ lat: -6.199, lon: 106.812346 })
  })

  it('garis dari petak yang kasar boleh sedikit lebih jauh dari jalannya', async () => {
    const { calls, options } = server(() => Response.json({ trip: trip(0, 4) }))
    await fetchTrace('jalan', POINTS, false, options)
    await fetchTrace('jalan', POINTS, true, options)
    const [near, far] = calls.map(call => call.body.trace_options)
    expect(far.search_radius).toBeGreaterThan(near.search_radius)
    expect(far.gps_accuracy).toBeGreaterThan(near.gps_accuracy)
  })

  it('mengembalikan tiap bagian kalau rutenya terputus', async () => {
    const { options } = server(() => Response.json({ trip: trip(0, 1), alternates: [{ trip: trip(2, 4, 0.7) }] }))
    const result = await fetchTrace('motor', POINTS, false, options)
    expect(result.ok && result.parts.map(({ from, to, route }) => [from, to, route.distanceKm])).toEqual([[0, 1, 1.5], [2, 4, 0.7]])
  })

  it.each([
    [443, 'no-path'],
    [444, 'no-path'],
    [442, 'no-path'],
    [171, 'no-road-nearby'],
    [154, 'too-far'],
    [999, 'network'],
  ])('menyebutkan sebabnya untuk kode %i', async (error_code, reason) => {
    const { calls, options } = server(() => Response.json({ error_code }, { status: 400 }))
    expect(await fetchTrace('jalan', POINTS, false, options)).toMatchObject({ ok: false, reason })
    expect(calls).toHaveLength(1)
  })

  it.each([
    ['server sibuk', () => Response.json({}, { status: 429 }), 'rate-limited'],
    ['jawabannya rusak', () => new Response('<html>'), 'network'],
    ['koneksi putus', () => { throw new TypeError('Failed to fetch') }, 'network'],
  ])('%s', async (_, answer, reason) => {
    expect(await fetchTrace('jalan', POINTS, false, server(answer).options)).toEqual({ ok: false, reason })
  })
})
