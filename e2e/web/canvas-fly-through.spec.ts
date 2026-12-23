// SPDX-License-Identifier: Apache-2.0
// The 2D canvas fly-through (docs/spec/fly-through.md, 10): a deck plays in Present (the camera
// flies from board to board). The decks are the catalogue's own canvas templates.
import { expect, test } from '@playwright/test'
import { openTemplate, probeRows, seen, startProbes } from './fly-through-helpers'
import { stillBox } from './helpers'

const DECK = 'presentation-spare-cuff-repair-tag'

test.describe.configure({ timeout: 180_000 })

/**
 * a board at rest fills the frame: its card centred and square to the frame (a board of
 * scale s is a card s times the frame, drawn at 1/s), its box the frame's
 */
const AT_REST = /^translate3d\(0px, 0px, 0px\) rotate\(0deg\) scale\([\d.]+\)$/

test('a canvas deck plays in Present: the camera frames the next board', async ({ page }) => {
  const { frame, inner } = await openTemplate(page, DECK)
  await frame.getByRole('button', { name: 'Present', exact: true }).first().click()
  const board = (i: number) => `.fly-through-show .gladoffice-canvas [data-board="${i}"]`
  await expect(frame.locator(board(0))).toHaveAttribute('style', /transform/, { timeout: 30_000 })
  const transform = (i: number) =>
    frame.locator(board(i)).evaluate((el) => (el as HTMLElement).style.transform)
  /** how far (px) the board's box is from the frame's, edge by edge */
  const offFrame = (i: number) =>
    frame.locator(board(i)).evaluate((el) => {
      const r = el.getBoundingClientRect()
      const f = el.parentElement!.getBoundingClientRect()
      return Math.max(
        Math.abs(r.left - f.left),
        Math.abs(r.top - f.top),
        Math.abs(r.right - f.right),
        Math.abs(r.bottom - f.bottom),
      )
    })
  expect(await transform(0)).toMatch(AT_REST)
  expect(await offFrame(0)).toBeLessThan(1.5)
  await startProbes(inner, { next: { selector: board(1), read: 'style' } })
  await page.keyboard.press('ArrowRight')
  // the camera travels: the next board takes many places on the way, then fills the frame
  await expect
    .poll(async () => seen(await probeRows(inner), 'next').size, { timeout: 15_000 })
    .toBeGreaterThan(3)
  await expect.poll(() => transform(1), { timeout: 15_000 }).toMatch(AT_REST)
  expect(await offFrame(1)).toBeLessThan(1.5)
  // the slide's content flew with its board: at rest it is the show's own slide again (the
  // planes left at rest are only other boards in view, fly-through.md 11.4)
  await expect
    .poll(() =>
      frame
        .locator('.fly-through-show .fly-through-plane')
        .evaluateAll((all) => all.map((p) => p.getAttribute('data-fly-through-plane'))),
    )
    .not.toContain('1')
  await page.keyboard.press('Escape')
})

test('a canvas camera stop shows the overview and a click flies to a board', async ({ page }) => {
  const { frame } = await openTemplate(page, DECK)
  // Fly-through mode: a camera stop after the first slide, framing what the map shows (the plane)
  await frame.locator('[data-command="panel.status.fly-through"]').click()
  await frame.locator('[data-canvas-add="camera"]').click()
  await frame.locator('[data-command="fly-through.done"]').click()
  await frame.getByRole('button', { name: 'Present', exact: true }).first().click()
  // on to the camera stop (the second slide): at rest on the overview the other boards'
  // slides are laid out
  await expect(frame.locator('.page-count')).toHaveCount(1, { timeout: 30_000 })
  await page.keyboard.press('2')
  await page.keyboard.press('Enter')
  await expect(frame.locator('.page-count')).toContainText('2 /', { timeout: 15_000 })
  const planes = frame.locator('.fly-through-show .fly-through-plane')
  await expect.poll(() => planes.count(), { timeout: 30_000 }).toBeGreaterThan(1)
  // a click on one flies there
  const target = planes.nth(0)
  const index = await target.getAttribute('data-fly-through-plane')
  // the count changes as the camera sets out; the board holds still once it is there
  const box = await stillBox(target)
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  await expect(frame.locator('.page-count')).toContainText(`${Number(index) + 1} /`, {
    timeout: 15_000,
  })
  await page.keyboard.press('Escape')
})
