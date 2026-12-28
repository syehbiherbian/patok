// Membuat gambar untuk link yang dibagikan dan ikon situs. Jalankan `npm run images` kalau judul,
// warna, atau logonya berubah, lalu periksa hasilnya di folder public.
import { readFile, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { mdiBike, mdiCar, mdiMotorbike, mdiWalk } from '@mdi/js'
import { chromium } from '@playwright/test'
import { MODE_COLOR, NO_MODE_COLOR } from '../app/lib/modes.ts'

const root = new URL('../', import.meta.url)
const { resolve } = createRequire(import.meta.url)
const base64 = async file => (await readFile(file)).toString('base64')

const INK = '#0a0a0a'
const MODES = [
  [MODE_COLOR.jalan, mdiWalk],
  [MODE_COLOR.sepeda, mdiBike],
  [MODE_COLOR.motor, mdiMotorbike],
  [MODE_COLOR.mobil, mdiCar],
]

/** Logo situs. Kepalanya putih, karena selalu berdiri di atas kuning. */
const patok = (height, stroke) => `
  <svg viewBox="4.5 1.5 23 29" height="${height}" stroke="${INK}" stroke-width="${stroke}" stroke-linejoin="round" fill="#fff">
    <path d="M6 13C6 6 10 3 16 3s10 3 10 10v16H6zM6 13h20" />
  </svg>`

const share = {
  width: 1200,
  height: 630,
  body: `
    <section>
      <header>${patok(58, 2.2)}<b>Patok</b></header>
      <h1>Rute<br>Google Maps<br>jadi GPX</h1>
      <p>Jalan kaki tetap jalan kaki, motor tetap motor.</p>
    </section>
    <aside>${MODES.map(([color, icon]) => `<i style="background:${color}"><svg viewBox="0 0 24 24" width="84"><path d="${icon}" /></svg></i>`).join('')}</aside>
    <figure><img src="data:image/svg+xml;base64,${await base64(new URL('app/assets/contoh-rute.svg', root))}"><figcaption>© kontributor OpenStreetMap</figcaption></figure>
    <style>
      body { display: grid; grid-template-columns: 1fr 116px 416px; }
      section { display: flex; flex-direction: column; background: ${NO_MODE_COLOR}; padding: 44px 0 46px 52px; }
      header { display: flex; align-items: center; gap: 16px; font: 38px display; }
      h1 { margin: auto 0; font: 83px/0.99 display; letter-spacing: -0.015em; }
      p { margin: 0; width: 520px; font: 500 34px/1.22 text; }
      aside { display: grid; border-inline: 5px solid ${INK}; }
      i { display: grid; place-items: center; }
      i + i { border-top: 5px solid ${INK}; }
      figure { position: relative; margin: 0; overflow: hidden; }
      img { width: 100%; height: 100%; object-fit: cover; display: block; }
      /* Agak ke dalam, karena sudut gambarnya dipotong melengkung di banyak aplikasi. */
      figcaption { position: absolute; right: 22px; bottom: 20px; background: #fff; padding: 3px 8px; font: 500 15px text; }
    </style>`,
}

const icon = (size, height) => ({
  width: size,
  height: size,
  body: `${patok(height, 2.6)}<style>body { display: grid; place-items: center; background: ${NO_MODE_COLOR}; }</style>`,
})

const browser = await chromium.launch({ channel: 'chrome' })

async function draw({ width, height, body }) {
  const page = await browser.newPage({ viewport: { width, height } })
  await page.setContent(`<!doctype html><style>
    @font-face { font-family: display; src: url(data:font/woff2;base64,${fonts.display}); }
    @font-face { font-family: text; font-weight: 300 700; src: url(data:font/woff2;base64,${fonts.text}); }
    * { box-sizing: border-box; }
    body { margin: 0; width: ${width}px; height: ${height}px; color: ${INK}; }
  </style>${body}`)
  await page.evaluate(() => document.fonts.ready)
  const png = await page.screenshot()
  await page.close()
  return png
}

const fonts = {
  display: await base64(resolve('@fontsource/archivo-black/files/archivo-black-latin-400-normal.woff2')),
  text: await base64(resolve('@fontsource-variable/space-grotesk/files/space-grotesk-latin-wght-normal.woff2')),
}

/** Berkas ICO berisi satu PNG. Masih diminta sebagian mesin pencari dan browser lama. */
function ico(png, size) {
  const header = Buffer.alloc(22)
  header.writeUInt16LE(1, 2) // jenisnya ikon
  header.writeUInt16LE(1, 4) // jumlah gambar
  header.writeUInt8(size, 6)
  header.writeUInt8(size, 7)
  header.writeUInt16LE(1, 10)
  header.writeUInt16LE(32, 12)
  header.writeUInt32LE(png.length, 14)
  header.writeUInt32LE(header.length, 18)
  return Buffer.concat([header, png])
}

const save = (name, data) => writeFile(new URL(`public/${name}`, root), data)
await save('share.png', await draw(share))
await save('apple-touch-icon.png', await draw(icon(180, 118)))
await save('favicon.ico', ico(await draw(icon(48, 40)), 48))
await browser.close()
