import type { Page } from '@playwright/test'
import { expect, test } from '@playwright/test'
import { MODE_COLOR, NO_MODE_COLOR } from '../../app/lib/modes'
import { PERTH_NO_COORDS } from '../fixtures/links'
import { browserLink, downloadGpx, fakeServers, KOTA_TUA, MONAS, readLink, straightRoute } from './fakes'

const TOO_FAR = { status: 400, body: { error_code: 154, error: 'Path distance exceeds the max distance limit: 100000 meters' } }

const modeQuestion = (page: Page) => page.getByRole('dialog', { name: 'Rutenya untuk apa?' })
const pageColor = (page: Page) => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--mode').trim())

test('link jalan kaki dihitung, ditampilkan, dan diunduh sebagai jalan kaki', async ({ page }) => {
  const { calls, problems } = await fakeServers(page)
  await page.goto('/')
  await readLink(page, browserLink('jalan'))

  await expect(page.getByRole('heading', { name: 'Jalan kaki', exact: true })).toBeVisible()
  await expect(page.getByText('Sesuai mode di link')).toBeVisible()
  await expect(page.getByText('5,63', { exact: true })).toBeVisible()
  expect(await pageColor(page)).toBe(MODE_COLOR.jalan)

  const file = await downloadGpx(page)
  expect(calls.map(c => c.costing)).toEqual(['pedestrian'])
  expect(file.name).toBe('monumen-nasional-ke-museum-fatahillah-jalan.gpx')
  expect(file.gpx).toContain('<type>walking</type>')
  expect(file.track).toEqual([[MONAS.lat, MONAS.lon], [-6.1553, 106.82025], [KOTA_TUA.lat, KOTA_TUA.lon]])
  expect(problems).toEqual([])
})

