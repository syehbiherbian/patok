import type { Page } from '@playwright/test'
import { expect, test } from '@playwright/test'
import { drag, fakeServers, pinch, tipOf } from './fakes'

test.use({
  geolocation: { latitude: -6.2, longitude: 106.83, accuracy: 1000 },
  permissions: ['geolocation'],
  contextOptions: { reducedMotion: 'reduce' },
  // HP kecil dengan bilah alamat yang masih terlihat.
  viewport: { width: 360, height: 560 },
})

let isUp = true

test.beforeEach(async ({ page }) => {
  isUp = true
  await fakeServers(page, { streets: () => isUp })
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Baca link' })).toBeEnabled()
  await page.getByRole('button', { name: /Gambar rute sendiri/ }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Jalan kaki' }).click()
  await page.getByRole('button', { name: 'Ke lokasi saya' }).click()
  await expect(page.getByRole('heading', { name: 'Gambar pakai satu jari' })).toBeVisible()
})

test('dua jari menggerakkan peta tanpa meninggalkan coretan', async ({ page }) => {
  const box = (await page.locator('[data-sketch]').boundingBox())!
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
  await drag(page, Array.from({ length: 10 }, (_, i): [number, number] => [x - 50 + i * 10, y]), true)
  const line = page.locator('.sketch-line')
  await expect(line).toHaveCount(1)
  const width = async () => (await line.boundingBox())!.width
  const before = await width()
  expect(Math.abs(before - 90)).toBeLessThan(5)

  await pinch(page, [[x - 30, y - 40], [x + 30, y + 40]], [[x - 45, y - 60], [x + 45, y + 60]])
  await expect.poll(async () => await width() / before).toBeGreaterThan(1.4)
  await expect(line).toHaveCount(1)
  await page.getByRole('button', { name: 'Urungkan' }).click()
  await expect(page.getByRole('button', { name: 'Urungkan' })).toBeDisabled()
})

/** Semua tinggi peta yang pernah terjadi sejak sekarang. */
const mapHeights = (page: Page) => page.evaluateHandle(() => {
  const seen = new Set<number>()
  new ResizeObserver(([entry]) => seen.add(Math.round(entry!.contentRect.height))).observe(document.querySelector('.maplibregl-map')!)
  return seen
})

/** Menggambar lingkaran di tengah peta, atau di sebelahnya. */
async function drawCircle(page: Page, radius: number, aside = 0) {
  const box = (await page.locator('[data-sketch]').boundingBox())!
  const [x, y] = [box.x + box.width / 2 + aside, box.y + box.height / 2]
  await drag(page, Array.from({ length: 13 }, (_, i): [number, number] => [x + radius * Math.sin(i / 6 * Math.PI), y - radius * Math.cos(i / 6 * Math.PI)]), true)
}

test('ukuran petanya tetap apa pun pesannya, karena cubitan batal kalau petanya berubah ukuran', async ({ page }) => {
  const heights = await mapHeights(page)

  // Lebih kecil dari satu blok kota, jadi tidak ada jalan yang bisa mengikutinya.
  await drawCircle(page, 12)
  await expect(page.getByText('Jalannya terlalu jarang')).toBeVisible()
  await expect(page.getByText('Coba ubah jaraknya')).toBeVisible()
  await page.getByRole('button', { name: 'Hapus gambar' }).click()
  await page.getByRole('button', { name: 'Geser' }).click()
  await expect(page.getByRole('heading', { name: 'Geser peta ke tempatnya' })).toBeVisible()
  await page.getByRole('button', { name: 'Pensil' }).click()
  await drawCircle(page, 80)
  await expect(page.getByText('Timpa garisnya untuk memperbaiki')).toBeVisible()
  await page.getByRole('button', { name: 'Cari posisi pas' }).click()
  await expect(page.getByText(/^Posisi 1\/\d$/)).toBeVisible()
  expect(await heights.evaluate(seen => [...seen])).toHaveLength(1)
})

test('peta yang sedang digeser tidak direbut dari jarinya saat posisi gambarnya ketemu', async ({ page }) => {
  let release = () => {}
  const released = new Promise<void>(resolve => (release = resolve))
  await page.getByLabel('Cari tempat').fill('alun')
  await page.getByRole('button', { name: 'Cari', exact: true }).click()
  await page.getByRole('button', { name: /^Alun-Alun Bandung/ }).click()
  await expect(page.getByRole('heading', { name: 'Mulai dari Alun-Alun Bandung' })).toBeVisible()
  // Petak yang kasar hanya diminta pencariannya, bukan petanya.
  await page.route(/openfreemap\.org\/1[0-2]\//, async (route) => {
    await released
    await route.fallback()
  })
  await page.getByRole('button', { name: 'Bentuk' }).click()
  const shapes = page.getByRole('dialog', { name: 'Pilih bentuk' })
  await shapes.getByLabel('Jarak rute').fill('20')
  await shapes.getByRole('button', { name: 'Hati' }).click()
  await expect(page.getByText('Mencari rute 20 km')).toBeVisible()

  const map = (await page.locator('[data-sketch]').boundingBox())!
  // Di antara tombol-tombol di kiri atas dan patok km di kiri bawah.
  const [x, y] = [map.x + 20, map.y + 155]
  const browser = await page.context().newCDPSession(page)
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', down = 0) =>
    browser.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y: y + down, id: 0 }] })
  const post = async () => (await tipOf(page, 'A')).y
  const before = await post()
  await touch('touchStart')
  for (const down of [10, 20, 30, 40]) await touch('touchMove', down)
  await expect.poll(async () => Math.round(await post() - before)).toBeGreaterThan(20)
  const held = await post()
  release()
  await expect(page.getByText(/^Mirip \d+%$/)).toBeVisible()
  await expect(page.getByText(/^Posisi 1\/\d$/)).toBeVisible()
  expect(Math.abs(await post() - held)).toBeLessThan(2)
  for (const down of [50, 60, 70]) await touch('touchMove', down)
  await expect.poll(async () => Math.round(await post() - held)).toBe(30)
  await touch('touchEnd')
})

