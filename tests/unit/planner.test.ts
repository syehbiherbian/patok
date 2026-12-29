import { describe, expect, it, vi } from 'vitest'
import type { Drawing } from '~/lib/sketch/drawing'
import type { Mode, RoadsResult, Route, RouteRequest, RouteResult } from '~/lib/types'
import type { DrawnResult } from '~/lib/planner'
import { createPlanner } from '~/lib/planner'
import { PARIS_WALK, PERTH_NO_COORDS } from '../fixtures/links'

const NO_MODE = 'https://www.google.com/maps/dir/-6.1754,106.8272/-6.1352,106.8133'
const WALK = `${NO_MODE}/data=!4m2!4m1!3e2`
const ROADS: RoadsResult = { ok: true, roads: { kinds: [{ label: 'Jalan kecil', km: 1 }], surfaces: [] } }
const TITIK = { lat: -6.156, lon: 106.817 }
const HATI: Drawing = { strokes: [[{ x: 0, y: 0 }, { x: 100, y: 0 }]], isLoop: false, name: 'Hati' }

function routeFor(request: RouteRequest): Route {
  return {
    mode: request.mode,
    distanceKm: request.stops.length,
    ascentM: 0,
    descentM: 0,
    hasToll: false,
    line: request.stops.map(s => ({ ...s.pos, ele: null })),
    legEnds: request.stops.slice(1).map((_, i) => i + 1),
  }
}

/**
 * Planner sungguhan. Yang diganti hanya panggilan jaringannya: buka short link, hitung rute, ubah gambar
 * jadi rute, dan data jalan.
 * `hold` menahan jawaban short link, untuk meniru jaringan yang lambat.
 */
function setup(
  answer: (request: RouteRequest) => RouteResult | Promise<RouteResult> = r => ({ ok: true, route: routeFor(r) }),
  hold: () => Promise<void> = async () => {},
  roads: (route: Route) => RoadsResult | Promise<RoadsResult> = () => ROADS,
  draw: (mode: Mode) => DrawnResult | Promise<DrawnResult> = mode => ({ ok: true, route: routeFor({ mode, stops: [{ pos: TITIK, via: false }] }) }),
) {
  const requests: RouteRequest[] = []
  const expanded: string[] = []
  const asked: Route[] = []
  const drawn: { mode: Mode, drawing: Drawing }[] = []
  const planner = createPlanner({
    async expand(url) {
      expanded.push(url)
      await hold()
      return url.endsWith('/ada') ? { ok: true, url: WALK } : { ok: false, reason: 'not-found' }
    },
    async route(request) {
      requests.push(request)
      return answer(request)
    },
    async draw(mode, drawing) {
      drawn.push({ mode, drawing })
      return draw(mode)
    },
    async roads(route) {
      asked.push(route)
      return roads(route)
    },
  })
  return { planner, requests, expanded, asked, drawn }
}

const modes = (requests: RouteRequest[]) => requests.map(r => r.mode)

