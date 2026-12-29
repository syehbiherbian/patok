import { describe, expect, it } from 'vitest'
import type { TracePart, TraceResult } from '~/lib/routing/trace'
import type { SnapAnswer, SnapAsk } from '~/lib/sketch/client'
import type { Drawing } from '~/lib/sketch/drawing'
import type { LatLon, Mode, Route, RouteRequest, RouteResult } from '~/lib/types'
import { distanceMeters } from '~/lib/geo'
import { toLatLon, toPlane } from '~/lib/sketch/plane'
import { routeDrawing } from '~/lib/sketch/to-route'

const DRAWING: Drawing = { strokes: [[{ x: 0, y: 0 }, { x: 1, y: 1 }]], isLoop: false, name: 'Hati' }
const START = { lat: -6.2, lon: 106.8 }

/** Garis lurus ke timur sepanjang ini. */
const eastward = (lengthM: number): LatLon[] => [START, { lat: START.lat, lon: START.lon + lengthM / 110_670 }]
const snapped = (points: LatLon[]): SnapAnswer => ({
  ok: true,
  line: Float64Array.from(points.flatMap((point) => {
    const { x, y } = toPlane(point)
    return [x, y]
  })),
  lengthM: points.slice(1).reduce((sum, point, i) => sum + distanceMeters(points[i]!, point), 0),
  similarity: 0.9,
})

const routeOf = (mode: Mode, line: LatLon[], extra: Partial<Route> = {}): Route =>
  ({ mode, distanceKm: 1, ascentM: 5, descentM: 5, hasToll: false, line: line.map(point => ({ ...point, ele: 10 })), legEnds: [line.length - 1], ...extra })

/** Server tiruan yang memutus garisnya di antara titik-titik `cuts`. */
function io(options: { snap?: SnapAnswer[] | ((ask: SnapAsk) => SnapAnswer), cuts?: [number, number][][], trace?: TraceResult, route?: (request: RouteRequest) => RouteResult } = {}) {
  const asks: SnapAsk[] = []
  const traces: { mode: Mode, points: LatLon[], isRough: boolean }[] = []
  const routes: RouteRequest[] = []
  return {
    asks,
    traces,
    routes,
    snap: async (ask: SnapAsk) => {
      asks.push(ask)
      if (typeof options.snap === 'function') return options.snap(ask)
      return options.snap?.[asks.length - 1] ?? snapped(eastward(2000))
    },
    trace: async (mode: Mode, points: LatLon[], isRough: boolean): Promise<TraceResult> => {
      traces.push({ mode, points, isRough })
      if (options.trace) return options.trace
      const cuts = options.cuts?.[traces.length - 1] ?? []
      const starts = [0, ...cuts.map(([, to]) => to)]
      const ends = [...cuts.map(([from]) => from), points.length - 1]
      return { ok: true, parts: starts.map((from, i): TracePart => ({ from, to: ends[i]!, route: routeOf(mode, points.slice(from, ends[i]! + 1)) })) }
    },
    route: async (request: RouteRequest): Promise<RouteResult> => {
      routes.push(request)
      if (options.route) return options.route(request)
      // Tiap ruas lewat satu titik di utaranya, supaya terlihat ruas mana yang dipakai.
      const stops = request.stops.map(stop => stop.pos)
      const line = stops.flatMap((pos, i) => i === 0 ? [pos] : [{ lat: pos.lat + 0.001, lon: (pos.lon + stops[i - 1]!.lon) / 2 }, pos])
      return { ok: true, route: routeOf(request.mode, line, { legEnds: stops.slice(1).map((_, i) => (i + 1) * 2) }) }
    },
  }
}

describe('gambar yang langsung diterima server', () => {
  it.each(['jalan', 'sepeda', 'motor', 'mobil'] as const)('cukup satu permintaan, dengan mode %s', async (mode) => {
    const server = io()
    const result = await routeDrawing(mode, DRAWING, server)
    expect(result.ok && result.route.mode).toBe(mode)
    expect(server.traces.map(trace => trace.mode)).toEqual([mode])
    expect(server.asks).toEqual([{ mode, drawing: DRAWING, isMoving: false }])
    expect(server.routes).toEqual([])
  })

  it('garisnya dikirim sebagai titik-titik berjarak seratus meter, lengkap dengan kedua ujungnya', async () => {
    const server = io({ snap: [snapped(eastward(1050))] })
    await routeDrawing('jalan', DRAWING, server)
    const { points } = server.traces[0]!
    expect(points).toHaveLength(12)
    const gaps = points.slice(1).map((point, i) => distanceMeters(points[i]!, point))
    expect(gaps.slice(0, -1).every(gap => Math.abs(gap - 100) < 1)).toBe(true)
    expect(gaps.at(-1)).toBeLessThan(100)
    expect(distanceMeters(points[0]!, START)).toBeLessThan(0.1)
    expect(server.traces[0]!.isRough).toBe(false)
  })

  it.each([[42, 200], [200, 250]])('rute %s km dari petak yang lebih kasar, jadi titiknya tiap %s meter dan server mencari jalannya lebih jauh', async (km, stepM) => {
    const server = io({ snap: [snapped(eastward(km * 1000))] })
    await routeDrawing('jalan', { ...DRAWING, km }, server)
    const { points, isRough } = server.traces[0]!
    const gaps = points.slice(1, -1).map((point, i) => distanceMeters(points[i]!, point))
    expect(gaps.every(gap => Math.abs(gap - stepM) < stepM / 100)).toBe(true)
    expect(isRough).toBe(true)
  })
})