test('semua alatnya terlihat di layar kecil, dan kotak pengaturnya tidak tertutup', async ({ page }) => {
  await page.getByRole('button', { name: 'Bentuk' }).click()
  const shapes = page.getByRole('dialog', { name: 'Pilih bentuk' })
  await expect(shapes.getByRole('button', { name: 'Lingkaran' })).toBeInViewport({ ratio: 1 })
  await shapes.getByRole('button', { name: 'Hati' }).click()
  await expect(page.getByText(/^Posisi 1\/\d$/)).toBeVisible()

  for (const name of ['Pensil', 'Geser', 'Bentuk', 'Tulisan', 'Jadikan rute', 'Urungkan', 'Hapus gambar', 'Posisi berikutnya']) {
    await expect(page.getByRole('button', { name })).toBeInViewport({ ratio: 1 })
  }
  expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBeLessThanOrEqual(0)

  const frame = (await page.locator('[data-sketch-frame]').boundingBox())!
  const map = (await page.locator('[data-sketch]').boundingBox())!
  expect(frame.x).toBeGreaterThanOrEqual(map.x)
  expect(frame.y).toBeGreaterThanOrEqual(map.y)
  const handle = (await page.locator('[data-sketch-handle]').boundingBox())!
  for (const [dx, dy] of [[0.5, 0.5], [0.3, 0.3], [0.7, 0.7]] as const) {
    const isOnTop = await page.evaluate(([x, y]) => document.elementFromPoint(x!, y!)?.closest('[data-sketch-handle]') !== null, [handle.x + handle.width * dx, handle.y + handle.height * dy])
    expect(isOnTop).toBe(true)
  }
})

test('ukuran petanya juga tetap selama ada tempat mulai, sepanjang apa pun namanya', async ({ page }) => {
  const heights = await mapHeights(page)
  await page.getByLabel('Cari tempat').fill('museum')
  await page.getByRole('button', { name: 'Cari', exact: true }).click()
  await page.getByRole('button', { name: /^Museum Konferensi Asia Afrika/ }).click()
  await expect(page.getByRole('heading', { name: 'Mulai dari Museum Konferensi Asia Afrika' })).toBeVisible()
  await drawCircle(page, 12, 90)
  await expect(page.getByText('Jalannya terlalu jarang')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Pindah ke patok A' })).toBeInViewport({ ratio: 1 })
  await page.getByRole('button', { name: 'Hapus gambar' }).click()
  await page.getByRole('button', { name: 'Bentuk' }).click()
  const shapes = page.getByRole('dialog', { name: 'Pilih bentuk' })
  await shapes.getByLabel('Jarak rute').fill('60')
  await shapes.getByRole('button', { name: 'Hati' }).click()
  await expect(page.getByText('Mencari rute 60 km')).toBeVisible()
  await expect(page.getByText(/^Posisi 1\/\d$/)).toBeVisible()
  await expect(page.getByText('Mulai dari Museum Konferensi Asia Afrika')).toBeInViewport({ ratio: 1 })
  expect(await heights.evaluate(seen => [...seen])).toHaveLength(1)
})
