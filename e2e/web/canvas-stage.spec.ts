// SPDX-License-Identifier: Apache-2.0
// The 2D canvas stage (docs/spec/slides-stage.md, 10): a deck plays in Present (the camera
// flies from board to board). The decks are the catalogue's own canvas templates.
import { expect, test } from '@playwright/test'
import { openTemplate, probeRows, seen, startProbes } from './stage-helpers'

const DECK = 'presentation-spare-cuff-repair-tag'

test.describe.configure({ timeout: 180_000 })

/** a board at rest fills the frame: its card untransformed */
const AT_REST = 'translate3d(0px, 0px, 0px) rotate(0deg) scale(1)'

test('a canvas deck plays in Present: the camera frames the next board', async ({ page }) => {
  const { frame, inner } = await openTemplate(page, DECK)
  await frame.getByRole('button', { name: 'Present', exact: true }).first().click()
  const board = (i: number) => `.stage-show .gladoffice-canvas [data-board="${i}"]`
  await expect(frame.locator(board(0))).toHaveAttribute('style', /transform/, { timeout: 30_000 })
  const transform = (i: number) =>
    frame.locator(board(i)).evaluate((el) => (el as HTMLElement).style.transform)
  expect(await transform(0)).toBe(AT_REST)
  await startProbes(inner, { next: { selector: board(1), read: 'style' } })
  await page.keyboard.press('ArrowRight')
  // the camera travels: the next board takes many places on the way, then fills the frame
  await expect
    .poll(async () => seen(await probeRows(inner), 'next').size, { timeout: 15_000 })
    .toBeGreaterThan(3)
  await expect.poll(() => transform(1), { timeout: 15_000 }).toBe(AT_REST)
  // the slide's content flew with its board: at rest it stands untransformed
  await expect
    .poll(() =>
      frame
        .locator('.stage-show .stage-plane')
        .evaluateAll((all) => all.map((p) => (p as HTMLElement).style.transform)),
    )
    .toEqual([])
  await page.keyboard.press('Escape')
})
