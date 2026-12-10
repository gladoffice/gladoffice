// SPDX-License-Identifier: Apache-2.0
// The document canvas is always light (docs/spec/shell.md, UI consistency): a Slides or
// Design page looks the same in both themes; only the interface around it goes dark, to
// the suite's neutral greys.
import { expect, test } from '@playwright/test'
import { editor, keepColorScheme } from './helpers'

for (const kind of ['slides', 'design'] as const)
  test(`the document canvas stays light in dark mode: ${kind}`, async ({ page }) => {
    await keepColorScheme(page, 'light')
    await page.locator(`.create-card[data-kind="${kind}"]`).click()
    const root = await editor(page, kind)
    const viewport = root.locator('.artboard-viewport')
    const canvas = viewport.locator('[data-artboard-page]').first()
    await expect(canvas).toBeVisible()
    // nothing selected, so no selection frame lies over the page; the empty page's hint and
    // the empty deck's Choose a template pill are the interface's, drawn over the page in its
    // colours (presentation.md, Choose a template), so they are hidden for the comparison
    await viewport.focus()
    await page.keyboard.press('Escape')
    await canvas.evaluate((el) => {
      const style = el.ownerDocument.createElement('style')
      style.textContent =
        '.artboard-empty-hint, .choose-template { visibility: hidden !important; }'
      el.ownerDocument.head.append(style)
    })

    const look = () =>
      canvas.evaluate((el) => {
        const style = getComputedStyle(el)
        return { background: style.backgroundColor, scheme: style.colorScheme }
      })
    // the part of the page inside the viewport, 2 px in from its edges, which blend into
    // the canvas around it, and clear of the status bar over the viewport's foot
    const clip = async () => {
      const [a, b] = [await canvas.boundingBox(), await viewport.boundingBox()]
      const left = Math.max(a!.x, b!.x) + 2
      const top = Math.max(a!.y, b!.y) + 2
      const right = Math.min(a!.x + a!.width, b!.x + b!.width) - 2
      const bottom = Math.min(a!.y + a!.height, b!.y + b!.height) - 40
      return { x: left, y: top, width: right - left, height: bottom - top }
    }
    const area = await clip()
    expect(area.width * area.height).toBeGreaterThan(10_000)
    const shot = () => page.screenshot({ clip: area, animations: 'disabled', caret: 'hide' })
    const light = { look: await look(), shot: await shot() }
    expect(light.look.scheme).toBe('light')

    await page.emulateMedia({ colorScheme: 'dark' })
    await expect(root.locator('.gladoffice-artboard[data-theme="dark"]').first()).toBeAttached()
    // the interface around the page is the suite's neutral dark grey (tokens.css --canvas)
    await expect(viewport).toHaveCSS('background-color', 'rgb(43, 43, 43)')

    expect(await look()).toEqual(light.look)
    await expect.poll(async () => (await shot()).equals(light.shot)).toBe(true)
  })
