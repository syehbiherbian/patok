import { expect, test } from '@playwright/test'
import { drag, fakeServers, pinch } from './fakes'

test.use({
  geolocation: { latitude: -6.2, longitude: 106.83 },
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

test('ukuran petanya tetap apa pun pesannya, karena cubitan batal kalau petanya berubah ukuran', async ({ page }) => {
  const heights = await page.evaluateHandle(() => {
    const seen = new Set<number>()
    new ResizeObserver(([entry]) => seen.add(Math.round(entry!.contentRect.height))).observe(document.querySelector('.maplibregl-map')!)
    return seen
  })
  const box = (await page.locator('[data-sketch]').boundingBox())!
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
  const draw = (radius: number) => drag(page, Array.from({ length: 13 }, (_, i): [number, number] => [x + radius * Math.sin(i / 6 * Math.PI), y - radius * Math.cos(i / 6 * Math.PI)]), true)

  // Lebih kecil dari satu blok kota, jadi tidak ada jalan yang bisa mengikutinya.
  await draw(12)
  await expect(page.getByText('Jalannya terlalu jarang')).toBeVisible()
  await page.getByRole('button', { name: 'Hapus gambar' }).click()
  await page.getByRole('button', { name: 'Geser' }).click()
  await expect(page.getByRole('heading', { name: 'Geser peta ke tempatnya' })).toBeVisible()
  await page.getByRole('button', { name: 'Pensil' }).click()
  await draw(80)
  await expect(page.getByText('Timpa garisnya untuk memperbaiki')).toBeVisible()
  await page.getByRole('button', { name: 'Cari posisi pas' }).click()
  await expect(page.getByText(/^Posisi 1\/\d$/)).toBeVisible()
  expect(await heights.evaluate(seen => [...seen])).toHaveLength(1)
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