describe('mode perjalanan', () => {
  it('menghitung rute satu kali dengan mode dari link', async () => {
    const { planner, requests } = setup()
    await planner.readText(PARIS_WALK)
    expect(modes(requests)).toEqual(['jalan'])
    expect(planner.phase.value).toBe('map')
    expect(planner.route.value?.mode).toBe('jalan')
  })

  it('bertanya dulu kalau link tidak menyebut mode, tanpa menghitung apa pun', async () => {
    const { planner, requests } = setup()
    await planner.readText(NO_MODE)
    expect(planner.question.value).toBe('missing')
    expect(planner.phase.value).toBe('start')
    expect(requests).toEqual([])

    await planner.chooseMode('sepeda')
    expect(planner.question.value).toBeNull()
    expect(modes(requests)).toEqual(['sepeda'])
    expect(planner.phase.value).toBe('map')
  })

  it('kembali ke keadaan semula kalau pertanyaan modenya ditutup', async () => {
    const { planner, requests } = setup()
    await planner.readText(NO_MODE)
    planner.dropQuestion()
    expect(planner.question.value).toBeNull()
    expect(planner.phase.value).toBe('start')
    expect(requests).toEqual([])
  })

  it('membiarkan rute yang sedang tampil sampai mode untuk link baru dipilih', async () => {
    const { planner, requests } = setup()
    await planner.readText(PARIS_WALK)
    await planner.addVia(0, TITIK)
    const shown = { route: planner.route.value, stops: planner.stops.value }

    await planner.readText(NO_MODE)
    planner.dropQuestion()
    expect({ route: planner.route.value, stops: planner.stops.value }).toEqual(shown)
    expect(planner.mode.value).toBe('jalan')
    expect(planner.canUndo.value).toBe(true)

    await planner.readText(NO_MODE)
    await planner.chooseMode('jalan')
    expect(requests.at(-1)!.stops.map(s => s.pos.lat)).toEqual([-6.1754, -6.1352])
    expect(planner.canUndo.value).toBe(false)
  })

  it('tetap di mode yang sama dan tidak mencoba mode lain kalau rutenya gagal', async () => {
    const { planner, requests } = setup(() => ({ ok: false, reason: 'no-path' }))
    await planner.readText(WALK)
    expect(modes(requests)).toEqual(['jalan'])
    expect(planner.mode.value).toBe('jalan')
    expect(planner.route.value).toBeNull()
    expect(planner.routeProblem.value).toEqual({ ok: false, reason: 'no-path' })
  })

  it('mengulang permintaan yang sama persis saat user menekan coba lagi', async () => {
    const answers: RouteResult[] = [{ ok: false, reason: 'network' }]
    const { planner, requests } = setup(r => answers.pop() ?? { ok: true, route: routeFor(r) })
    await planner.readText(WALK)
    await planner.retry()
    expect(requests[1]).toEqual(requests[0])
    expect(planner.routeProblem.value).toBeNull()
    expect(planner.route.value?.mode).toBe('jalan')
  })

  it('memakai titik yang sama saat user mengganti mode, dan mengingat mode asal dari link', async () => {
    const { planner, requests } = setup()
    await planner.readText(WALK)
    expect(planner.changedFrom.value).toBeNull()

    await planner.chooseMode('motor')
    expect(modes(requests)).toEqual(['jalan', 'motor'])
    expect(requests[1]!.stops).toEqual(requests[0]!.stops)
    expect(planner.changedFrom.value).toBe('jalan')
  })

  it('tidak menghitung ulang kalau mode yang dipilih sudah aktif', async () => {
    const { planner, requests } = setup()
    await planner.readText(WALK)
    await planner.chooseMode('jalan')
    expect(requests).toHaveLength(1)
  })
})

describe('titik tanpa koordinat', () => {
  it('menunggu tiap titik ditentukan user sebelum menghitung rute', async () => {
    const { planner, requests } = setup()
    await planner.readText(PERTH_NO_COORDS)
    expect(planner.phase.value).toBe('place-stop')
    expect(planner.stopToPlace.value).toBe(0)

    await planner.placeStop(0, { lat: -31.95, lon: 115.86 })
    expect(planner.stopToPlace.value).toBe(1)
    expect(requests).toEqual([])

    await planner.placeStop(1, { lat: -31.973, lon: 115.853 })
    expect(planner.phase.value).toBe('map')
    expect(requests[0]!.stops.map(s => s.pos.lat)).toEqual([-31.95, -31.973])
    expect(planner.stops.value[1]!.name).toContain('The Station')
  })
})

describe('mengedit rute', () => {
  it('menyisipkan titik geser di ruas yang digeser', async () => {
    const { planner, requests } = setup()
    await planner.readText(`${WALK.replace('/data=', '/-6.12,106.8/data=')}`)
    await planner.addVia(1, TITIK)
    expect(requests[1]!.stops.map(s => s.pos.lat)).toEqual([-6.1754, -6.1352, -6.156, -6.12])
    expect(requests[1]!.stops.map(s => s.via)).toEqual([false, false, true, false])
  })

  it('memindahkan, menghapus, dan mengurungkan satu per satu', async () => {
    const { planner } = setup()
    const lats = () => planner.stops.value.map(s => s.pos!.lat)
    await planner.readText(WALK)
    expect(planner.canUndo.value).toBe(false)

    await planner.addVia(0, TITIK)
    await planner.moveStop(1, { lat: -6.16, lon: 106.82 })
    expect(lats()).toEqual([-6.1754, -6.16, -6.1352])

    await planner.undo()
    expect(lats()).toEqual([-6.1754, -6.156, -6.1352])

    await planner.removeVia(1)
    expect(lats()).toEqual([-6.1754, -6.1352])

    await planner.undo()
    await planner.undo()
    expect(lats()).toEqual([-6.1754, -6.1352])
    expect(planner.canUndo.value).toBe(false)
  })

  it('mengabaikan geseran pada garis lama selama rute baru dihitung', async () => {
    let finish: () => void = () => {}
    let slow = false
    const { planner } = setup(async (request) => {
      if (slow) await new Promise<void>(resolve => (finish = resolve))
      return { ok: true, route: routeFor(request) }
    })
    await planner.readText(WALK)
    slow = true
    const first = planner.addVia(0, TITIK)
    // Garis yang terlihat masih punya satu ruas, sedangkan titiknya sudah tiga.
    void planner.addVia(0, { lat: -6.14, lon: 106.81 })
    expect(planner.stops.value.map(s => s.pos!.lat)).toEqual([-6.1754, -6.156, -6.1352])
    finish()
    await first
  })

  it('tidak bisa menghapus titik utama', async () => {
    const { planner, requests } = setup()
    await planner.readText(WALK)
    await planner.removeVia(0)
    expect(planner.stops.value).toHaveLength(2)
    expect(requests).toHaveLength(1)
  })

  it('kembali ke rute awal dengan mode dan titik pertama yang lengkap, bukan ke pertanyaan awal', async () => {
    const { planner } = setup()
    await planner.readText(NO_MODE)
    await planner.chooseMode('sepeda')
    await planner.addVia(0, TITIK)
    await planner.chooseMode('mobil')
    await planner.reset()
    expect(planner.phase.value).toBe('map')
    expect(planner.mode.value).toBe('sepeda')
    expect(planner.stops.value).toHaveLength(2)
    expect(planner.canUndo.value).toBe(false)
  })
})

