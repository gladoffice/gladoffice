// SPDX-License-Identifier: Apache-2.0
// The 2D canvas fly-through on a website (docs/spec/fly-through.md, 10.5): the exported website's
// boards follow the scroll at desktop and phone widths. The site is the catalogue's own.
import { expect, test } from '@playwright/test'
import { exportHtml, openTemplate, serveFolder } from './fly-through-helpers'

const SITE = 'website-common-rafter'

test.describe.configure({ timeout: 180_000 })

/** a board at rest fills the frame: its card untransformed */
const AT_REST = 'translate3d(0px, 0px, 0px) rotate(0deg) scale(1)'

test('an exported canvas website follows the scroll', async ({ page, context }, testInfo) => {
  const { frame } = await openTemplate(page, SITE)
  const dir = await exportHtml(page, frame, testInfo, 'site')
  const base = await serveFolder(context, dir, 'canvas-site.test')
  for (const [width, height] of [
    [1440, 900],
    [390, 844],
  ] as const) {
    const site = await context.newPage()
    const errors: string[] = []
    site.on('pageerror', (e) => errors.push(e.message))
    await site.setViewportSize({ width, height })
    await site.goto(base)
    // a board of shape "none" draws no card (fly-through/canvas/paint.ts): this site's board 0
    // is one, so the first board drawn is followed; only board 0 is at rest at the top
    const first = site
      .locator('.gladoffice-fly-through-backdrop .gladoffice-canvas [data-board]')
      .first()
    await expect(first, `${width} px`).toBeAttached({ timeout: 30_000 })
    const rest = await first.evaluate((el) => (el as HTMLElement).style.transform)
    if ((await first.getAttribute('data-board')) === '0')
      expect(rest, `${width} px: the first board fills the viewport`).toBe(AT_REST)
    await site.evaluate(() => window.scrollTo(0, innerHeight * 1.5))
    await expect
      .poll(() => first.evaluate((el) => (el as HTMLElement).style.transform), {
        message: `${width} px`,
      })
      .not.toBe(rest)
    await site.evaluate(() => window.scrollTo(0, 0))
    await expect.poll(() => first.evaluate((el) => (el as HTMLElement).style.transform)).toBe(rest)
    expect(errors, `${width} px`).toEqual([])
    await site.close()
  }
})
