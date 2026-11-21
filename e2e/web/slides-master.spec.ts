// SPDX-License-Identifier: Apache-2.0
// Slide Master view in Slides (docs/spec/editors.md, Slide Master view).
import { expect, test, type Locator } from '@playwright/test'
import { editor, fallbackFileApis } from './helpers'

const canvas = '[data-artboard-page]:not([data-page-thumb] *)'

/**
 * The thumbnail's markup once it is drawn whole: thumbnails draw a few elements per idle
 * period and stay `visibility: hidden` until whole (PageThumbnail.svelte), and a thumbnail
 * the rail mounts again starts over.
 */
async function drawnThumb(thumb: Locator): Promise<string> {
  await expect
    .poll(() =>
      thumb.evaluate((el) => {
        const page = el.querySelector<HTMLElement>('[data-artboard-page]')
        return !!page && page.parentElement!.style.visibility !== 'hidden'
      }),
    )
    .toBe(true)
  return thumb.innerHTML()
}

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
  await page.getByRole('link', { name: 'New presentation', exact: true }).click()
})

test('slide master view edits a layout and the slides follow', async ({ page }) => {
  const frame = await editor(page, 'slides')
  const thumbs = frame.locator('[data-slide-rail] [data-page-thumb]')
  await frame.locator('[data-add-slide]').click()
  await expect(thumbs).toHaveCount(2)
  await thumbs.nth(1).click()
  const title = () => frame.locator(`${canvas} [data-el-type="text"]`).first().boundingBox()
  const before = (await title())!

  await frame.locator('[data-slide-master-toggle]').click()
  await expect(frame.locator('[data-master-view]')).toBeVisible()
  await frame.locator('[data-slide-rail] [data-page-thumb][title="Title and Content"]').click()
  await expect(frame.locator('[data-master-view]')).toContainText('Title and Content')
  await frame.locator(`${canvas} [data-el-type="text"]`, { hasText: 'Click to add title' }).click()
  for (let i = 0; i < 6; i++) await page.keyboard.press('Shift+ArrowDown')
  await frame.locator('[data-close-master-view]').click()
  await expect(frame.locator('[data-master-view]')).toHaveCount(0)

  // back on the slides: the title of the Title and Content slide moved down
  await expect(thumbs).toHaveCount(2)
  await thumbs.nth(1).click()
  await expect.poll(async () => (await title())!.y).toBeGreaterThan(before.y + 10)
  // one undo puts it back
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(async () => Math.round((await title())!.y)).toBe(Math.round(before.y))
})

test("slide master view of a template deck shows the template's own design", async ({ page }) => {
  test.setTimeout(120_000)
  const frame = await editor(page, 'slides')
  const thumbs = frame.locator('[data-slide-rail] [data-page-thumb]')
  // a template deck: Nderuva Judo, whose titles are set in Bangers
  await frame.getByRole('button', { name: 'Templates', exact: true }).first().click()
  const search = frame.getByPlaceholder('Search templates')
  await expect(search).toBeVisible()
  await search.fill('Nderuva Judo')
  const tile = frame.locator('button').filter({ hasText: 'Nderuva Judo' }).first()
  await expect(tile).toBeVisible({ timeout: 15_000 })
  await tile.click()
  const apply = frame.getByRole('button', { name: /Apply to every slide/ })
  if (await apply.isVisible().catch(() => false)) await apply.click()
  await expect(thumbs).toHaveCount(7, { timeout: 15_000 })
  // thumbnails draw lazily: compare the drawn one, not its placeholder
  const first = await drawnThumb(thumbs.nth(0))

  await frame.locator('[data-slide-master-toggle]').click()
  await expect(frame.locator('[data-master-view]')).toBeVisible()
  // a layout per page role of the template, named as PowerPoint names them
  for (const name of ['Title Slide', 'Title and Content', 'Timeline', 'Closing'])
    await expect(frame.locator(`[data-slide-rail] [data-page-thumb][title="${name}"]`)).toHaveCount(
      1,
    )
  await frame.locator('[data-slide-rail] [data-page-thumb][title="Title Slide"]').click()
  const title = frame.locator(`${canvas} [data-el-type="text"]`, { hasText: 'Click to add title' })
  await expect(title).toHaveCount(1)
  const font = await title.evaluate((el) => {
    const leaf = [...el.querySelectorAll('*')].find(
      (n) => n.children.length === 0 && n.textContent?.includes('Click to add title'),
    )
    return getComputedStyle(leaf ?? el).fontFamily
  })
  expect(font).toContain('Bangers')

  // closing without an edit leaves the slides as they were
  await frame.locator('[data-close-master-view]').click()
  await expect(frame.locator('[data-master-view]')).toHaveCount(0)
  await expect(thumbs).toHaveCount(7)
  // the rail mounts the slides' thumbnails again: compare once the first is drawn again
  expect(await drawnThumb(thumbs.nth(0))).toBe(first)
})
