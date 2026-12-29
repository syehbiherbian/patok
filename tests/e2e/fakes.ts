import { readFile } from 'node:fs/promises'
import type { Page, Route } from '@playwright/test'
import { expect } from '@playwright/test'
import { cityRoads, encodeTile } from '../city'

interface Location { lat: number, lon: number, type: string }
export interface RoutingCall { costing: string, costing_options?: Record<string, unknown>, locations: Location[] }
export interface TraceCall { costing: string, shape: { lat: number, lon: number }[] }

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }
const MAP_ATTRIBUTION = 'OpenFreeMap © OpenMapTiles Data from OpenStreetMap'

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', headers: CORS, body: JSON.stringify(body) })

/**
 * Mengganti semua server luar, supaya tes tidak membebani server publik dan hasilnya selalu sama.
 * Valhalla tiruannya menghubungkan titik dengan garis lurus dan mencatat tiap permintaan. Petanya
 * kosong, kecuali kalau `streets` diisi: mulai zoom 10 seluruh dunia jadi kota kotak-kotak.
 */
export async function fakeServers(page: Page, options: {
  answer?: (call: RoutingCall) => { status: number, body: unknown }
  roads?: () => { status: number, body: unknown }
  resolve?: (shortLink: string) => { status: number, body: unknown }
  trace?: (call: TraceCall) => { status: number, body: unknown }
  /** false berarti petaknya sedang tidak bisa diunduh. */
  streets?: () => boolean
} = {}) {
  const calls: RoutingCall[] = []
  const traceCalls: TraceCall[] = []
  const placeCalls: string[] = []
  const roadCalls: { costing: string }[] = []
  const problems: string[] = []
  page.on('pageerror', error => problems.push(error.message))

  await page.route('**/*', (route) => {
    const url = new URL(route.request().url())
    if (url.hostname === '127.0.0.1') return route.fallback()
    problems.push(`permintaan keluar yang tidak terduga: ${url.href}`)
    return route.abort()
  })
  const city = options.streets && Buffer.from(encodeTile(cityRoads()))
  await page.route('https://tiles.openfreemap.org/**', (route) => {
    const url = route.request().url()
    if (url.endsWith('/planet')) {
      return json(route, { tilejson: '3.0.0', tiles: ['https://tiles.openfreemap.org/{z}/{x}/{y}.pbf'], maxzoom: 14, attribution: MAP_ATTRIBUTION })
    }
    if (options.streets?.() === false) return route.fulfill({ status: 503, headers: CORS })
    const zoom = Number(new URL(url).pathname.split('/')[1])
    const body = city && zoom >= 10 ? city : ''
    return route.fulfill({ status: 200, contentType: 'application/x-protobuf', headers: CORS, body })
  })
  await page.route('https://photon.komoot.io/**', (route) => {
    placeCalls.push(new URL(route.request().url()).searchParams.get('q')!)
    return json(route, { features: SOME_PLACES })
  })
  await page.route('https://valhalla1.openstreetmap.de/**', async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    if (route.request().url().endsWith('/trace_attributes')) {
      roadCalls.push(route.request().postDataJSON())
      const { status, body } = options.roads?.() ?? { status: 200, body: SOME_ROADS }
      return json(route, body, status)
    }
    if (route.request().url().endsWith('/trace_route')) {
      const call = route.request().postDataJSON() as TraceCall
      traceCalls.push(call)
      const { status, body } = options.trace?.(call) ?? { status: 200, body: tracedRoute(call) }
      return json(route, body, status)
    }
    const call = route.request().postDataJSON() as RoutingCall
    calls.push(call)
    const { status, body } = options.answer?.(call) ?? { status: 200, body: straightRoute(call) }
    return json(route, body, status)
  })
  if (options.resolve) {
    await page.route('**/api/resolve', (route) => {
      const { status, body } = options.resolve!(route.request().postDataJSON().url)
      return json(route, body, status)
    })
  }
  return { calls, traceCalls, roadCalls, placeCalls, problems }
}

const SOME_ROADS = {
  edges: [
    { length: 4.2, use: 'road', road_class: 'primary', surface: 'paved_smooth' },
    { length: 1.4, use: 'footway', road_class: 'service_other', surface: 'compacted' },
    { length: 0.032, use: 'cycleway', road_class: 'service_other', surface: 'paved' },
  ],
}

export const ALUN_ALUN = { lat: -6.9218, lon: 107.6098 }

const SOME_PLACES = [
  { geometry: { coordinates: [107.64, -6.89] }, properties: { name: 'Jawa Barat', country: 'Indonesia', extent: [106.37, -5.92, 108.85, -7.82] } },
  { geometry: { coordinates: [107.609, -6.915] }, properties: { name: 'Bandung', state: 'Jawa Barat', country: 'Indonesia', extent: [107.55, -6.86, 107.67, -6.97] } },
  { geometry: { coordinates: [ALUN_ALUN.lon, ALUN_ALUN.lat] }, properties: { name: 'Alun-Alun Bandung', city: 'Bandung', state: 'Jawa Barat', country: 'Indonesia' } },
  { geometry: { coordinates: [107.6095, -6.9212] }, properties: { name: 'Museum Konferensi Asia Afrika', city: 'Bandung', state: 'Jawa Barat', country: 'Indonesia' } },
]

