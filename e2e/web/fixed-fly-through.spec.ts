// SPDX-License-Identifier: Apache-2.0
// The fixed camera fly-through (docs/spec/fly-through.md, 13): a deck plays in Present (the scene's
// objects tween to the next stop's states). The deck is the catalogue's own fixed camera template.
import { expect, test } from '@playwright/test'
import { openTemplate, probeRows, seen, startProbes } from './fly-through-helpers'

const DECK = 'presentation-eclipse-luxor-2027-fixed-g1'

test.describe.configure({ timeout: 180_000 })

test('a fixed camera deck plays in Present: the objects tween to the next stop', async ({
  page,
}) => {
  const { frame, inner } = await openTemplate(page, DECK)
  await frame.getByRole('button', { name: 'Present', exact: true }).first().click()
  const moon = '.fly-through-show .gladoffice-fixed [data-fixed-object="moon"]'
  await expect(frame.locator(moon)).toHaveAttribute('style', /left/, { timeout: 30_000 })
  const left = () => frame.locator(moon).evaluate((el) => (el as HTMLElement).style.left)
  const before = await left()
  await startProbes(inner, { moon: { selector: moon, read: 'style' } })
  await page.keyboard.press('ArrowRight')
  // the Moon passes through many places on the way, then rests at the next stop's state
  await expect
    .poll(async () => seen(await probeRows(inner), 'moon').size, { timeout: 15_000 })
    .toBeGreaterThan(3)
  await expect.poll(left, { timeout: 15_000 }).not.toBe(before)
  await page.keyboard.press('Escape')
})