test('rute contoh bisa dicoba tanpa punya link', async ({ page }) => {
  const { calls } = await fakeServers(page)
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Baca link' })).toBeEnabled()
  await page.getByRole('button', { name: /Coba rute contoh/ }).click()
  await expect(page.getByRole('heading', { name: 'Jalan kaki', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Unduh GPX' })).toBeEnabled()
  expect(calls).toHaveLength(1)
  expect(calls[0]).toMatchObject({ costing: 'pedestrian', locations: [MONAS, KOTA_TUA] })
})

test('link tanpa mode menunggu pilihan user sebelum menghitung rute', async ({ page }) => {
  const { calls } = await fakeServers(page)
  await page.goto('/')
  await readLink(page, browserLink())
  await expect(modeQuestion(page).getByRole('heading')).toBeFocused()
  await expect(page.getByRole('heading', { name: 'Rute Google Maps jadi GPX' })).toBeVisible()
  expect(calls).toEqual([])

  await modeQuestion(page).getByRole('button', { name: 'Motor' }).click()
  await expect(page.getByRole('heading', { name: 'Motor', exact: true })).toBeFocused()
  await expect(modeQuestion(page)).toBeHidden()
  await expect(page.getByRole('button', { name: 'Unduh GPX' })).toBeEnabled()
  await expect(page.getByText('Mode pilihan Anda')).toBeVisible()
  expect(calls).toHaveLength(1)
  expect(calls[0]).toMatchObject({ costing: 'motorcycle', costing_options: { motorcycle: { use_tolls: 0 } } })
})

test('pertanyaan mode bisa ditutup, dan link-nya tetap terisi', async ({ page }) => {
  const { calls } = await fakeServers(page)
  await page.goto('/')
  const ways = {
    'tombol tutup': () => modeQuestion(page).getByRole('button', { name: 'Tutup' }).click(),
    'tombol Escape': () => page.keyboard.press('Escape'),
    'klik di luar modal': () => page.mouse.click(5, 5),
  }
  for (const [way, close] of Object.entries(ways)) {
    await readLink(page, browserLink())
    await expect(modeQuestion(page), way).toBeVisible()
    await close()
    await expect(modeQuestion(page), way).toBeHidden()
    await expect(page.getByLabel('Link rute Google Maps'), way).toHaveValue(browserLink())
  }
  await expect(page.getByRole('heading', { name: 'Rute Google Maps jadi GPX' })).toBeVisible()
  expect(calls).toEqual([])
})

test('mode link baru ditanyakan di atas rute lama, yang baru berganti setelah dijawab', async ({ page }) => {
  const { calls } = await fakeServers(page)
  await page.goto('/')
  await readLink(page, browserLink('jalan'))
  await expect(page.getByRole('button', { name: 'Unduh GPX' })).toBeEnabled()

  await readLink(page, browserLink())
  await expect(modeQuestion(page)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(modeQuestion(page)).toBeHidden()
  await expect(page.getByRole('heading', { name: 'Jalan kaki', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Unduh GPX' })).toBeEnabled()
  expect(calls).toHaveLength(1)

  // Teksnya masih ada, jadi cukup ditekan lagi.
  await page.getByRole('button', { name: 'Baca link' }).click()
  await modeQuestion(page).getByRole('button', { name: 'Motor' }).click()
  await expect(page.getByRole('heading', { name: 'Motor', exact: true })).toBeFocused()
  await expect(page.getByLabel('Link rute Google Maps')).toHaveValue('')
  await expect(page.getByRole('button', { name: 'Unduh GPX' })).toBeEnabled()
  expect(calls.map(c => c.costing)).toEqual(['pedestrian', 'motorcycle'])
})

test('rute yang gagal menampilkan sebabnya dan tidak dicoba dengan mode lain', async ({ page }) => {
  const { calls } = await fakeServers(page, { answer: () => TOO_FAR })
  await page.goto('/')
  await readLink(page, browserLink('jalan'))
  const message = page.getByRole('alert')
  await expect(message).toContainText('Terlalu jauh untuk jalan kaki')
  await expect(message).toContainText('100 km')
  await page.waitForTimeout(500)
  expect(calls.map(c => c.costing)).toEqual(['pedestrian'])
  await expect(page.getByRole('button', { name: 'Unduh GPX' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Jalan kaki' })).toHaveAttribute('aria-pressed', 'true')
})

test('mode yang diganti user terlihat jelas, dan bisa dikembalikan', async ({ page }) => {
  const { calls } = await fakeServers(page)
  await page.goto('/')
  await readLink(page, browserLink('jalan'))
  await page.getByRole('button', { name: 'Sepeda' }).click()
  await expect(page.getByText('Diganti dari jalan kaki')).toBeVisible()
  expect(await pageColor(page)).toBe(MODE_COLOR.sepeda)
  const file = await downloadGpx(page)
  expect(file.name).toMatch(/-sepeda\.gpx$/)
  expect(file.gpx).toContain('<type>cycling</type>')
  expect(calls.map(c => c.costing)).toEqual(['pedestrian', 'bicycle'])
})

test('rute motor yang masih lewat tol diberi peringatan, tapi tetap bisa diunduh', async ({ page }) => {
  await fakeServers(page, { answer: call => ({ status: 200, body: straightRoute(call, true) }) })
  await page.goto('/')
  await readLink(page, browserLink('mobil'))
  await expect(page.getByRole('button', { name: 'Unduh GPX' })).toBeEnabled()
  await expect(page.getByText(/jalan tol/)).toHaveCount(0)
  await page.getByRole('button', { name: 'Motor' }).click()
  await expect(page.getByText(/masih melewati jalan tol/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Unduh GPX' })).toBeEnabled()
})

test('teks yang ditempel dari aplikasi langsung dibaca, short link dibuka lewat server', async ({ page }) => {
  const opened: string[] = []
  const { calls } = await fakeServers(page, {
    resolve: (shortLink) => {
      opened.push(shortLink)
      return { status: 200, body: { ok: true, url: browserLink('sepeda') } }
    },
  })
  await page.goto('/')
  await page.getByLabel('Link rute Google Maps').evaluate((input) => {
    const clipboardData = new DataTransfer()
    clipboardData.setData('text/plain', 'Dari Monas\nke Kota Tua\n\nBuka di Google Maps\nhttps://maps.app.goo.gl/AbC123?g_st=ac')
    input.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }))
  })
  await expect(page.getByRole('heading', { name: 'Sepeda', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Unduh GPX' })).toBeEnabled()
  expect(opened).toEqual(['https://maps.app.goo.gl/AbC123?g_st=ac'])
  expect(calls.map(c => c.costing)).toEqual(['bicycle'])
})

test('link yang ditempel sebelum halaman siap tidak hilang', async ({ page }) => {
  const { calls } = await fakeServers(page)
  let isReleased = false
  await page.route('**/*', async (route) => {
    while (route.request().resourceType() === 'script' && !isReleased) await new Promise(resolve => setTimeout(resolve, 50))
    await route.fallback()
  })
  await page.goto('/', { waitUntil: 'commit' })
  await page.getByLabel('Link rute Google Maps').fill(browserLink('jalan'))
  await page.getByLabel('Link rute Google Maps').press('Enter')
  await page.getByRole('button', { name: 'Baca link' }).click({ force: true })
  isReleased = true
  await expect(page.getByRole('heading', { name: 'Jalan kaki', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Unduh GPX' })).toBeEnabled()
  expect(calls).toHaveLength(1)
  expect(page.url()).not.toContain('?')
})

test('link yang tidak bisa dibaca dijelaskan di tempat, dan rute yang sudah ada tetap tampil', async ({ page }) => {
  await fakeServers(page, { resolve: () => ({ status: 404, body: { ok: false, reason: 'not-found' } }) })
  await page.goto('/')
  await readLink(page, 'https://www.google.com/maps/place/Monas/')
  await expect(page.getByRole('alert')).toContainText('bukan link rute')

  await readLink(page, browserLink('jalan'))
  await expect(page.getByRole('button', { name: 'Unduh GPX' })).toBeEnabled()
  await readLink(page, 'https://maps.app.goo.gl/hilang')
  await expect(page.getByRole('alert')).toContainText('Google tidak mengenali link pendek ini')
  await expect(page.getByRole('button', { name: 'Unduh GPX' })).toBeEnabled()
})

test('titik tanpa koordinat ditandai user dulu, satu per satu', async ({ page }) => {
  const { calls } = await fakeServers(page)
  await page.goto('/')
  await readLink(page, PERTH_NO_COORDS)

  await expect(page.getByRole('heading', { name: 'Tandai titik awal' })).toBeVisible()
  await page.getByRole('button', { name: 'Sudah pas' }).click()
  await expect(page.getByRole('heading', { name: 'Tandai tujuan' })).toBeVisible()
  await expect(page.getByText('The Station, 1 Mends St, South Perth WA 6151')).toBeVisible()
  await expect(page.getByText(/bisa meleset ratusan meter/)).toBeVisible()
  expect(calls).toEqual([])

  await page.waitForTimeout(1500)
  await page.getByRole('button', { name: 'Sudah pas' }).click()
  await expect(page.getByRole('button', { name: 'Unduh GPX' })).toBeEnabled()
  expect(calls).toHaveLength(1)
  expect(calls[0]!.costing).toBe('auto')
  // Titik awal: bagian peta yang tertulis di link. Tujuan: perkiraan dari ID fitur, South Perth.
  expect(calls[0]!.locations[0]!.lat).toBeCloseTo(-31.9614, 3)
  expect(calls[0]!.locations[0]!.lon).toBeCloseTo(115.8523, 3)
  expect(calls[0]!.locations[1]!.lat).toBeCloseTo(-31.97, 1)
  expect(calls[0]!.locations[1]!.lon).toBeCloseTo(115.85, 1)
})

test('tombol kembali di browser pulang ke halaman awal', async ({ page }) => {
  await fakeServers(page)
  await page.goto('/')
  await readLink(page, browserLink('jalan'))
  await expect(page.getByRole('heading', { name: 'Jalan kaki', exact: true })).toBeVisible()
  await page.goBack()
  await expect(page.getByRole('heading', { name: 'Rute Google Maps jadi GPX' })).toBeVisible()
  expect(await pageColor(page)).toBe(NO_MODE_COLOR)

  await readLink(page, browserLink('jalan'))
  await expect(page.getByRole('heading', { name: 'Jalan kaki', exact: true })).toBeVisible()
  await readLink(page, browserLink())
  await expect(modeQuestion(page)).toBeVisible()
  await page.goBack()
  await expect(modeQuestion(page)).toBeHidden()
  await expect(page.getByRole('heading', { name: 'Rute Google Maps jadi GPX' })).toBeVisible()
})

test('tidak ada halaman yang melebar ke samping, sampai layar 320 px', async ({ page }) => {
  await fakeServers(page)
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  for (const width of [320, 768]) {
    await page.setViewportSize({ width, height: 700 })
    await page.goto('/')
    expect(await overflow(), `halaman awal, ${width}px`).toBe(0)
    await readLink(page, browserLink())
    await expect(modeQuestion(page)).toBeVisible()
    expect(await overflow(), `pilih mode, ${width}px`).toBe(0)
    await modeQuestion(page).getByRole('button', { name: 'Jalan kaki' }).click()
    await expect(page.getByRole('button', { name: 'Unduh GPX' })).toBeEnabled()
    expect(await overflow(), `rute, ${width}px`).toBe(0)
  }
})
