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
  // the app loads the motions after its first paint: wait for them, so that no motion below
  // means a gate held it back, not a stylesheet still on its way
  await page.waitForFunction(() =>
    [...document.styleSheets].some((sheet) =>
      [...sheet.cssRules].some((rule) => rule.cssText.includes('icon-motion-turn')),
    ),
  )
}

/** the gear's centre on screen, rounded to a tenth of a pixel */
const gearCentre = (page: Page) =>
  page.locator('#settings-button [data-icon-part="gear"]').evaluate((gear) => {
    const box = gear.getBoundingClientRect()
    return [box.x + box.width / 2, box.y + box.height / 2].map((v) => Math.round(v * 10) / 10)
  })

for (const { place, path, controls } of [
  { place: 'app', path: '/', controls: ['#settings-button', '#info-button'] },
  { place: 'static page', path: '/about', controls: ['#language-button'] },
]) {
  test(`hovering a top bar icon animates it at full motion (${place})`, async ({ page }) => {
    for (const [setting, reduce] of [
      [null, false],
      ['full', true],
    ] as const) {
      await open(page, path, setting, reduce)
      for (const control of controls) {
        // held at its start: the info icon's motion plays once, for 0.7 s, and a slow machine
        // looks after it is over
        await page
          .locator(`${control} svg`)
          .first()
          .evaluate((svg: SVGElement) => {
            for (const part of [svg, ...svg.querySelectorAll<SVGElement>('*')])
              part.style.animationPlayState = 'paused'
          })
        await page.locator(control).hover()
        await expect.poll(() => animations(page, control), control).toBeGreaterThan(0)
        await page.mouse.move(0, 400)
      }
      // GitHub's mark never moves (GitHub's logo guidelines)
      await page.locator('#github-link').hover()
      await page.waitForTimeout(100)
      expect(await animations(page, '#github-link')).toBe(0)
      await page.mouse.move(0, 400)
      if (place === 'app') {
        // the gear turns about its own centre, and stops when the pointer leaves
        const rest = await gearCentre(page)
        await page.locator('#settings-button').hover()
        for (const turn of [0.125, 0.25, 0.5, 0.75]) {
          await page.locator('#settings-button [data-icon-part="gear"]').evaluate((gear, ms) => {
            for (const animation of gear.getAnimations()) {
              animation.pause()
              animation.currentTime = ms
            }
          }, turn * 6000)
          const centre = await gearCentre(page)
          for (const axis of [0, 1]) expect(Math.abs(centre[axis]! - rest[axis]!)).toBeLessThan(0.2)
        }
        await page.mouse.move(0, 400)
        await expect.poll(() => animations(page, '#settings-button')).toBe(0)
      }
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

test("the recent files' magnifier grows while its field has keyboard focus", async ({ page }) => {
  await open(page, '/', null, false)
  const field = page.locator('#recent-search')
  await field.focus()
  await expect
    .poll(() =>
      page.locator('label:has(#recent-search) svg').evaluate((svg) => getComputedStyle(svg).scale),
    )
    .toBe('1.2')
})
