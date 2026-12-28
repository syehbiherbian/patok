import type { CDPSession } from '@playwright/test'
import { expect, test } from '@playwright/test'
import { browserLink, fakeServers, middleOfLine, readLink, waitForStillMap } from './fakes'

/** Geseran satu jari sungguhan. Playwright belum punya perintahnya, jadi dikirim langsung ke Chrome. */
async function swipe(cdp: CDPSession, from: { x: number, y: number }, dx: number, dy: number) {
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from] })
  for (let step = 1; step <= 6; step++) {
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: from.x + dx * step / 6, y: from.y + dy * step / 6 }],
    })
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
}

test('di HP, garis diketuk dulu baru titiknya digeser', async ({ page, context }) => {
  const { calls, problems } = await fakeServers(page)
  await page.goto('/')
  await readLink(page, browserLink('jalan'))
  await expect(page.getByRole('button', { name: 'Unduh GPX' })).toBeEnabled()
  await expect(page.getByText('Ketuk garisnya di peta')).toBeVisible()
  await waitForStillMap(page)
  const cdp = await context.newCDPSession(page)
  const grip = page.locator('[data-grip]')
  await expect(grip).toBeHidden()

  // Menggeser peta dengan jari yang kebetulan mulai di atas garis tidak boleh mengubah rute.
  await swipe(cdp, await middleOfLine(page), 60, 0)
  await waitForStillMap(page)
  expect(calls).toHaveLength(1)

  const middle = await middleOfLine(page)
  await page.touchscreen.tap(middle.x, middle.y)
  await expect(grip).toBeVisible()
  const box = (await grip.boundingBox())!
  await swipe(cdp, { x: box.x + box.width / 2, y: box.y + box.height / 2 }, 70, 0)
  await expect(page.locator('[data-stop="via"]')).toHaveCount(1)
  await expect.poll(() => calls.length).toBe(2)
  expect(calls[1]!.locations.map(l => l.type)).toEqual(['break', 'break_through', 'break'])
  await expect(grip).toBeHidden()
  expect(problems).toEqual([])
})
