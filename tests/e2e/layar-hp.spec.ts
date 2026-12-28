import type { Locator, Page } from '@playwright/test'
import { expect, test } from '@playwright/test'
import { PERTH_NO_COORDS } from '../fixtures/links'
import { browserLink, fakeServers, readLink } from './fakes'

// iPhone 15 di Safari, selama bilah alamatnya masih terlihat.
test.use({ viewport: { width: 393, height: 659 } })

/** Tombol utamanya menempel di bawah layar, jadi isi yang lebih rendah dari bilahnya tertutup. */
async function expectAboveBar(content: Locator, button: Locator) {
  await expect(button).toBeEnabled()
  await expect(button).toBeInViewport({ ratio: 1 })
  const box = (await content.boundingBox())!
  const bar = (await button.locator('..').boundingBox())!
  expect(box.y + box.height).toBeLessThanOrEqual(bar.y)
}

test('jarak, pilihan mode, dan tombol unduh terlihat tanpa menggulir', async ({ page }) => {
  await fakeServers(page)
  await page.goto('/')
  await readLink(page, browserLink('jalan'))
  await expectAboveBar(page.getByRole('group', { name: 'Mode perjalanan' }), page.getByRole('button', { name: 'Unduh GPX' }))
})

for (const width of [360, 375, 393, 412, 430]) {
  test(`isi halaman awal tidak melompat saat huruf dan gambarnya selesai dimuat, di layar selebar ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 700 })
    await fakeServers(page)
    let release = () => {}
    const released = new Promise<void>(resolve => (release = resolve))
    await page.route(/\.(woff2|svg)$/, async (route) => {
      await released
      await route.fallback()
    })
    await page.goto('/', { waitUntil: 'commit' })
    await expect(page.getByRole('button', { name: 'Baca link' })).toBeEnabled()
    const loadedFonts = () => page.evaluate(() => [...document.fonts].filter(font => font.status === 'loaded' && !font.family.includes('Fallback')).length)
    expect(await loadedFonts()).toBe(0)
    const example = page.getByRole('button', { name: /Coba rute contoh/ })
    const before = await example.boundingBox()
    release()
    await expect.poll(loadedFonts).toBe(2)
    await page.waitForFunction(() => document.fonts.status === 'loaded' && [...document.images].every(image => image.complete))
    expect(await example.boundingBox()).toEqual(before)
  })
}

test('kedua hurufnya diminta sejak awal, masing-masing sekali', async ({ page }) => {
  await fakeServers(page)
  const requested: string[] = []
  page.on('request', request => request.resourceType() === 'font' && requested.push(request.url()))
  await page.goto('/')
  await page.evaluate(() => document.fonts.ready)
  const preloaded = await page.locator('link[rel=preload][as=font]').evaluateAll(links => links.map(link => (link as HTMLLinkElement).href))
  expect(preloaded).toHaveLength(2)
  expect(requested.sort()).toEqual(preloaded.sort())
})

test('isi halaman rute tidak melompat saat petanya selesai dimuat', async ({ page }) => {
  await fakeServers(page)
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Baca link' })).toBeEnabled()
  let release = () => {}
  const released = new Promise<void>(resolve => (release = resolve))
  await page.route('**/*', async (route) => {
    if (route.request().resourceType() === 'script') await released
    await route.fallback()
  })
  await readLink(page, browserLink('jalan'))
  const modes = page.getByRole('group', { name: 'Mode perjalanan' })
  const before = await modes.boundingBox()
  await expect(page.getByLabel('Peta rute')).toHaveCount(0)
  release()
  await expect(page.getByLabel('Peta rute')).toBeVisible()
  expect(await modes.boundingBox()).toEqual(before)
})

test('keempat pilihan mode terlihat sekaligus, juga di iPhone SE', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 553 })
  await fakeServers(page)
  await page.goto('/')
  await readLink(page, browserLink())
  const question = page.getByRole('dialog', { name: 'Rutenya untuk apa?' })
  await expect(question).toBeInViewport({ ratio: 1 })
  for (const mode of ['Jalan kaki', 'Sepeda', 'Motor', 'Mobil']) {
    await expect(question.getByRole('button', { name: mode })).toBeInViewport({ ratio: 1 })
  }
})

test('petunjuk menandai titik terbaca tanpa menggulir', async ({ page }) => {
  await fakeServers(page)
  await page.goto('/')
  await readLink(page, PERTH_NO_COORDS)
  const done = page.getByRole('button', { name: 'Sudah pas' })
  await expect(page.getByRole('heading', { name: 'Tandai titik awal' })).toBeVisible()
  await expectAboveBar(page.getByText('Geser peta sampai'), done)

  await done.click()
  await expect(page.getByRole('heading', { name: 'Tandai tujuan' })).toBeVisible()
  await expectAboveBar(page.getByText('Geser peta sampai'), done)
})

test('peringatan bahwa posisi patoknya hanya perkiraan terbaca tanpa menggulir', async ({ page }) => {
  await fakeServers(page)
  await page.goto('/')
  await readLink(page, 'https://www.google.com/maps/dir/-6.1754,106.8272/Museum+Fatahillah,+Jl.+Taman+Fatahillah+No.1/data=!4m6!4m5!1m0!1m2!1m1!1s0x2e6a1dfb1f3b0a5b:0x7c5b0d1f1b1c1d1e!3e1')
  await expect(page.getByRole('heading', { name: 'Tandai tujuan' })).toBeVisible()
  await expectAboveBar(page.getByText('meleset ratusan meter'), page.getByRole('button', { name: 'Sudah pas' }))
})

/** Netlify paket gratis menempelkan label ini di pojok kanan bawah, di atas semua isi halaman. */
async function addNetlifyBadge(page: Page) {
  await page.evaluate(() => {
    const badge = document.createElement('iframe')
    badge.id = 'nl-badge-frame'
    badge.style.cssText = 'position:fixed;right:18px;bottom:18px;width:176px;height:38px;border:0;background:#14272d;z-index:2147483645'
    document.body.append(badge)
  })
  return page.locator('#nl-badge-frame')
}

async function expectAboveBadge(content: Locator, badge: Locator) {
  await expect(content).toBeInViewport({ ratio: 1 })
  const box = (await content.boundingBox())!
  expect(box.y + box.height).toBeLessThanOrEqual((await badge.boundingBox())!.y)
}

test('label Netlify tidak menutupi tombol unduh dan catatan di kaki halaman', async ({ page }) => {
  await fakeServers(page)
  await page.goto('/')
  await readLink(page, browserLink('jalan'))
  const download = page.getByRole('button', { name: 'Unduh GPX' })
  await expect(download).toBeEnabled()
  const badge = await addNetlifyBadge(page)
  await expectAboveBadge(download, badge)
  await expectAboveBar(page.getByRole('group', { name: 'Mode perjalanan' }), download)

  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight))
  await expectAboveBadge(page.getByRole('link', { name: 'Laporkan kesalahan peta' }), badge)
})

test('label Netlify tidak menutupi tombol saat menaruh titik', async ({ page }) => {
  await fakeServers(page)
  await page.goto('/')
  await readLink(page, PERTH_NO_COORDS)
  const done = page.getByRole('button', { name: 'Sudah pas' })
  await expect(done).toBeEnabled()
  await expectAboveBadge(done, await addNetlifyBadge(page))
  await expectAboveBar(page.getByText('Geser peta sampai'), done)
})
