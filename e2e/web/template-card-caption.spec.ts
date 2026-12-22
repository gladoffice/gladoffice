// SPDX-License-Identifier: Apache-2.0
import { expect, test, type Locator } from '@playwright/test'

async function expectTightCaption(card: Locator, direction: string) {
  await expect(card).toBeVisible()
  await expect(card.locator('p')).toHaveCount(0)
  await expect(card.locator('[data-card-frame] > span')).toHaveCount(0)
  const caption = card.locator('[data-card-caption]')
  const metadata = caption.locator('[data-card-meta]')
  await expect(metadata).toContainText(' · ')
  await expect(metadata.locator('span[title]')).toHaveCount(1)
  const layout = await card.evaluate((element) => {
    const frame = element.querySelector<HTMLElement>('[data-card-frame]')!
    const caption = element.querySelector<HTMLElement>('[data-card-caption]')!
    const name = caption.children[0] as HTMLElement
    const metadata = caption.children[1] as HTMLElement
    const frameBox = frame.getBoundingClientRect()
    const nameBox = name.getBoundingClientRect()
    const metaBox = metadata.getBoundingClientRect()
    const nameStyle = getComputedStyle(name)
    const metaStyle = getComputedStyle(metadata)
    return {
      imageGap: nameBox.top - frameBox.bottom,
      lineGap: metaBox.top - nameBox.bottom,
      captionWidth: caption.getBoundingClientRect().width,
      frameWidth: frameBox.width,
      fontSizes: [nameStyle.fontSize, metaStyle.fontSize],
      weight: nameStyle.fontWeight,
      ellipsis: [nameStyle.textOverflow, metaStyle.textOverflow],
      whiteSpace: metaStyle.whiteSpace,
      direction: metaStyle.direction,
      align: metaStyle.textAlign,
      authorLast: metadata.lastElementChild?.hasAttribute('title'),
    }
  })
  expect(layout.imageGap).toBeCloseTo(6, 0)
  expect(layout.lineGap).toBeCloseTo(2, 0)
  expect(Math.abs(layout.captionWidth - layout.frameWidth)).toBeLessThanOrEqual(1)
  expect(layout.fontSizes).toEqual(['13px', '11px'])
  expect(layout.weight).toBe('500')
  expect(layout.ellipsis).toEqual(['ellipsis', 'ellipsis'])
  expect(layout.whiteSpace).toBe('nowrap')
  expect(layout.direction).toBe(direction)
  expect(layout.align).toBe('start')
  expect(layout.authorLast).toBe(true)
}

test('template captions stay tight on Home and in the library in LTR and RTL', async ({
  browser,
}) => {
  // two first loads and two editor opens (docs/testing/e2e.md, Timing in tests)
  test.slow()
  for (const [locale, direction, width, colorScheme] of [
    ['en-US', 'ltr', 1280, 'light'],
    ['ar', 'rtl', 390, 'dark'],
  ] as const) {
    const context = await browser.newContext({
      locale,
      viewport: { width, height: 900 },
      colorScheme,
    })
    const page = await context.newPage()
    try {
      await page.goto('/')
      const home = page.locator('.templates-section')
      const card = home.getByTestId('template-card').first()
      await expectTightCaption(card, direction)
      const name = await card.locator('.card-name').textContent()
      await card.click()
      await expect(page.locator('.template-preview')).toBeVisible()
      await expect(page.locator('.template-preview')).toContainText(name!)
      await page.keyboard.press('Escape')
      await home.locator('[data-see-all]').click()
      const gallery = page.locator('#template-gallery')
      await expect(gallery).toBeVisible()
      const libraryCard = gallery.getByTestId('template-card').first()
      await expectTightCaption(libraryCard, direction)
      await libraryCard.focus()
      await page.keyboard.press('Enter')
      await expect(page.locator('.template-preview')).toBeVisible()
      await expect(page.locator('.template-preview')).toBeFocused()
      await expect(page.locator('.tab')).toHaveCount(0)
      await page.keyboard.press('Enter')
      await expect(page.locator('.tab')).toHaveCount(1)
      await expect(page.locator('.template-preview')).toHaveCount(0)
    } finally {
      await context.close()
    }
  }
})