describe('urutan jawaban', () => {
  it('mengabaikan jawaban lama yang datang setelah jawaban baru', async () => {
    const waiting = new Map<Mode, (result: RouteResult) => void>()
    const { planner } = setup(request => new Promise(resolve => waiting.set(request.mode, resolve)))
    const reply = (mode: Mode) => waiting.get(mode)!({ ok: true, route: routeFor({ mode, stops: [] }) })

    const first = planner.readText(WALK)
    await vi.waitFor(() => expect(waiting.has('jalan')).toBe(true))
    const second = planner.chooseMode('motor')
    reply('motor')
    reply('jalan')
    await Promise.all([first, second])
    expect(planner.route.value?.mode).toBe('motor')
    expect(planner.isRouting.value).toBe(false)
  })

  it('mengabaikan rute link lama yang baru selesai setelah mode untuk link baru dipilih', async () => {
    const waiting = new Map<Mode, (result: RouteResult) => void>()
    const { planner } = setup(request => new Promise(resolve => waiting.set(request.mode, resolve)))
    const reply = (mode: Mode) => waiting.get(mode)!({ ok: true, route: routeFor({ mode, stops: [] }) })

    const first = planner.readText(WALK)
    await vi.waitFor(() => expect(waiting.has('jalan')).toBe(true))
    await planner.readText(NO_MODE)
    const second = planner.chooseMode('motor')
    reply('jalan')
    await first
    expect(planner.route.value).toBeNull()
    expect(planner.isRouting.value).toBe(true)
    reply('motor')
    await second
    expect(planner.route.value?.mode).toBe('motor')
  })

  it('mengabaikan short link yang baru terbuka setelah link lain dibaca', async () => {
    let release: () => void = () => {}
    const { planner, requests } = setup(undefined, () => new Promise(resolve => (release = resolve)))
    const slow = planner.readText('https://maps.app.goo.gl/ada')
    await planner.readText(PARIS_WALK)
    release()
    await slow
    expect(planner.stops.value[0]!.name).toBe('Tour Eiffel')
    expect(requests).toHaveLength(1)
  })

  it('tidak membuka rute lagi kalau user sudah kembali ke halaman awal', async () => {
    let release: () => void = () => {}
    const { planner, requests } = setup(undefined, () => new Promise(resolve => (release = resolve)))
    const slow = planner.readText('https://maps.app.goo.gl/ada')
    expect(planner.isReading.value).toBe(true)
    planner.startOver()
    release()
    await slow
    expect(planner.phase.value).toBe('start')
    expect(planner.isReading.value).toBe(false)
    expect(requests).toEqual([])
  })

  it('menahan unduhan selama rute baru masih dihitung', async () => {
    let finish: () => void = () => {}
    let slow = false
    const { planner } = setup(async (request) => {
      if (slow) await new Promise<void>(resolve => (finish = resolve))
      return { ok: true, route: routeFor(request) }
    })
    await planner.readText(WALK)
    expect(planner.canDownload.value).toBe(true)

    slow = true
    const editing = planner.addVia(0, TITIK)
    expect(planner.canDownload.value).toBe(false)
    finish()
    await editing
    expect(planner.canDownload.value).toBe(true)
  })
})

