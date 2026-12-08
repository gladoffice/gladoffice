// SPDX-License-Identifier: Apache-2.0
// The top bar's hover (docs/spec/shell.md, Header › Tabs › Look): a translucent shade over
// whatever the bar is, so it shows on Home's plain bar and on a file's shaded one.
import { expect, test, type Page } from '@playwright/test'

test.use({ viewport: { width: 1400, height: 800 } })

/** the colour on screen just inside a control's start edge, clear of its icon and its corners */
async function edge(page: Page, selector: string): Promise<number[]> {
  const box = (await page.locator(selector).first().boundingBox())!
  const png = await page.screenshot({
    clip: { x: Math.round(box.x + 3), y: Math.round(box.y + box.height / 2), width: 1, height: 1 },
  })
  return page.evaluate(
    async (data) => {
      const bitmap = await createImageBitmap(
        new Blob([new Uint8Array(data)], { type: 'image/png' }),
      )
      const context = new OffscreenCanvas(1, 1).getContext('2d')!
      context.drawImage(bitmap, 0, 0)
      return [...context.getImageData(0, 0, 1, 1).data.slice(0, 3)]
    },
    [...png],
  )
}

for (const theme of ['light', 'dark'] as const)
  for (const [place, path] of [
    ['Home', '/'],
    ['an open document', '/#/new/docs'],
  ] as const)
    test(`a top bar button's hover shows on the bar in ${theme} theme (${place})`, async ({
      page,
    }) => {
      await page.addInitScript((theme) => {
        localStorage.setItem('gladoffice.ui.theme', theme)
        localStorage.setItem('gladoffice.ui.motion', 'off')
      }, theme)
      await page.goto(path)
      if (path !== '/') await expect(page.locator('.tab[aria-selected="true"]')).toBeVisible()
      for (const selector of ['.brand', '#language-button', '#settings-button', '#github-link']) {
        await page.mouse.move(0, 400)
        await expect
          .poll(() =>
            page
              .locator(selector)
              .first()
              .evaluate((e) => getComputedStyle(e).backgroundColor),
          )
          .toMatch(/rgba\(0, 0, 0, 0\)|transparent|none/)
        const rest = await edge(page, selector)
        await page.locator(selector).first().hover()
        // past the 0.15 s background transition
        await page.waitForTimeout(300)
        const hovered = await edge(page, selector)
        // at least the difference the solid --hover shows on Home's plain bar
        const difference = Math.max(...rest.map((value, i) => Math.abs(value - hovered[i]!)))
        expect(difference, `${selector} ${rest} -> ${hovered}`).toBeGreaterThanOrEqual(10)
      }
    })
