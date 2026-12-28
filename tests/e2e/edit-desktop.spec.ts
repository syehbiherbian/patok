import type { Page } from '@playwright/test'
import type { RoutingCall } from './fakes'
import { expect, test } from '@playwright/test'
import { browserLink, downloadGpx, fakeServers, KOTA_TUA, middleOfLine, MONAS, readLink, straightRoute, tipOf, waitForStillMap } from './fakes'

async function drag(page: Page, from: { x: number, y: number }, dx: number, dy: number) {
  await page.mouse.move(from.x, from.y)
  await page.waitForTimeout(50)
  await page.mouse.down()
  await page.mouse.move(from.x + dx / 2, from.y + dy / 2, { steps: 4 })
  await page.mouse.move(from.x + dx, from.y + dy, { steps: 4 })
  await page.mouse.up()
}

/** Mengarahkan mouse ke tengah garis sampai pegangannya terlihat, seperti orang sebelum menggeser. */
async function hoverLine(page: Page) {
  const middle = await middleOfLine(page)
  await expect(async () => {
    await page.mouse.move(middle.x - 1, middle.y)
    await page.mouse.move(middle.x, middle.y)
    await expect(page.locator('[data-grip]')).toBeVisible({ timeout: 250 })
  }).toPass()
  return middle
}

async function dragLine(page: Page, dx: number) {
  await drag(page, await hoverLine(page), dx, 0)
}

async function openWalk(page: Page, answer?: (call: RoutingCall) => { status: number, body: unknown }) {
  const servers = await fakeServers(page, { answer })
  await page.goto('/')
  await readLink(page, browserLink('jalan'))
  await expect(page.getByRole('button', { name: 'Unduh GPX' })).toBeEnabled()
  await waitForStillMap(page)
  return servers
}

test('menggeser garis menambah satu titik, dan unduhannya mengikuti garis yang terlihat', async ({ page }) => {
  const { calls, problems } = await openWalk(page)
  await dragLine(page, 120)

  await expect(page.locator('[data-stop="via"]')).toHaveCount(1)
  await expect(page.getByRole('button', { name: 'Unduh GPX' })).toBeEnabled()
  expect(calls).toHaveLength(2)
  expect(calls[1]!.costing).toBe('pedestrian')
  expect(calls[1]!.locations.map(l => l.type)).toEqual(['break', 'break_through', 'break'])

  // Digeser lurus ke kanan: bujurnya bertambah, lintangnya tetap di tengah garis.
  const via = calls[1]!.locations[1]!
  expect(via.lat).toBeCloseTo((MONAS.lat + KOTA_TUA.lat) / 2, 3)
  expect(via.lon).toBeGreaterThan((MONAS.lon + KOTA_TUA.lon) / 2 + 0.003)

  const { track } = await downloadGpx(page)
  expect(track).toHaveLength(5)
  expect(track[2]![0]).toBeCloseTo(via.lat, 5)
  expect(track[2]![1]).toBeCloseTo(via.lon, 5)
  expect(problems).toEqual([])
})

test('titik geser bisa dihapus, diurungkan, dan rutenya dikembalikan ke awal', async ({ page }) => {
  const { calls } = await openWalk(page)
  await expect(page.getByRole('button', { name: 'Urungkan' })).toHaveCount(0)
  await dragLine(page, 120)
  const vias = page.locator('[data-stop="via"]')
  await expect(vias).toHaveCount(1)

  await page.getByRole('button', { name: /^Hapus/ }).click()
  await expect(vias).toHaveCount(0)
  await page.getByRole('button', { name: 'Urungkan' }).click()
  await expect(vias).toHaveCount(1)
  await page.getByRole('button', { name: 'Kembali ke rute awal' }).click()
  await expect(vias).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Unduh GPX' })).toBeEnabled()
  expect(calls.at(-1)!.locations).toEqual(calls[0]!.locations)
  await expect(page.getByRole('button', { name: 'Urungkan' })).toHaveCount(0)
})

test('titik yang melebihi batas server dijelaskan, dan langkahnya bisa diurungkan', async ({ page }) => {
  const { calls } = await openWalk(page, call => call.locations.length > 2
    ? { status: 400, body: { error_code: 150, error: 'Exceeded max locations: 2' } }
    : { status: 200, body: straightRoute(call) })
  await dragLine(page, 120)
  const message = page.getByRole('alert')
  await expect(message).toContainText('Titiknya terlalu banyak')
  await expect(message).toContainText('hanya menerima 2 titik')
  await expect(page.getByRole('button', { name: 'Unduh GPX' })).toHaveCount(0)

  await page.getByRole('button', { name: 'Urungkan' }).click()
  await expect(page.getByRole('button', { name: 'Unduh GPX' })).toBeEnabled()
  await expect(message).toHaveCount(0)
  expect(calls.map(c => c.costing)).toEqual(['pedestrian', 'pedestrian', 'pedestrian'])
})

test('penanda tujuan bisa dipindahkan', async ({ page }) => {
  const { calls } = await openWalk(page)
  const box = await page.locator('[data-stop="B"]').boundingBox()
  await drag(page, { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 }, -60, 0)
  await expect.poll(() => calls.length).toBe(2)
  expect(calls[1]!.locations).toHaveLength(2)
  expect(calls[1]!.locations[0]).toEqual(calls[0]!.locations[0])
  expect(calls[1]!.locations[1]!.lat).toBeCloseTo(KOTA_TUA.lat, 3)
  expect(calls[1]!.locations[1]!.lon).toBeLessThan(KOTA_TUA.lon - 0.001)
})

test('menggeser peta di luar garis tidak mengubah rute', async ({ page }) => {
  const { calls } = await openWalk(page)
  const middle = await middleOfLine(page)
  await drag(page, { x: middle.x + 150, y: middle.y }, 80, 40)
  await page.waitForTimeout(400)
  expect(calls).toHaveLength(1)
  await expect(page.locator('[data-stop="via"]')).toHaveCount(0)
})

test('pegangan garis tetap terlihat selama mouse menyusuri garis', async ({ page }) => {
  await openWalk(page)
  const [a, b] = [await tipOf(page, 'A'), await tipOf(page, 'B')]
  const grip = page.locator('[data-grip]')
  await expect(grip).toBeHidden()
  await hoverLine(page)
  for (const along of [0.35, 0.4, 0.45, 0.5, 0.55]) {
    await page.mouse.move(a.x + (b.x - a.x) * along, a.y + (b.y - a.y) * along)
    await expect(grip, `di ${along} bagian garis`).toBeVisible({ timeout: 300 })
  }
  await page.mouse.move(a.x + 200, a.y - 60)
  await expect(grip).toBeHidden()
})
