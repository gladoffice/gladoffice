// SPDX-License-Identifier: Apache-2.0
// Home's card move motion (docs/spec/shell.md, Home choices › Card move motion).
import { expect, test, type Page } from '@playwright/test'
import { fallbackFileApis } from './helpers'

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await fallbackFileApis(page)
  await page.goto('/')
  // the cards are there and in their fonts before a test measures them
  await expect(page.locator('.create-card').first()).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
})

/** a card's slot and its first format bubble, where the browser draws them now */
const boxes = (page: Page, id: string) =>
  page.locator(`.create-card.${id}`).evaluate((card) => {
    const slot = card.closest('.create-slot')!
    const rect = (element: Element) => {
      const { left, top, width, height } = element.getBoundingClientRect()
      return { left, top, width, height }
    }
    return {
      slot: rect(slot),
      bubble: rect(slot.querySelector('.card-formats')!),
      running: slot.getAnimations().length,
    }
  })

test('a moved Home card glides to its new place and keeps focus and its link', async ({ page }) => {
  const order = () =>
    page
      .locator('.create-card')
      .evaluateAll((cards) => cards.map((card) => card.getAttribute('data-kind')))
  const start = await boxes(page, 'docs')
  const target = await boxes(page, 'sheets')
  // Move with Enter's effect, then hold the 300 ms glide 60 ms under way (a headless
  // engine may draw only every 200 ms, past the moment to look)
  await page.getByRole('button', { name: 'Move Document right' }).focus()
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        ;(document.activeElement as HTMLButtonElement).click()
        const slot = document.querySelector('.create-card.docs')!.closest('.create-slot')!
        const look = (left: number) => {
          const glide = slot.getAnimations()[0]
          if (glide) {
            glide.pause()
            glide.currentTime = 60
          }
          if (glide || left === 0) resolve()
          else requestAnimationFrame(() => look(left - 1))
        }
        look(30)
      }),
  )
  // on its way: the card is between its old and new places, at its own size
  const mid = await boxes(page, 'docs')
  expect(mid.running).toBeGreaterThan(0)
  expect(mid.slot.left).toBeGreaterThan(start.slot.left + 1)
  expect(mid.slot.left).toBeLessThan(target.slot.left - 1)
  expect(mid.slot.width).toBeCloseTo(start.slot.width, 0)
  expect(mid.slot.height).toBeCloseTo(start.slot.height, 0)
  // the format bubble travels with its card
  expect(mid.bubble.left - mid.slot.left).toBeCloseTo(start.bubble.left - start.slot.left, 0)
  expect(
    await page.locator('.create-card.docs').evaluate((card) => getComputedStyle(card).opacity),
  ).toBe('1')
  // focus and the link are the card's from the start
  await expect(page.getByRole('button', { name: 'Move Document right' })).toBeFocused()
  await expect(page.locator('.create-card.docs')).toHaveAttribute('href', '#/new/doc')
  expect((await order()).slice(0, 2)).toEqual(['sheets', 'docs'])
  // and it settles in its new place
  await page.evaluate(() =>
    document
      .querySelector('.create-card.docs')!
      .closest('.create-slot')!
      .getAnimations()
      .forEach((glide) => glide.play()),
  )
  await expect.poll(async () => (await boxes(page, 'docs')).running).toBe(0)
  const end = await boxes(page, 'docs')
  expect(end.slot.left).toBeCloseTo(target.slot.left, 0)
  expect(end.slot.top).toBeCloseTo(target.slot.top, 0)

  // with reduced motion the cards change places at once
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.getByRole('button', { name: 'Move Document left' }).focus()
  await page.keyboard.press('Enter')
  const still = await boxes(page, 'docs')
  expect(still.running).toBe(0)
  expect(still.slot.left).toBeCloseTo(start.slot.left, 0)
  expect((await order()).slice(0, 2)).toEqual(['docs', 'sheets'])
})