describe('jarak yang diminta', () => {
  const LINE: Drawing = { strokes: [eastward(80_000).map(toPlane)], isLoop: false, name: '', km: 100 }
  const longM = ({ strokes }: Drawing) => distanceMeters(...strokes[0]!.map(toLatLon) as [LatLon, LatLon])
  /** Jalan yang selalu lebih panjang dari gambarnya sebanyak ini. */
  const winding = (by: number) => ({ drawing }: SnapAsk) => snapped(eastward(longM(drawing) * by))

  it('di mode yang jalannya lebih jauh, gambarnya dikecilkan dulu dan ikut dikembalikan', async () => {
    const server = io({ snap: winding(1.6) })
    const result = await routeDrawing('mobil', { ...LINE, start: { name: 'Monas', pos: START } }, server)
    if (!result.ok) throw new Error(result.reason)
    expect(longM(result.drawing!) / 1000).toBeCloseTo(100 / 1.6, 0)
    expect(result.drawing).toMatchObject({ km: 100, start: { name: 'Monas' } })
    expect(distanceMeters(toLatLon(result.drawing!.strokes[0]![0]!), START)).toBeLessThan(1)
    expect(server.asks.map(ask => ask.mode)).toEqual(server.asks.map(() => 'mobil'))
    expect(distanceMeters(server.traces[0]!.points[0]!, server.traces[0]!.points.at(-1)!) / 1000).toBeCloseTo(100, 0)
  })

  it('yang sudah sesuai langsung dikirim, dan gambarnya tidak berubah', async () => {
    const server = io({ snap: winding(1.27) })
    const result = await routeDrawing('sepeda', LINE, server)
    expect(server.asks).toHaveLength(1)
    expect(result.ok && result.drawing).toBeUndefined()
  })

  it('tanpa jarak yang diminta, ukurannya tidak pernah diubah', async () => {
    const server = io({ snap: winding(1.6) })
    const result = await routeDrawing('mobil', { ...LINE, km: undefined }, server)
    expect(server.asks).toHaveLength(1)
    expect(result.ok && result.drawing).toBeUndefined()
  })
})