describe('membaca link', () => {
  it('membuka short link lewat server lebih dulu', async () => {
    const { planner, requests, expanded } = setup()
    await planner.readText('Lihat rutenya https://maps.app.goo.gl/ada')
    expect(expanded).toEqual(['https://maps.app.goo.gl/ada'])
    expect(modes(requests)).toEqual(['jalan'])
  })

  it.each([
    ['besok lari di GBK', 'no-link'],
    ['https://maps.app.goo.gl/hilang', 'short-link-not-found'],
    ['https://www.google.com/maps/place/Monas/', 'not-directions'],
    ['https://www.google.com/maps/d/u/0/viewer?mid=1AbC', 'my-maps'],
  ])('menjelaskan kenapa tidak terbaca: %s', async (text, problem) => {
    const { planner, requests } = setup()
    await planner.readText(text)
    expect(planner.linkProblem.value).toBe(problem)
    expect(planner.phase.value).toBe('start')
    expect(requests).toEqual([])
  })

  it('mempertahankan rute yang sudah ada kalau link berikutnya tidak terbaca', async () => {
    const { planner } = setup()
    await planner.readText(WALK)
    await planner.readText('bukan link')
    expect(planner.linkProblem.value).toBe('no-link')
    expect(planner.phase.value).toBe('map')
    expect(planner.route.value).not.toBeNull()
  })

  it('kembali ke halaman awal dalam keadaan bersih, termasuk saat modenya masih ditanyakan', async () => {
    const { planner } = setup()
    await planner.readText(WALK)
    await planner.readText(NO_MODE)
    planner.startOver()
    expect(planner.question.value).toBeNull()
    expect(planner.phase.value).toBe('start')
    expect(planner.mode.value).toBeNull()
    expect(planner.route.value).toBeNull()
  })

  it('melupakan suntingan lama saat link baru dibaca', async () => {
    const { planner } = setup()
    await planner.readText(WALK)
    await planner.addVia(0, TITIK)
    await planner.readText(PARIS_WALK)
    expect(planner.canUndo.value).toBe(false)
    expect(planner.stops.value[0]!.name).toBe('Tour Eiffel')
  })
})

describe('data jalan', () => {
  it('baru diminta saat user membukanya, dan hanya sekali untuk rute yang sama', async () => {
    const { planner, asked } = setup()
    await planner.readText(WALK)
    expect(asked).toEqual([])
    expect(planner.roads.value).toBeNull()

    const first = planner.loadRoads()
    expect(planner.isReadingRoads.value).toBe(true)
    await Promise.all([first, planner.loadRoads()])
    await planner.loadRoads()
    expect(asked).toEqual([planner.route.value])
    expect(planner.isReadingRoads.value).toBe(false)
    expect(planner.roads.value).toEqual(ROADS)
  })

  it('hilang begitu rutenya berubah, tanpa meminta ulang', async () => {
    const { planner, asked } = setup()
    await planner.readText(WALK)
    await planner.loadRoads()
    await planner.addVia(0, TITIK)
    expect(planner.roads.value).toBeNull()
    expect(asked).toHaveLength(1)
  })

  it('jawaban untuk rute lama tidak dipasang di rute baru', async () => {
    let reply = (_: RoadsResult) => {}
    const { planner } = setup(undefined, undefined, () => new Promise(resolve => (reply = resolve)))
    await planner.readText(WALK)
    const late = planner.loadRoads()
    await planner.chooseMode('sepeda')
    reply(ROADS)
    await late
    expect(planner.roads.value).toBeNull()
    expect(planner.isReadingRoads.value).toBe(false)
  })

  it('bisa dicoba lagi setelah gagal, dan rutenya tetap ada', async () => {
    const answers: RoadsResult[] = [{ ok: false, reason: 'network' }, ROADS]
    const { planner } = setup(undefined, undefined, () => answers.shift()!)
    await planner.readText(WALK)
    await planner.loadRoads()
    expect(planner.roads.value).toEqual({ ok: false, reason: 'network' })
    expect(planner.canDownload.value).toBe(true)
    await planner.loadRoads()
    expect(planner.roads.value).toEqual(ROADS)
  })

  it('tidak meminta apa pun kalau belum ada rute', async () => {
    const { planner, asked } = setup()
    await planner.loadRoads()
    expect(asked).toEqual([])
  })
})

