import type { Page } from '@playwright/test'
import { expect, test } from '@playwright/test'
import { browserLink, fakeServers, readLink, straightRoute, tipOf, waitForStillMap } from './fakes'

const chart = (page: Page) => page.getByRole('slider', { name: 'Posisi di sepanjang rute' })
const showRoads = (page: Page) => page.getByRole('button', { name: 'Lihat tipe dan permukaan jalan' })
const position = (page: Page) => page.locator('[data-position]')

async function openRoute(page: Page) {
  await page.goto('/')
  await readLink(page, browserLink('jalan'))
  await expect(page.getByRole('button', { name: 'Unduh GPX' })).toBeEnabled()
}

test('grafik elevasi menunjukkan naik, turun, dan posisinya di peta', async ({ page }) => {
  const { problems } = await fakeServers(page)
  await openRoute(page)
  // Rute tiruannya naik lurus dari 10 m ke 40 m.
  await expect(page.getByText('Naik 30 m, turun 0 m')).toBeVisible()
  await expect(position(page)).toBeHidden()
  await waitForStillMap(page)

  await chart(page).scrollIntoViewIfNeeded()
  const box = (await chart(page).boundingBox())!
  await page.mouse.move(box.x + box.width - 1, box.y + box.height / 2)
  await expect(page.getByText('Ketinggian sekitar 40 m')).toBeVisible()
  await expect(position(page)).toBeVisible()
  const dot = (await position(page).boundingBox())!
  const end = await tipOf(page, 'B')
  expect(Math.hypot(dot.x + dot.width / 2 - end.x, dot.y + dot.height / 2 - end.y)).toBeLessThan(8)

  await page.mouse.move(box.x + box.width / 2, box.y - 60)
  await expect(position(page)).toBeHidden()
  await expect(page.getByText('Naik 30 m, turun 0 m')).toBeVisible()
  expect(problems).toEqual([])
})

test('grafik elevasi bisa dibaca dengan keyboard', async ({ page }) => {
  await fakeServers(page)
  await openRoute(page)
  await chart(page).focus()
  await page.keyboard.press('End')
  await expect(chart(page)).toHaveAttribute('aria-valuetext', '5,63 km, ketinggian sekitar 40 m, naik 1%')
  await expect(page.getByText('Ketinggian sekitar 40 m')).toBeVisible()
  await page.keyboard.press('Tab')
  await expect(position(page)).toBeHidden()
})

test('tanpa data ketinggian, grafiknya tidak ditampilkan', async ({ page }) => {
  await fakeServers(page, {
    answer: (call) => {
      const body = straightRoute(call)
      return { status: 200, body: { trip: { ...body.trip, legs: body.trip.legs.map(({ shape }) => ({ shape })) } } }
    },
  })
  await openRoute(page)
  await expect(chart(page)).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Elevasi' })).toHaveCount(0)
})

test('tipe dan permukaan jalan baru diminta saat dibuka', async ({ page }) => {
  const { roadCalls, problems } = await fakeServers(page)
  await openRoute(page)
  expect(roadCalls).toEqual([])
  await showRoads(page).click()

  const kinds = page.getByRole('list', { name: 'Tipe jalan' }).getByRole('listitem')
  await expect(kinds).toHaveText([/Jalan utama\s*4,2 km\s*75%/, /Jalur pejalan kaki\s*1,4 km\s*25%/, /Jalur sepeda\s*0,03 km\s*<1%/])
  const surfaces = page.getByRole('list', { name: 'Permukaan' }).getByRole('listitem')
  await expect(surfaces).toHaveText([/Aspal, beton, atau paving\s*4,23 km\s*75%/, /Kerikil padat\s*1,4 km\s*25%/])
  await expect(page.getByRole('heading', { name: 'Jalan yang dilewati' })).toBeFocused()
  expect(roadCalls).toHaveLength(1)
  expect(roadCalls[0]!.costing).toBe('pedestrian')

  // Rute baru, data lama hilang. Kuota server tidak dipakai sebelum user memintanya lagi.
  await page.getByRole('group', { name: 'Mode perjalanan' }).getByRole('button', { name: 'Sepeda' }).click()
  await expect(showRoads(page)).toBeEnabled()
  await expect(kinds).toHaveCount(0)
  expect(roadCalls).toHaveLength(1)
  expect(problems).toEqual([])
})

test('data jalan yang gagal dimuat menyebut sebabnya, dan GPX tetap bisa diunduh', async ({ page }) => {
  let status = 429
  await fakeServers(page, { roads: () => ({ status, body: { edges: [{ length: 5.6, use: 'road', road_class: 'primary', surface: 'paved' }] } }) })
  await openRoute(page)
  await showRoads(page).click()
  await expect(page.getByText('Server rute sedang ramai')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Unduh GPX' })).toBeEnabled()
  status = 200
  await page.getByRole('button', { name: 'Coba lagi' }).click()
  await expect(page.getByRole('list', { name: 'Tipe jalan' })).toBeVisible()
  await expect(page.getByText('Server rute sedang ramai')).toBeHidden()
})
