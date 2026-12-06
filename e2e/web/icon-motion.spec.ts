// SPDX-License-Identifier: Apache-2.0
// Icon hover motion (docs/spec/shell.md, Icon hover motion): a top bar icon moves on hover only
// at full motion, the Motion setting first, else the system's preference.
import { expect, test, type Page } from '@playwright/test'

/** the animations playing in the icon of a control */
const animations = (page: Page, control: string) =>
  page
    .locator(`${control} svg`)
    .first()
    .evaluate((svg) => svg.getAnimations({ subtree: true }).length)

async function open(page: Page, path: string, setting: string | null, reduce: boolean) {
  if (setting)
    await page.addInitScript(
      (value) => localStorage.setItem('gladoffice.ui.motion', value),
      setting,
    )
  await page.emulateMedia({ reducedMotion: reduce ? 'reduce' : 'no-preference' })
  await page.setViewportSize({ width: 1400, height: 800 })
  await page.goto(path)
  await expect(page.locator('#github-link')).toBeVisible()
}

for (const { place, path, controls } of [
  { place: 'app', path: '/', controls: ['#github-link', '#settings-button', '#info-button'] },
  { place: 'static page', path: '/about', controls: ['#github-link', '#language-button'] },
]) {
  test(`hovering a top bar icon animates it at full motion (${place})`, async ({ page }) => {
    for (const [setting, reduce] of [
      [null, false],
      ['full', true],
    ] as const) {
      await open(page, path, setting, reduce)
      for (const control of controls) {
        await page.locator(control).hover()
        await expect.poll(() => animations(page, control), control).toBeGreaterThan(0)
        await page.mouse.move(0, 400)
      }
      // a continuous motion stops when the pointer leaves
      await expect.poll(() => animations(page, '#github-link')).toBe(0)
    }
  })

  test(`hovering a top bar icon animates nothing at reduced or no motion (${place})`, async ({
    page,
  }) => {
    for (const [setting, reduce] of [
      [null, true],
      ['reduced', false],
      ['off', false],
    ] as const) {
      await open(page, path, setting, reduce)
      for (const control of controls) {
        await page.locator(control).hover()
        // the hover has styled the control before its icon is read
        await page.waitForTimeout(100)
        expect(await animations(page, control), `${control} ${setting} ${reduce}`).toBe(0)
      }
    }
  })
}
