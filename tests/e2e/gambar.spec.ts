import type { Page } from '@playwright/test'
import type { LatLon } from '../../app/lib/types'
import type { TraceCall } from './fakes'
import { expect, test } from '@playwright/test'
import { toPlane } from '../../app/lib/sketch/plane'
import { BLOCK } from '../city'
import { ALUN_ALUN, browserLink, downloadGpx, drag, fakeServers, readLink, tipOf } from './fakes'

test.use({
  // Lokasi yang meleset sejauh ini hanya menggeser petanya, tanpa jadi tempat mulai.
  geolocation: { latitude: -6.2, longitude: 106.83, accuracy: 1000 },
  permissions: ['geolocation'],
  // Kameranya langsung sampai, jadi tesnya tidak menunggu peta terbang.
  contextOptions: { reducedMotion: 'reduce' },
})

const likeness = (page: Page) => page.getByText(/^Mirip \d+%$/)
const post = (page: Page) => page.locator('.patok-body:visible').last()
/** Jarak di patoknya sesuai dengan yang diminta, selisihnya di bawah 5 persen. */
const expectKm = (page: Page, km: number) =>
  expect.poll(async () => Math.abs(Number((await post(page).innerText()).replace(',', '.')) / km - 1)).toBeLessThan(0.05)

async function startDrawing(page: Page, mode = 'Jalan kaki') {
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Baca link' })).toBeEnabled()
  await page.getByRole('button', { name: /Gambar rute sendiri/ }).click()
  await page.getByRole('dialog', { name: 'Rutenya untuk apa?' }).getByRole('button', { name: mode }).click()
  await expect(page.getByRole('heading', { name: 'Mau gambar di mana?' })).toBeVisible()
}

async function openBoard(page: Page, mode?: string) {
  await startDrawing(page, mode)
  await page.getByRole('button', { name: 'Ke lokasi saya' }).click()
  await expect(page.getByRole('button', { name: 'Bentuk' })).toBeEnabled()
}