/** Server menerima garis dari gambar apa adanya, tanpa terputus. */
export function tracedRoute({ shape }: TraceCall) {
  return {
    trip: {
      legs: [{ shape: encodePolyline(shape), elevation: [10, 40], elevation_interval: 30 }],
      summary: { length: 4.321, has_toll: false },
      locations: [{ original_index: 0 }, { original_index: shape.length - 1 }],
    },
  }
}

export function straightRoute(call: RoutingCall, hasToll = false) {
  const legs = call.locations.slice(1).map((to, i) => {
    const from = call.locations[i]!
    const middle = { lat: (from.lat + to.lat) / 2, lon: (from.lon + to.lon) / 2 }
    return { shape: encodePolyline([from, middle, to]), elevation: [10, 40], elevation_interval: 30 }
  })
  return { trip: { legs, summary: { length: 5.632, has_toll: hasToll } } }
}

/** Kebalikan dari decoder milik situs, sengaja ditulis terpisah. */
function encodePolyline(points: { lat: number, lon: number }[]): string {
  let text = ''
  let previous = [0, 0]
  for (const { lat, lon } of points) {
    const current = [Math.round(lat * 1e6), Math.round(lon * 1e6)]
    current.forEach((value, i) => {
      const delta = value - previous[i]!
      let rest = delta < 0 ? ~(delta << 1) : delta << 1
      while (rest >= 0x20) {
        text += String.fromCharCode((0x20 | (rest & 0x1F)) + 63)
        rest >>= 5
      }
      text += String.fromCharCode(rest + 63)
    })
    previous = current
  }
  return text
}

export const MONAS = { lat: -6.1754, lon: 106.8272 }
export const KOTA_TUA = { lat: -6.1352, lon: 106.8133 }

/** Bentuk link dari Google Maps di komputer. Tanpa `mode`, link-nya tidak menyebut mode perjalanan. */
export function browserLink(mode?: 'mobil' | 'sepeda' | 'jalan'): string {
  const code = mode && `!3e${{ mobil: 0, sepeda: 1, jalan: 2 }[mode]}`
  return `https://www.google.com/maps/dir/Monumen+Nasional/Museum+Fatahillah/data=!4m14!4m13!1m5!1m1!1s0x0:0x0!2m2!1d${MONAS.lon}!2d${MONAS.lat}!1m5!1m1!1s0x0:0x0!2m2!1d${KOTA_TUA.lon}!2d${KOTA_TUA.lat}${code ?? ''}`
}

export async function readLink(page: Page, link: string) {
  await page.getByLabel('Link rute Google Maps').fill(link)
  await page.getByRole('button', { name: 'Baca link' }).click()
}

/** Mengunduh GPX lewat tombolnya, lalu membaca titik-titik di dalamnya. */
export async function downloadGpx(page: Page) {
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Unduh GPX' }).click()])
  const gpx = await readFile(await file.path(), 'utf8')
  const track = [...gpx.matchAll(/<trkpt lat="([^"]+)" lon="([^"]+)"/g)].map(m => [Number(m[1]), Number(m[2])])
  return { name: file.suggestedFilename(), gpx, track }
}

/** Menunggu peta benar-benar diam. Kameranya terbang ke rute, dan setelah digeser cepat masih meluncur. */
export async function waitForStillMap(page: Page) {
  let previous = ''
  let unchanged = 0
  await expect.poll(async () => {
    const box = await page.locator('[data-stop="A"]').boundingBox()
    const current = box ? `${box.x},${box.y}` : ''
    unchanged = current && current === previous ? unchanged + 1 : 0
    previous = current
    return unchanged
  }, { intervals: [120] }).toBeGreaterThanOrEqual(4)
}

/** Ujung bawah penanda, yaitu tempat titik itu berada di layar. */
export async function tipOf(page: Page, letter: string) {
  const box = await page.locator(`[data-stop="${letter}"]`).boundingBox()
  return { x: box!.x + box!.width / 2, y: box!.y + box!.height }
}

/** Garis tiruannya lurus, jadi tengah garis ada di tengah kedua penanda. */
export async function middleOfLine(page: Page) {
  const [a, b] = [await tipOf(page, 'A'), await tipOf(page, 'B')]
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
}

type Spot = [x: number, y: number]

/** Menarik satu garis dengan jari di HP, atau dengan mouse di komputer. */
export async function drag(page: Page, points: Spot[], isTouch: boolean) {
  const [start, ...rest] = points
  if (!isTouch) {
    await page.mouse.move(...start!)
    await page.mouse.down()
    for (const point of rest) await page.mouse.move(...point)
    await page.mouse.up()
    return
  }
  const browser = await page.context().newCDPSession(page)
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', spots: Spot[]) =>
    browser.send('Input.dispatchTouchEvent', { type, touchPoints: spots.map(([x, y], id) => ({ x, y, id })) })
  await send('touchStart', [start!])
  for (const point of rest) await send('touchMove', [point])
  await send('touchEnd', [])
}

/** Dua jari sekaligus, dari posisi pertama ke posisi kedua. */
export async function pinch(page: Page, from: [Spot, Spot], to: [Spot, Spot]) {
  const browser = await page.context().newCDPSession(page)
  const at = (share: number) => from.map(([x, y], id) => ({ x: x + (to[id]![0] - x) * share, y: y + (to[id]![1] - y) * share, id }))
  await browser.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0).slice(0, 1) })
  await browser.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0) })
  for (let i = 1; i <= 10; i++) {
    await browser.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(i / 10) })
    // Petanya bergerak per frame, seperti saat dicubit jari sungguhan.
    await page.waitForTimeout(16)
  }
  await browser.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
}
