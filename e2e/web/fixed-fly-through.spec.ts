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

test('a scene object is dragged and turned on the canvas, and undone', async ({
  page,
}, testInfo) => {
  const { frame } = await openTemplate(page, DECK)
  await frame.locator('[data-command="panel.status.fly-through"]').click()
  const box = frame.locator('[data-fixed-box="moon"]')
  await expect(box).toBeVisible({ timeout: 30_000 })
  const panel = frame.locator('[data-fly-through-panel="fixed"]')
  const number = (key: string) =>
    panel.locator(`input[data-command="fly-through.fixed.${key}"]`).inputValue().then(Number)
  const middle = async (of: typeof box) => {
    const at = (await of.boundingBox())!
    return { x: at.x + at.width / 2, y: at.y + at.height / 2 }
  }

  await box.focus()
  await page.keyboard.press('Enter')
  const turn = frame.locator('[data-fixed-turn]')
  await expect(turn).toBeVisible()
  const [x, rotation] = [await number('x'), await number('rotation')]
  const undo = frame.getByRole('button', { name: /^Undo/ }).first()

  const from = await middle(turn)
  const about = await middle(box)
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  // from below the object to its left: a quarter turn
  await page.mouse.move(about.x - 60, about.y + 60, { steps: 4 })
  await page.mouse.move(about.x - 120, about.y, { steps: 4 })
  await page.mouse.up()
  await expect.poll(() => number('rotation')).toBe(rotation + 90)
  await page.screenshot({ path: testInfo.outputPath('turned.png') })
  await undo.click()
  await expect.poll(() => number('rotation')).toBe(rotation)

  await page.mouse.move(about.x, about.y)
  await page.mouse.down()
  await page.mouse.move(about.x + 80, about.y, { steps: 4 })
  await page.mouse.up()
  await expect.poll(() => number('x')).toBeGreaterThan(x + 40)
  await undo.click()
  await expect.poll(() => number('x')).toBe(x)
})
