import type { Page } from '@playwright/test'
import { expect, test } from '@playwright/test'

// Mesin pencari dan aplikasi chat hanya membaca HTML dari server.
test.use({ javaScriptEnabled: false })

const meta = (page: Page, name: string) =>
  page.locator(`head meta[property="${name}"], head meta[name="${name}"]`).getAttribute('content', { timeout: 1000 })

test('judul, deskripsi, dan alamat resminya siap untuk hasil pencarian', async ({ page, baseURL }) => {
  await page.goto('/?utm_source=chat')
  const title = await page.title()
  expect(title).toContain('Google Maps ke GPX')
  // Yang lebih panjang dari ini terpotong di hasil pencarian.
  expect(title.length).toBeLessThanOrEqual(60)
  const description = (await meta(page, 'description'))!
  expect(description.length).toBeGreaterThan(100)
  expect(description.length).toBeLessThanOrEqual(160)
  await expect(page.locator('html')).toHaveAttribute('lang', 'id')
  await expect(page.locator('link[rel=canonical]')).toHaveAttribute('href', `${baseURL}/`)
  await expect(page.locator('h1')).toHaveCount(1)
  // Tanpa izin ini Google boleh hanya menampilkan gambar kecil.
  expect(await meta(page, 'robots')).toBe('max-image-preview:large')
})

test('link yang dibagikan punya judul, deskripsi, dan gambar', async ({ page, request, baseURL }) => {
  await page.goto('/')
  expect(await meta(page, 'og:title')).toContain('Google Maps ke GPX')
  expect(await meta(page, 'og:description')).toBe(await meta(page, 'description'))
  expect(await meta(page, 'og:url')).toBe(`${baseURL}/`)
  expect(await meta(page, 'og:site_name')).toBe('Patok')
  expect(await meta(page, 'og:type')).toBe('website')
  expect(await meta(page, 'twitter:card')).toBe('summary_large_image')
  expect(await meta(page, 'og:image:alt')).toBeTruthy()

  const address = (await meta(page, 'og:image'))!
  expect(address).toMatch(new RegExp(`^${baseURL}/`))
  const image = await request.get(address)
  expect(image.headers()['content-type']).toBe('image/png')
  const png = await image.body()
  const size = { width: png.readUInt32BE(16), height: png.readUInt32BE(20) }
  expect(size).toEqual({ width: 1200, height: 630 })
  expect({ width: Number(await meta(page, 'og:image:width')), height: Number(await meta(page, 'og:image:height')) }).toEqual(size)
  // WhatsApp tidak menampilkan gambar yang terlalu berat.
  expect(png.length).toBeLessThan(300_000)
})

test('data terstruktur menyebut nama situs dan harganya', async ({ page, baseURL }) => {
  await page.goto('/')
  const data = JSON.parse((await page.locator('script[type="application/ld+json"]').textContent({ timeout: 1000 }))!)
  expect(data['@context']).toBe('https://schema.org')
  const [site, app] = data['@graph']
  expect(site).toMatchObject({ '@type': 'WebSite', 'name': 'Patok', 'url': `${baseURL}/` })
  expect(app).toMatchObject({ '@type': 'WebApplication', 'url': `${baseURL}/`, 'inLanguage': 'id', 'offers': { price: 0 } })
})

test('bukti kepemilikan untuk Google Search Console terpasang', async ({ page }) => {
  await page.goto('/')
  // Isinya kodenya saja. Awalan "google-site-verification=" hanya untuk catatan DNS.
  expect(await meta(page, 'google-site-verification')).toMatch(/^[\w-]{43}$/)
})

test('robots.txt mengizinkan semua mesin pencari dan menunjuk ke sitemap', async ({ request, baseURL }) => {
  const robots = await request.get('/robots.txt')
  expect(robots.headers()['content-type']).toContain('text/plain')
  const text = await robots.text()
  expect(text).toContain('User-agent: *')
  expect(text).not.toContain('Disallow: /\n')
  expect(text).toContain(`Sitemap: ${baseURL}/sitemap.xml`)

  const sitemap = await request.get('/sitemap.xml')
  expect(sitemap.headers()['content-type']).toContain('xml')
  expect(await sitemap.text()).toContain(`<loc>${baseURL}/</loc>`)
})

test('alamat yang tidak ada dibalas 404, bukan halaman awal', async ({ page }) => {
  const response = await page.goto('/apa-saja')
  expect(response!.status()).toBe(404)
  await expect(page.getByRole('heading', { name: 'Halaman ini tidak ada' })).toBeVisible()
  await page.getByRole('link', { name: 'Ke halaman awal' }).click()
  await expect(page.getByRole('heading', { name: 'Rute Google Maps jadi GPX' })).toBeVisible()
})

test('semua ikon bisa dibuka', async ({ page, request }) => {
  await page.goto('/')
  const icons = await page.locator('link[rel=icon], link[rel=apple-touch-icon]').evaluateAll(links => links.map(link => link.getAttribute('href')!))
  expect(icons.sort()).toEqual(['/apple-touch-icon.png', '/favicon.ico', '/favicon.svg'])
  for (const icon of icons) {
    const file = await request.get(icon)
    expect(file.headers()['content-type'], icon).toMatch(/^image\//)
  }
})