describe('gambar yang terputus di server', () => {
  it('dicocokkan sekali lagi dengan menghindari tempat yang ditolak', async () => {
    const server = io({ cuts: [[[4, 6]], []] })
    const result = await routeDrawing('motor', DRAWING, server)
    expect(result.ok).toBe(true)
    expect(server.traces.map(trace => trace.mode)).toEqual(['motor', 'motor'])
    expect(server.asks[1]!.avoid).toEqual(server.traces[0]!.points.slice(4, 7).map(toPlane))
    expect(server.routes).toEqual([])
  })

  it('celah yang tersisa disambung dengan mode yang sama', async () => {
    const server = io({ cuts: [[[4, 6], [10, 11]], [[4, 6], [10, 11]]] })
    const result = await routeDrawing('motor', DRAWING, server)
    const { points } = server.traces[0]!
    expect(server.routes).toHaveLength(1)
    expect(server.routes[0]!.mode).toBe('motor')
    expect(server.routes[0]!.stops.map(stop => stop.pos)).toEqual([points[4], points[6], points[10], points[11]].map(point => ({ lat: point!.lat, lon: point!.lon })))
    if (!result.ok) throw new Error(result.reason)
    // Hanya kedua celahnya yang lewat jalan memutar. Ruas di antaranya memakai garis gambar.
    const detours = result.route.line.filter(point => point.lat > START.lat + 0.0005).map(point => point.lon)
    expect(detours).toEqual([(points[4]!.lon + points[6]!.lon) / 2, (points[10]!.lon + points[11]!.lon) / 2])
    expect(result.route).toMatchObject({ mode: 'motor', legEnds: [result.route.line.length - 1] })
    const length = result.route.line.slice(1).reduce((sum, point, i) => sum + distanceMeters(result.route.line[i]!, point), 0)
    expect(result.route.distanceKm).toBeCloseTo(length / 1000, 6)
    expect(distanceMeters(result.route.line.at(-1)!, points.at(-1)!)).toBeLessThan(0.1)
  })

  it('di gambar besar tiap celah disambung sendiri, karena jarak di antara celahnya ikut dihitung server', async () => {
    const cuts: [number, number][] = [[40, 42], [300, 301]]
    const server = io({ snap: Array.from({ length: 2 }, () => snapped(eastward(100_000))), cuts: [cuts, cuts] })
    const result = await routeDrawing('jalan', { ...DRAWING, km: 100 }, server)
    const { points } = server.traces[0]!
    expect(server.routes.map(({ mode, stops }) => [mode, ...stops.map(stop => stop.pos.lon)])).toEqual(cuts.map(cut => ['jalan', ...cut.map(at => points[at]!.lon)]))
    if (!result.ok) throw new Error(result.reason)
    const detours = result.route.line.filter(point => point.lat > START.lat + 0.0005).map(point => point.lon)
    expect(detours).toEqual(cuts.map(([from, to]) => (points[from]!.lon + points[to]!.lon) / 2))
    expect(result.route.line.at(-1)!.lon).toBeCloseTo(points.at(-1)!.lon)
  })

  it('kalau satu celah tidak bisa disambung, celah berikutnya tidak ditanyakan lagi', async () => {
    const cuts: [number, number][] = [[40, 42], [300, 301]]
    const server = io({ snap: Array.from({ length: 2 }, () => snapped(eastward(100_000))), cuts: [cuts, cuts], route: () => ({ ok: false, reason: 'no-path' }) })
    expect(await routeDrawing('jalan', { ...DRAWING, km: 100 }, server)).toEqual({ ok: false, reason: 'no-path' })
    expect(server.routes).toHaveLength(1)
  })

  it('percobaan pertama dipakai kalau yang kedua lebih buruk', async () => {
    const server = io({ cuts: [[[4, 6]], [[2, 3], [5, 6], [8, 9]]] })
    await routeDrawing('mobil', DRAWING, server)
    expect(server.routes[0]!.stops).toHaveLength(2)
  })

  it('jalan tol di penyambungnya tetap diberitahukan', async () => {
    const server = io({ cuts: [[[4, 6]], [[4, 6]]], route: ({ mode, stops }) => ({ ok: true, route: routeOf(mode, stops.map(stop => stop.pos), { hasToll: true }) }) })
    const result = await routeDrawing('mobil', DRAWING, server)
    expect(result.ok && result.route.hasToll).toBe(true)
  })

  it('terlalu banyak putusnya berarti gambarnya tidak bisa jadi rute', async () => {
    const cuts = [1, 3, 5, 7, 9, 11].map((at): [number, number] => [at, at + 1])
    const server = io({ cuts: [cuts, cuts] })
    expect(await routeDrawing('mobil', DRAWING, server)).toEqual({ ok: false, reason: 'no-path' })
    expect(server.routes).toEqual([])
  })
})

describe('kegagalan selalu disebutkan, tanpa mencoba mode lain', () => {
  it.each([
    ['offline', 'network'],
    ['no-roads', 'no-roads'],
    ['too-big', 'too-big'],
  ] as const)('pencocokan gagal karena %s', async (reason, expected) => {
    const server = io({ snap: [{ ok: false, reason }] })
    expect(await routeDrawing('sepeda', DRAWING, server)).toEqual({ ok: false, reason: expected })
    expect(server.traces).toEqual([])
  })

  it('server menolak garisnya', async () => {
    const server = io({ trace: { ok: false, reason: 'rate-limited' } })
    expect(await routeDrawing('sepeda', DRAWING, server)).toEqual({ ok: false, reason: 'rate-limited' })
    expect(server.traces.map(trace => trace.mode)).toEqual(['sepeda'])
  })

  it.each([
    [{ ok: false, reason: 'too-far', limitKm: 200 }, 'too-big'],
    [{ ok: false, reason: 'no-road-nearby' }, 'no-roads'],
  ] as const)('sebabnya disebut menurut gambarnya: %o', async (trace, reason) => {
    expect(await routeDrawing('jalan', DRAWING, io({ trace }))).toEqual({ ok: false, reason })
  })

  it('penyambungnya gagal', async () => {
    const server = io({ cuts: [[[4, 6]], [[4, 6]]], route: () => ({ ok: false, reason: 'no-path' }) })
    expect(await routeDrawing('sepeda', DRAWING, server)).toEqual({ ok: false, reason: 'no-path' })
    expect(server.routes.map(request => request.mode)).toEqual(['sepeda'])
  })
})
