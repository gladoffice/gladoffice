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
    // nothing selected, so no selection frame lies over the page
    await viewport.focus()
    await page.keyboard.press('Escape')

    const look = () =>
      canvas.evaluate((el) => {
        const style = getComputedStyle(el)
        return { background: style.backgroundColor, scheme: style.colorScheme }
      })
    const shot = () => canvas.screenshot({ animations: 'disabled', caret: 'hide' })
    const light = { look: await look(), shot: await shot() }
    expect(light.look.scheme).toBe('light')

    await page.emulateMedia({ colorScheme: 'dark' })
    await expect(root.locator('.gladoffice-artboard[data-theme="dark"]').first()).toBeAttached()
    // the interface around the page is the suite's neutral dark grey (tokens.css --canvas)
    await expect(viewport).toHaveCSS('background-color', 'rgb(43, 43, 43)')

    expect(await look()).toEqual(light.look)
    await expect.poll(async () => (await shot()).equals(light.shot)).toBe(true)
  })