/** Menggambar kotak di tengah peta. */
async function drawSquare(page: Page, isTouch: boolean, size = 150) {
  const box = (await page.locator('[data-sketch]').boundingBox())!
  const [left, top] = [box.x + (box.width - size) / 2, box.y + (box.height - size) / 2 - 15]
  const corners: [number, number][] = [[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]
  const points = corners.slice(1).flatMap(([x, y], i) => Array.from({ length: 10 }, (_, step): [number, number] => {
    const [fromX, fromY] = corners[i]!
    return [left + size * (fromX + (x - fromX) * step / 10), top + size * (fromY + (y - fromY) * step / 10)]
  }))
  await drag(page, [...points, [left, top]], isTouch)
  await expect(likeness(page)).toBeVisible()
  return { x: left, y: top }
}

/** Memilih bentuk siap pakai. Kalau `km` tidak diisi, gambarnya sebesar layar. */
async function pickShape(page: Page, name: string, km = '') {
  await page.getByRole('button', { name: 'Bentuk' }).click()
  const dialog = page.getByRole('dialog', { name: 'Pilih bentuk' })
  await dialog.getByLabel('Jarak rute').fill(km)
  await dialog.getByRole('button', { name }).click()
}

const finish = async (page: Page) => {
  await page.getByRole('button', { name: 'Jadikan rute' }).click()
  await expect(page.getByRole('button', { name: 'Ubah gambar' })).toBeVisible()
}

/** Titik kuning di awal gambarnya. */
async function dotAt(page: Page) {
  const box = (await page.locator('[data-sketch] circle').first().boundingBox())!
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

test('gambar tangan jadi rute yang mengikuti jalan, dengan mode yang dipilih', async ({ page, isMobile }) => {
  const { traceCalls, calls, problems } = await fakeServers(page, { streets: () => true })
  await openBoard(page, 'Sepeda')
  await drawSquare(page, isMobile)
  await expect(post(page)).toHaveText(/^\d+,\d+$/)
  await finish(page)

  await expect(page.getByRole('heading', { name: 'Sepeda', exact: true })).toBeVisible()
  await expect(page.getByText(/^Mirip \d+% dengan gambarnya$/)).toBeVisible()
  expect(traceCalls.map(call => call.costing)).toEqual(['bicycle'])
  expect(calls).toEqual([])

  // Tiap titik yang dikirim ada di salah satu jalan kota buatan.
  const offStreet = (value: number) => Math.abs((value - BLOCK / 2) % BLOCK)
  for (const point of traceCalls[0]!.shape) {
    const { x, y } = toPlane(point)
    const gap = Math.min(...[offStreet(x), offStreet(y)].map(away => Math.min(away, BLOCK - away)))
    expect(gap).toBeLessThan(1)
  }

  const file = await downloadGpx(page)
  expect(file.name).toBe('gambar-rute-sepeda.gpx')
  expect(file.gpx).toContain('<type>cycling</type>')
  expect(file.track).toEqual(traceCalls[0]!.shape.map(({ lat, lon }) => [lat, lon]))
  expect(problems).toEqual([])
})

test('mode bisa diganti di papan gambar dan di rute yang sudah jadi', async ({ page, isMobile }) => {
  const { traceCalls } = await fakeServers(page, { streets: () => true })
  await openBoard(page, 'Jalan kaki')
  await drawSquare(page, isMobile)
  await page.getByRole('button', { name: 'Ganti mode' }).click()
  await page.getByRole('dialog', { name: 'Rutenya untuk apa?' }).getByRole('button', { name: 'Motor' }).click()
  await expect(likeness(page)).toBeVisible()
  await finish(page)
  await expect(page.getByRole('heading', { name: 'Motor', exact: true })).toBeVisible()

  await page.getByRole('group', { name: 'Mode perjalanan' }).getByRole('button', { name: 'Mobil' }).click()
  await expect(page.getByRole('heading', { name: 'Mobil', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Unduh GPX' })).toBeEnabled()
  expect(traceCalls.map(call => call.costing)).toEqual(['motorcycle', 'auto'])
  expect((await downloadGpx(page)).name).toBe('gambar-rute-mobil.gpx')
})

test('kalau server menolak, sebabnya ditampilkan tanpa mencoba mode lain, dan gambarnya masih ada', async ({ page, isMobile }) => {
  const { traceCalls } = await fakeServers(page, {
    streets: () => true,
    trace: () => ({ status: 400, body: { error_code: 444, error: 'Map Match algorithm failed to find path' } }),
  })
  await openBoard(page, 'Motor')
  await drawSquare(page, isMobile)
  const line = page.locator('.sketch-line')
  const drawn = await line.getAttribute('d')
  await finish(page)
  await expect(page.getByRole('alert')).toContainText('Gambar ini terputus untuk motor')
  await expect(page.getByRole('button', { name: 'Unduh GPX' })).toHaveCount(0)
  expect(traceCalls.map(call => call.costing)).toEqual(['motorcycle'])

  await page.getByRole('button', { name: 'Ubah gambar' }).click()
  await expect(likeness(page)).toBeVisible()
  await expect(line).toHaveAttribute('d', drawn!)
})

test('bentuk siap pakai langsung ditaruh di posisi yang pas, dan posisinya bisa dipilih', async ({ page }) => {
  const { traceCalls, problems } = await fakeServers(page, { streets: () => true })
  await openBoard(page)
  await pickShape(page, 'Kucing')
  await expect(page.getByText(/^Posisi 1\/\d$/)).toBeVisible()
  await finish(page)
  expect((await downloadGpx(page)).name).toBe('kucing-jalan.gpx')

  await page.getByRole('button', { name: 'Ubah gambar' }).click()
  await page.getByRole('button', { name: 'Posisi berikutnya' }).click()
  await expect(page.getByText(/^Posisi 2\/\d$/)).toBeVisible()
  await finish(page)
  await expect.poll(() => traceCalls.length).toBe(2)
  expect(traceCalls[1]!.shape[0]).not.toEqual(traceCalls[0]!.shape[0])
  expect(problems).toEqual([])
})

test('tulisan jadi rute', async ({ page }) => {
  await fakeServers(page, { streets: () => true })
  await openBoard(page)
  await page.getByRole('button', { name: 'Tulisan' }).click()
  const dialog = page.getByRole('dialog', { name: 'Tulis nama atau kata' })
  await expect(dialog.getByRole('button', { name: 'Taruh di peta' })).toBeDisabled()
  await dialog.getByLabel('Tulisannya').fill('ibu!')
  await expect(dialog.getByRole('status')).toContainText('yang bisa digambar')
  await dialog.getByRole('button', { name: 'Taruh di peta' }).click()
  await expect(likeness(page)).toBeVisible()
  await finish(page)
  const file = await downloadGpx(page)
  expect(file.name).toBe('ibu-jalan.gpx')
  expect(file.gpx).toContain('<name>IBU (jalan kaki)</name>')
})

test('gambar bisa diurungkan, diulangi, dan dihapus', async ({ page, isMobile }) => {
  await fakeServers(page, { streets: () => true })
  await openBoard(page)
  await expect(page.getByRole('button', { name: 'Urungkan' })).toHaveCount(0)
  await drawSquare(page, isMobile)
  await page.getByRole('button', { name: 'Hapus gambar' }).click()
  await expect(page.getByRole('button', { name: 'Jadikan rute' })).toBeDisabled()
  await expect(likeness(page)).toHaveCount(0)
  await page.getByRole('button', { name: 'Urungkan' }).click()
  await expect(likeness(page)).toBeVisible()
  await page.getByRole('button', { name: 'Urungkan' }).click()
  await expect(page.getByRole('button', { name: 'Urungkan' })).toBeDisabled()
  await page.getByRole('button', { name: 'Ulangi' }).click()
  await expect(likeness(page)).toBeVisible()
})

test('gambarnya bisa digeser dan diputar', async ({ page, isMobile }) => {
  await fakeServers(page, { streets: () => true })
  await openBoard(page)
  const start = await drawSquare(page, isMobile)
  await page.getByRole('button', { name: 'Geser' }).click()
  const before = await dotAt(page)
  expect(Math.hypot(before.x - start.x, before.y - start.y)).toBeLessThan(3)

  const [x, y] = [start.x + 75, start.y + 75]
  await drag(page, Array.from({ length: 9 }, (_, i): [number, number] => [x + i * 5, y + i * 2]), isMobile)
  const moved = await dotAt(page)
  expect(moved.x - before.x).toBeCloseTo(40, 0)
  expect(moved.y - before.y).toBeCloseTo(16, 0)

  // Pegangannya ditarik seperempat putaran, jadi sudut kiri atas pindah ke kanan atas.
  const handle = (await page.locator('[data-sketch-handle]').boundingBox())!
  const middle = { x: x + 40, y: y + 16 }
  const from = { x: handle.x + handle.width / 2 - middle.x, y: handle.y + handle.height / 2 - middle.y }
  await drag(page, Array.from({ length: 10 }, (_, i): [number, number] => {
    const angle = i / 9 * Math.PI / 2
    return [middle.x + from.x * Math.cos(angle) - from.y * Math.sin(angle), middle.y + from.x * Math.sin(angle) + from.y * Math.cos(angle)]
  }), isMobile)
  const turned = await dotAt(page)
  expect(Math.hypot(turned.x - (moved.x + 150), turned.y - moved.y)).toBeLessThan(4)
  await expect(likeness(page)).toBeVisible()

  await page.getByRole('button', { name: 'Urungkan' }).click()
  await page.getByRole('button', { name: 'Urungkan' }).click()
  await expect.poll(async () => Math.round((await dotAt(page)).x - before.x)).toBe(0)
})

test('tombol kembali membuka gambarnya lagi, lalu halaman awal', async ({ page, isMobile }) => {
  await fakeServers(page, { streets: () => true })
  await openBoard(page)
  await drawSquare(page, isMobile)
  await finish(page)
  await page.goBack()
  await expect(likeness(page)).toBeVisible()
  // Rutenya sudah tidak disimpan, jadi tombol maju tidak boleh membuang papan gambarnya.
  await page.goForward()
  await expect(likeness(page)).toBeVisible()
  await page.goBack()
  await expect(page.getByRole('button', { name: /Gambar rute sendiri/ })).toBeVisible()
})

test('link langsung ke papan gambar menanyakan modenya dulu', async ({ page }) => {
  await fakeServers(page, { streets: () => true })
  await page.goto('/#gambar')
  await page.getByRole('dialog', { name: 'Rutenya untuk apa?' }).getByRole('button', { name: 'Sepeda' }).click()
  await expect(page.getByRole('heading', { name: 'Mau gambar di mana?' })).toBeVisible()
  await expect(page).toHaveURL('/#gambar')
  await page.goBack()
  await expect(page.getByRole('button', { name: /Gambar rute sendiri/ })).toBeVisible()
  await expect(page).toHaveURL('/')
})

test('tempat dicari hanya saat diminta, lalu petanya pindah ke sana', async ({ page }) => {
  const { placeCalls } = await fakeServers(page, { streets: () => true })
  await startDrawing(page)
  await expect(page.getByRole('button', { name: 'Ke lokasi saya' })).toBeVisible()
  const search = page.getByLabel('Cari tempat')
  await search.pressSequentially('bandung')
  expect(placeCalls).toEqual([])
  await search.press('Enter')
  await page.getByRole('button', { name: /^Bandung Jawa Barat/ }).click()
  await expect(page.getByRole('button', { name: 'Bentuk' })).toBeEnabled()
  await expect(search).toHaveValue('Bandung')
  expect(placeCalls).toEqual(['bandung'])

  // Provinsi terlalu luas untuk digambari, jadi user masih memilih tempatnya di peta.
  await search.press('Enter')
  await page.getByRole('button', { name: /^Jawa Barat Indonesia/ }).click()
  await expect(page.getByRole('heading', { name: 'Mau gambar di mana?' })).toBeVisible()
})

test('kalau data jalannya gagal diunduh, sebabnya disebutkan dan bisa dicoba lagi', async ({ page, isMobile }) => {
  let isUp = true
  await fakeServers(page, { streets: () => isUp })
  await openBoard(page)
  isUp = false
  const box = (await page.locator('[data-sketch]').boundingBox())!
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
  await drag(page, Array.from({ length: 12 }, (_, i): [number, number] => [x - 60 + i * 10, y]), isMobile)
  await expect(page.getByText('Data jalannya gagal diunduh')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Jadikan rute' })).toBeDisabled()
  isUp = true
  await page.getByRole('button', { name: 'Coba lagi' }).click()
  await expect(likeness(page)).toBeVisible()
  await expect(page.getByRole('button', { name: /^(Cari posisi pas|Posisi berikutnya)$/ })).toBeEnabled()
})

test('rute berjarak dimulai dari tengah layar, dan jaraknya tetap dicari setelah koneksinya kembali', async ({ page }) => {
  let isUp = true
  const { traceCalls } = await fakeServers(page, { streets: () => isUp })
  await openBoard(page)
  isUp = false
  await pickShape(page, 'Bintang', '42,195 km')
  await expect(page.getByText('Data jalannya gagal diunduh')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Jadikan rute' })).toBeDisabled()
  isUp = true
  await page.getByRole('button', { name: 'Coba lagi' }).click()
  await expect(likeness(page)).toBeVisible()
  await expectKm(page, 42.195)
  await finish(page)
  await expect.poll(() => traceCalls.length).toBe(1)
  expect(Math.abs((traceCalls[0]!.shape.length - 1) * 0.2 / 42.195 - 1)).toBeLessThan(0.05)
})

test('rute dari link menggantikan rute dari gambar sepenuhnya', async ({ page, isMobile }) => {
  await fakeServers(page, { streets: () => true })
  await openBoard(page)
  await drawSquare(page, isMobile)
  await finish(page)
  await readLink(page, browserLink('sepeda'))
  await expect(page.getByText('Sesuai mode di link')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Ubah gambar' })).toHaveCount(0)
  expect((await downloadGpx(page)).name).toBe('monumen-nasional-ke-museum-fatahillah-sepeda.gpx')
})

test('lokasi yang diminta sebelum petanya selesai dimuat tetap dituju', async ({ page }) => {
  await fakeServers(page, { streets: () => true })
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Baca link' })).toBeEnabled()
  let release = () => {}
  const released = new Promise<void>(resolve => (release = resolve))
  await page.route('**/*', async (route) => {
    if (route.request().resourceType() === 'script') await released
    await route.fallback()
  })
  await page.getByRole('button', { name: /Gambar rute sendiri/ }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Jalan kaki' }).click()
  await page.getByRole('button', { name: 'Ke lokasi saya' }).click()
  await expect(page.getByRole('button', { name: 'Ke lokasi saya' })).toBeEnabled()
  await expect(page.getByLabel('Peta rute')).toHaveCount(0)
  release()
  await expect(page.getByRole('button', { name: 'Bentuk' })).toBeEnabled()
})

test.describe('tanpa izin lokasi', () => {
  test.use({ permissions: [] })

  test('user diberi tahu cara lainnya', async ({ page }) => {
    await fakeServers(page, { streets: () => true })
    await startDrawing(page)
    await page.getByRole('button', { name: 'Ke lokasi saya' }).click()
    await expect(page.getByRole('alert')).toContainText('cari nama tempatnya di atas')
  })
})

test.describe('tempat mulai', () => {
  const marker = (page: Page) => page.locator('[data-stop="A"]')
  const moveToA = (page: Page) => page.getByRole('button', { name: 'Pindah ke patok A' })

  async function startFrom(page: Page, place: RegExp, mode?: string) {
    await startDrawing(page, mode)
    await page.getByLabel('Cari tempat').fill('bandung')
    await page.getByLabel('Cari tempat').press('Enter')
    await page.getByRole('button', { name: place }).click()
    await expect(page.getByRole('button', { name: 'Bentuk' })).toBeEnabled()
  }

  /** Garis ke-`count` yang dikirim ke server berangkat dari jalan di dekat sini, kurang dari satu blok. */
  async function expectStartAt(place: LatLon, traceCalls: TraceCall[], count: number) {
    await expect.poll(() => traceCalls.length).toBe(count)
    const [a, b] = [toPlane(traceCalls[count - 1]!.shape[0]!), toPlane(place)]
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(BLOCK)
  }

  test('bentuk siap pakai berangkat dari tempat yang dicari, sampai ke GPX-nya', async ({ page }) => {
    const { traceCalls, problems } = await fakeServers(page, { streets: () => true })
    await startFrom(page, /^Alun-Alun Bandung/, 'Sepeda')
    await expect(page.getByRole('heading', { name: 'Mulai dari Alun-Alun Bandung' })).toBeVisible()
    await expect(marker(page)).toHaveAccessibleName('A: Alun-Alun Bandung')
    await pickShape(page, 'Kucing')
    await expect(page.getByText(/^Posisi 1\/\d$/)).toBeVisible()
    await finish(page)
    await expectStartAt(ALUN_ALUN, traceCalls, 1)
    await expect(marker(page)).toHaveAccessibleName('A: Alun-Alun Bandung')
    await expect(page.getByText('Mulai dari Alun-Alun Bandung')).toBeVisible()

    const file = await downloadGpx(page)
    expect(file.name).toBe('kucing-dari-alun-alun-bandung-sepeda.gpx')
    expect(file.gpx).toContain('<name>Kucing dari Alun-Alun Bandung (sepeda)</name>')
    expect(file.gpx).toContain(`<wpt lat="${ALUN_ALUN.lat.toFixed(6)}" lon="${ALUN_ALUN.lon.toFixed(6)}"><name>Alun-Alun Bandung</name></wpt>`)

    // Posisi lain dari pencarian yang sama juga berangkat dari sana.
    await page.getByRole('button', { name: 'Ubah gambar' }).click()
    await expect(page.getByLabel('Cari tempat')).toHaveValue('Alun-Alun Bandung')
    await page.getByRole('button', { name: 'Posisi berikutnya' }).click()
    await expect(page.getByText(/^Posisi 2\/\d$/)).toBeVisible()
    await finish(page)
    await expectStartAt(ALUN_ALUN, traceCalls, 2)
    expect(traceCalls[1]!.shape).not.toEqual(traceCalls[0]!.shape)
    expect(problems).toEqual([])
  })

  test('rutenya sepanjang yang diketik, dan jaraknya bisa diubah lewat patoknya', async ({ page }) => {
    const { traceCalls, problems } = await fakeServers(page, { streets: () => true })
    await startFrom(page, /^Alun-Alun Bandung/, 'Sepeda')
    await pickShape(page, 'Hati', '100')
    // Hasil pertamanya sudah bisa dipakai, walaupun posisi yang lebih mirip masih dicari.
    await expect(likeness(page)).toBeVisible()
    await expectKm(page, 100)
    await expect(marker(page)).toBeInViewport()
    await finish(page)
    await expect.poll(() => traceCalls.length).toBe(1)
    // Untuk rute panjang, titik yang dikirim ke server berjarak 250 m.
    expect(Math.abs((traceCalls[0]!.shape.length - 1) * 0.25 / 100 - 1)).toBeLessThan(0.05)
    expect((await downloadGpx(page)).name).toBe('hati-dari-alun-alun-bandung-sepeda.gpx')

    await page.getByRole('button', { name: 'Ubah gambar' }).click()
    await page.getByRole('button', { name: /^Ubah jarak, sekarang [\d,]+ km$/ }).click()
    const dialog = page.getByRole('dialog', { name: 'Ubah jarak' })
    const field = dialog.getByLabel('Jarak rute')
    await expect(field).toBeFocused()
    await expect(field).toHaveValue('100')
    await field.fill('201')
    await expect(dialog.getByText('Isi 1 sampai 200 km.')).toBeVisible()
    await expect(dialog.getByRole('button', { name: 'Ubah jarak' })).toBeDisabled()
    await field.fill('12,5')
    await field.press('Enter')
    await expectKm(page, 12.5)
    await expect(likeness(page)).toBeVisible()
    await finish(page)
    await expectStartAt(ALUN_ALUN, traceCalls, 2)
    expect(Math.abs((traceCalls[1]!.shape.length - 1) * 0.1 / 12.5 - 1)).toBeLessThan(0.05)
    expect(problems).toEqual([])
  })

  for (const isBackwards of [false, true]) {
    test(isBackwards ? 'goresan yang berakhir di patoknya juga berangkat dari sana' : 'goresan bisa ditarik dari badan patoknya', async ({ page, isMobile }) => {
      const { traceCalls } = await fakeServers(page, { streets: () => true })
      await startFrom(page, /^Alun-Alun Bandung/)
      const tip = await tipOf(page, 'A')
      const away = Array.from({ length: 10 }, (_, i): [number, number] => [tip.x + 30 + i * 8, tip.y + 4 + i * 5])
      const points: [number, number][] = [[tip.x, tip.y - 35], [tip.x + 4, tip.y - 20], ...away]
      await drag(page, isBackwards ? points.reverse() : points, isMobile)
      await expect(likeness(page)).toBeVisible()
      const dot = await dotAt(page)
      expect(Math.hypot(dot.x - tip.x, dot.y - tip.y)).toBeLessThan(2)
      await finish(page)
      await expectStartAt(ALUN_ALUN, traceCalls, 1)
    })
  }

  test('gambar di tempat lain bisa dipindah ke patoknya, dan menempel seperti magnet', async ({ page, isMobile }) => {
    await fakeServers(page, { streets: () => true })
    await startFrom(page, /^Alun-Alun Bandung/)
    const pinned = page.getByText('Mulai dari Alun-Alun Bandung')
    await drawSquare(page, isMobile)
    await moveToA(page).click()
    await expect(pinned).toBeVisible()
    await expect(moveToA(page)).toHaveCount(0)
    // Selama masih mencari posisi, tombolnya bernama "Mencari".
    await expect(page.getByRole('button', { name: /^(Cari posisi pas|Posisi berikutnya)$/ })).toBeEnabled()
    await expect.poll(async () => {
      const [dot, tip] = [await dotAt(page), await tipOf(page, 'A')]
      return Math.hypot(dot.x - tip.x, dot.y - tip.y)
    }).toBeLessThan(10)

    // Pegangannya memutar gambarnya di sekitar titik mulainya.
    const start = await dotAt(page)
    const handle = (await page.locator('[data-sketch-handle]').boundingBox())!
    const [x, y] = [handle.x + handle.width / 2, handle.y + handle.height / 2]
    await drag(page, Array.from({ length: 9 }, (_, i): [number, number] => [x - i * 3, y - i * 2]), isMobile)
    await expect(pinned).toBeVisible()
    const after = await dotAt(page)
    expect(Math.hypot(after.x - start.x, after.y - start.y)).toBeLessThan(2)

    // Ditarik menjauhi patoknya, lalu dikembalikan sampai hampir di tempatnya.
    const frame = (await page.locator('[data-sketch-frame]').boundingBox())!
    const middle = { x: frame.x + frame.width / 2, y: frame.y + frame.height / 2 }
    const [dx, dy] = [middle.x - after.x, middle.y - after.y].map(gap => gap / Math.hypot(middle.x - after.x, middle.y - after.y)) as [number, number]
    const slide = (from: number, to: number) => drag(page, Array.from({ length: 11 }, (_, i): [number, number] => {
      const away = from + (to - from) * i / 10
      return [middle.x + dx * away, middle.y + dy * away]
    }), isMobile)
    await slide(0, 70)
    await expect(moveToA(page)).toBeVisible()
    await slide(70, 8)
    await expect(pinned).toBeVisible()
    const back = await dotAt(page)
    expect(Math.hypot(back.x - after.x, back.y - after.y)).toBeLessThan(10)
  })

  test('tempat mulainya bisa dihapus, dan kota tidak jadi tempat mulai', async ({ page }) => {
    await fakeServers(page, { streets: () => true })
    await startFrom(page, /^Alun-Alun Bandung/)
    await expect(marker(page)).toBeVisible()
    await page.getByRole('button', { name: 'Hapus tempat mulai' }).click()
    await expect(marker(page)).toHaveCount(0)
    await expect(page.getByLabel('Cari tempat')).toHaveValue('')
    await expect(page.getByRole('heading', { name: /^(Gambar pakai satu jari|Tahan dan tarik untuk menggambar)$/ })).toBeVisible()

    await page.getByLabel('Cari tempat').fill('bandung')
    await page.getByRole('button', { name: 'Cari', exact: true }).click()
    await page.getByRole('button', { name: /^Bandung Jawa Barat/ }).click()
    await expect(page.getByLabel('Cari tempat')).toHaveValue('Bandung')
    await expect(page.getByRole('button', { name: 'Cari', exact: true })).toBeVisible()
    await expect(marker(page)).toHaveCount(0)
  })

  test.describe('dari lokasi perangkat', () => {
    test.use({ geolocation: { latitude: ALUN_ALUN.lat, longitude: ALUN_ALUN.lon, accuracy: 20 } })

    test('rutenya berangkat dari sana, tapi lokasinya tidak ditulis di GPX', async ({ page }) => {
      const { traceCalls } = await fakeServers(page, { streets: () => true })
      await openBoard(page)
      await expect(page.getByRole('heading', { name: 'Mulai dari lokasi Anda' })).toBeVisible()
      await pickShape(page, 'Hati')
      await expect(page.getByText(/^Posisi 1\/\d$/)).toBeVisible()
      await finish(page)
      await expectStartAt(ALUN_ALUN, traceCalls, 1)
      const file = await downloadGpx(page)
      expect(file.name).toBe('hati-jalan.gpx')
      expect(file.gpx).not.toContain('<wpt')
    })
  })
})
