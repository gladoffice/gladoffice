// SPDX-License-Identifier: Apache-2.0
// Home's Music strip (docs/spec/shell.md, Home › Music): play a piece in place, open it.
import { expect, test } from '@playwright/test'
import { editor } from './helpers'

test.beforeEach(async ({ page }) => {
  // count the preview's sources as they start: the sound itself cannot be heard here
  await page.addInitScript(() => {
    const started: number[] = []
    Object.assign(window, { __previewStarts: started })
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (...args: Parameters<typeof start>) {
      started.push(this.buffer?.duration ?? 0)
      return start.apply(this, args)
    }
  })
})

test('Home music strip plays a piece in place and opens it in the Music editor', async ({
  page,
}) => {
  await page.goto('/')
  const section = page.locator('[data-home-section="music"]')
  await expect(section.getByRole('heading', { name: 'Music' })).toBeVisible()
  // right after Templates, before Recent files
  const order = await page
    .locator('[data-home-section]')
    .evaluateAll((sections) => sections.map((s) => s.getAttribute('data-home-section')))
  expect(order).toEqual(['templates', 'music', 'recent'])
  const items = section.locator('.home-music-item')
  await expect(items).toHaveCount(10)
  // one row: every item at the same height, the row scrolls instead of wrapping
  const tops = await items.evaluateAll((all) => all.map((item) => item.getBoundingClientRect().top))
  expect(new Set(tops).size).toBe(1)
  for (const width of await items.evaluateAll((all) => all.map((i) => i.clientWidth + 2)))
    expect(width).toBe(208)

  const first = items.first()
  const title = (await first.locator('.home-music-title').textContent())!
  const play = first.getByRole('button', { name: `Play ${title}` })
  await play.click()
  await expect(first.getByRole('button', { name: `Stop ${title}` })).toBeVisible()
  await expect(first.locator('.home-music-play')).toHaveAttribute('data-state', 'stop', {
    timeout: 30_000,
  })
  await expect
    .poll(() =>
      page.evaluate(() => (window as unknown as { __previewStarts: number[] }).__previewStarts),
    )
    .not.toHaveLength(0)
  // still on Home, nothing opened
  await expect(page.locator('.tab[aria-selected="true"]')).toHaveCount(0)
  await expect(page).toHaveURL(/#\/home$|\/$/)
  await first.locator('.home-music-play').click()
  await expect(first.getByRole('button', { name: `Play ${title}` })).toBeVisible()

  const link = first.getByRole('link')
  const href = (await link.getAttribute('href'))!
  expect(href).toMatch(/^#\/new\/music\?piece=classical-/)
  // anywhere on the item but Play opens it
  const box = (await first.boundingBox())!
  await page.mouse.click(box.x + box.width - 12, box.y + box.height - 8)
  const music = await editor(page, 'music')
  // in English the strip shows the stored name, which the copy is named after
  await expect(music.locator('.music-title')).toHaveText(title)
  await expect(music.locator('.music-system-svg .vf-notehead').first()).toBeVisible()
})

test('Home music heading opens the library to search or see all', async ({ page }) => {
  await page.goto('/')
  const heading = page.locator('[data-home-section="music"] .home-music-heading')
  const seeAll = heading.locator('[data-see-all]')
  await expect(seeAll).toHaveText(/^See all [\d,]+ pieces$/)
  // on the title row, at its end
  const title = (await heading.getByRole('heading', { name: 'Music' }).boundingBox())!
  const link = (await seeAll.boundingBox())!
  expect(Math.abs(link.y + link.height / 2 - (title.y + title.height / 2))).toBeLessThan(6)
  await heading.getByRole('link', { name: 'Search music' }).click()
  const library = page.locator('dialog[aria-labelledby="music-library-title"]')
  await expect(library).toBeVisible()
  await expect(page).toHaveURL(/#\/music-library$/)
  await expect(library.locator('input[type="search"]')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(library).toBeHidden()
  await seeAll.click()
  await expect(library).toBeVisible()
})
