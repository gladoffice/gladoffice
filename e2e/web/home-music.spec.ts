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

test('Home music search submits from its inset button and Enter into the library', async ({
  page,
}) => {
  await page.goto('/')
  const heading = page.locator('[data-home-section="music"] .home-music-heading')
  const seeAll = heading.locator('[data-see-all]')
  await expect(seeAll).toHaveText(/^See all [\d,]+ pieces$/)
  const input = page.locator('#music-search')
  const search = page
    .locator('.music-search')
    .getByRole('button', { name: 'Search music', exact: true })
  // the template search's look: same field, sizes and inset button
  const template = page.locator('#template-search')
  for (const [mine, theirs] of [
    [input, template],
    [input.locator('..'), template.locator('..')],
    [search, page.locator('.template-search button')],
  ] as const) {
    const [a, b] = await Promise.all([mine.boundingBox(), theirs.boundingBox()])
    // Firefox lays out in 1/60 px units, so equal boxes can differ in the fifth decimal
    expect(a!.width).toBeCloseTo(b!.width, 2)
    expect(a!.height).toBeCloseTo(b!.height, 2)
    for (const property of ['border-bottom-width', 'font-size', 'cursor'])
      await expect(mine).toHaveCSS(
        property,
        await theirs.evaluate((e, p) => getComputedStyle(e).getPropertyValue(p), property),
      )
  }
  // on the title row, at its end
  const title = (await heading.getByRole('heading', { name: 'Music' }).boundingBox())!
  const link = (await seeAll.boundingBox())!
  expect(Math.abs(link.y + link.height / 2 - (title.y + title.height / 2))).toBeLessThan(6)
  const library = page.locator('dialog[aria-labelledby="music-library-title"]')
  const words = library.getByRole('searchbox', { name: 'Search music' })
  await input.fill('Ode to Joy')
  await search.click()
  await expect(library).toBeVisible()
  await expect(page).toHaveURL(/#\/music-lib\?q=Ode\+to\+Joy$/)
  await expect(words).toHaveValue('Ode to Joy')
  await library.getByRole('button', { name: 'Close', exact: true }).click()
  // closed once its address has left: WebKit fires the dialog's close event, which closes
  // the library in the shell, up to seconds after the dialog hides, and a search before that
  // finds the library still open (2026-12-20)
  const closed = async () => {
    await expect(library).toBeHidden()
    await expect(page).not.toHaveURL(/music-lib/)
  }
  await closed()
  await input.fill('Irish')
  await input.press('Enter')
  await expect(words).toHaveValue('Irish')
  await library.getByRole('button', { name: 'Close', exact: true }).click()
  await closed()
  await seeAll.click()
  await expect(library).toBeVisible()
  await expect(words).toHaveValue('')
})

test('Home searches take a row of their own on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  for (const lang of ['en', 'ru']) {
    await page.addInitScript((code) => localStorage.setItem('gladoffice.ui.language', code), lang)
    await page.goto('/')
    for (const name of ['templates', 'music']) {
      const section = page.locator(`section[data-home-section="${name}"]`)
      const link = section.locator('[data-see-all]')
      await expect(link).toHaveText(/\d/)
      const [field, seeAll] = await Promise.all([
        section.getByRole('searchbox').boundingBox(),
        link.boundingBox(),
      ])
      expect(field!.width, `${lang} ${name}`).toBeGreaterThan(300)
      expect(field!.x).toBeGreaterThanOrEqual(0)
      expect(field!.x + field!.width).toBeLessThanOrEqual(390)
      expect(seeAll!.y).toBeGreaterThanOrEqual(field!.y + field!.height)
      expect(seeAll!.x).toBeGreaterThanOrEqual(0)
      expect(seeAll!.x + seeAll!.width).toBeLessThanOrEqual(390)
    }
    // the section holds its rows, so its strip stays clear of the recent files under it
    const music = page.locator('section[data-home-section="music"]')
    await expect(music.locator('li').first()).toBeAttached()
    // (both heights are rounded on their own: a Mac's Firefox gives 1)
    expect(
      await music.evaluate((section) => section.scrollHeight - section.clientHeight),
    ).toBeLessThanOrEqual(1)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  }
})