describe('rute dari gambar', () => {
  /** Papan gambar yang terbuka dengan mode pilihan user. */
  async function draw(mode: Mode, ...options: Parameters<typeof setup>) {
    const result = setup(...options)
    result.planner.startDrawing()
    await result.planner.chooseMode(mode)
    return result
  }

  it('menanyakan modenya dulu, tanpa pilihan bawaan', async () => {
    const { planner, drawn } = setup()
    planner.startDrawing()
    expect(planner.question.value).toBe('new-drawing')
    expect(planner.mode.value).toBeNull()
    expect(planner.phase.value).toBe('start')
    await planner.finishDrawing(HATI)
    expect(drawn).toEqual([])
  })

  it('tetap di halaman yang sama kalau pertanyaannya ditutup', () => {
    const { planner } = setup()
    planner.startDrawing()
    planner.dropQuestion()
    expect(planner.question.value).toBeNull()
    expect(planner.phase.value).toBe('start')
  })

  it.each<Mode>(['jalan', 'sepeda', 'motor', 'mobil'])('menghitung gambar dengan mode %s yang dipilih', async (mode) => {
    const { planner, drawn, requests } = await draw(mode)
    expect(planner.phase.value).toBe('draw')
    await planner.finishDrawing(HATI)
    expect(drawn).toEqual([{ mode, drawing: HATI }])
    expect(planner.phase.value).toBe('map')
    expect(planner.route.value?.mode).toBe(mode)
    expect(requests).toEqual([])
  })

  it('menampilkan sebab gagalnya dan tidak mencoba mode lain', async () => {
    const { planner, drawn } = await draw('motor', undefined, undefined, undefined, () => ({ ok: false, reason: 'no-path' }))
    await planner.finishDrawing(HATI)
    expect(planner.routeProblem.value?.reason).toBe('no-path')
    expect(planner.route.value).toBeNull()
    expect(drawn.map(call => call.mode)).toEqual(['motor'])
  })

  it('tidak menghitung apa pun saat modenya diganti di papan gambar', async () => {
    const { planner, drawn } = await draw('jalan')
    planner.askMode()
    expect(planner.question.value).toBe('other-mode')
    await planner.chooseMode('sepeda')
    expect(planner.question.value).toBeNull()
    expect(planner.phase.value).toBe('draw')
    expect(planner.mode.value).toBe('sepeda')
    expect(drawn).toEqual([])
  })

  it('menghitung ulang gambar yang sama saat modenya diganti setelah jadi rute', async () => {
    const { planner, drawn } = await draw('jalan')
    await planner.finishDrawing(HATI)
    await planner.chooseMode('mobil')
    expect(drawn.map(call => call.mode)).toEqual(['jalan', 'mobil'])
    expect(planner.route.value?.mode).toBe('mobil')
  })

  it('kalau ukurannya dipaskan untuk mode itu, gambar itulah yang dipakai seterusnya', async () => {
    const smaller = { ...HATI, name: 'Hati kecil' }
    const { planner, drawn } = await draw('jalan', undefined, undefined, undefined, mode =>
      ({ ok: true, route: routeFor({ mode, stops: [{ pos: TITIK, via: false }] }), drawing: mode === 'mobil' ? smaller : undefined }))
    await planner.finishDrawing(HATI)
    expect(planner.drawing.value).toBe(HATI)
    await planner.chooseMode('mobil')
    expect(planner.drawing.value).toBe(smaller)
    await planner.chooseMode('motor')
    expect(drawn.map(call => call.drawing.name)).toEqual(['Hati', 'Hati', 'Hati kecil'])
  })

  it('membuang rutenya saat gambarnya dibuka lagi', async () => {
    const { planner } = await draw('jalan')
    await planner.finishDrawing(HATI)
    planner.editDrawing()
    expect(planner.phase.value).toBe('draw')
    expect(planner.route.value).toBeNull()
    expect(planner.canDownload.value).toBe(false)
    expect(planner.mode.value).toBe('jalan')
  })

  it('mengabaikan jawaban yang datang setelah gambarnya dibuka lagi', async () => {
    let reply = (_: DrawnResult) => {}
    const { planner } = await draw('jalan', undefined, undefined, undefined, () => new Promise(resolve => reply = resolve))
    const waiting = planner.finishDrawing(HATI)
    planner.editDrawing()
    reply({ ok: true, route: routeFor({ mode: 'jalan', stops: [{ pos: TITIK, via: false }] }) })
    await waiting
    expect(planner.route.value).toBeNull()
    expect(planner.isRouting.value).toBe(false)
  })

  it('tidak menerima gambar kosong', async () => {
    const { planner, drawn } = await draw('jalan')
    await planner.finishDrawing({ strokes: [], isLoop: false, name: '' })
    expect(planner.phase.value).toBe('draw')
    expect(drawn).toEqual([])
  })

  it('melepas gambarnya saat link baru dibaca', async () => {
    const { planner } = await draw('jalan')
    await planner.finishDrawing(HATI)
    await planner.readText(PARIS_WALK)
    expect(planner.drawing.value).toBeNull()
    expect(planner.stops.value.length).toBeGreaterThan(1)
  })
})
