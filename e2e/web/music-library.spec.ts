// SPDX-License-Identifier: Apache-2.0
// The music library (docs/spec/music-library.md): search, filters, preview and Open, from
// Home and from the music editor's File menu.
import { expect, test, type Page } from '@playwright/test'
import { editor, fileMenuItem } from './helpers'
import { tabKey } from './helpers/keyboard'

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
  await page.goto('/')
})

const starts = (page: Page) =>
  page.evaluate(() => (window as unknown as { __previewStarts: number[] }).__previewStarts)

test('the music library sorts by popularity and keyboard choices on desktop and phone', async ({
  page,
}) => {
  await page
    .locator('.create-slot:has(.create-card.music)')
    .getByRole('link', { name: /pieces$/ })
    .click()
  const library = page.locator('dialog.music-library')
  const names = library.locator('.ml-rows > li .ml-name-text')
  const sort = library.locator('[data-facet-button="sort"]')
  await expect(names.first()).toHaveText('Für Elise, WoO 59')
  await expect(sort).toContainText('Popularity')
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 })
    await library.getByRole('searchbox').fill('Chopin')
    await sort.focus()
    await page.keyboard.press('Enter')
    const tempo = library.locator('.ml-popover').getByRole('link', { name: 'Tempo', exact: true })
    // Tab through the same controls a keyboard user encounters.
    for (
      let step = 0;
      step < 6 && !(await tempo.evaluate((el) => el === document.activeElement));
      step++
    )
      await page.keyboard.press(tabKey(page))
    await expect(tempo).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(sort).toBeFocused()
    const bpms = (await library.locator('.ml-rows > li').allTextContents()).length
    expect(bpms).toBeGreaterThan(10)
    const values = await library
      .locator('.ml-rows > li .ml-col-num[title]')
      .evaluateAll((cells) => cells.map((cell) => Number(cell.textContent)))
    expect(values).toEqual([...values].sort((a, b) => a - b))
    await sort.click()
    await page.keyboard.press('Escape')
    await expect(sort).toBeFocused()
    await expect(library).toBeVisible()
    await sort.click()
    await library
      .locator('.ml-popover')
      .getByRole('link', { name: 'Popularity', exact: true })
      .click()
    await library.getByRole('searchbox').fill('')
    await expect(names.first()).toHaveText('Für Elise, WoO 59')
  }
  await sort.click()
  await library.locator('.ml-popover').getByRole('link', { name: 'Default', exact: true }).click()
  // the catalogue's order: Classical masterpieces first, by period, then by name
  await expect(library.locator('.ml-rows > li .ml-col-style').first()).toHaveText(
    'Baroque (c. 1600–1750)',
  )
  const [first, second] = await names.allTextContents()
  expect(first!.localeCompare(second!, 'en')).toBeLessThanOrEqual(0)
  await page.setViewportSize({ width: 1280, height: 900 })
  await sort.click()
  await library.locator('.ml-popover').getByRole('link', { name: 'Length', exact: true }).click()
  const lengths = await library.locator('.ml-rows > li .ml-col-num:not([title])').allTextContents()
  const seconds = lengths.map((value) => {
    const [m, s] = value.split(':').map(Number)
    return m! * 60 + s!
  })
  expect(seconds).toEqual([...seconds].sort((a, b) => a - b))
})

test('Classical masterpieces filters every period and opens a ready-encoded score', async ({
  page,
}) => {
  const badge = page.locator('.create-slot:has(.create-card.music) .card-templates')
  await expect(badge).toHaveText(/^[\d,]+ pieces$/)
  await page
    .locator('.create-slot:has(.create-card.music)')
    .getByRole('link', { name: /pieces$/ })
    .click()
  const library = page.locator('dialog.music-library')
  const nav = library.locator('nav')
  const count = library.locator('.ml-count')
  // "N of M pieces": M counts the whole library, the video scores' shard too
  await expect(count).toHaveText(/^[\d,]+ of [\d,]+ pieces$/)
  const total = (await count.textContent())!.split(' of ')[1]!.replace(/ pieces$/, '')
  // each link names its count; the list shows as many (the library grows, so read, not fixed)
  const linkCount = async (name: RegExp) =>
    (await nav.getByRole('link', { name }).textContent())!.match(/([\d,]+)\s*$/)![1]!
  const classical = await linkCount(/^Classical masterpieces/)
  await nav.getByRole('link', { name: /^Classical masterpieces/ }).click()
  await expect(count).toHaveText(`${classical} of ${total} pieces`)
  for (const name of [
    'Baroque (c. 1600–1750)',
    'Classical era (c. 1750–1820)',
    'Romantic (c. 1820–1910)',
    'Early 20th century',
    'Folk and traditional',
  ]) {
    const link = new RegExp(`^${name.replace(/[()]/g, '\\$&')} [\\d,]+$`)
    const pieces = await linkCount(link)
    await nav.getByRole('link', { name: link }).click()
    await expect(count).toHaveText(`${pieces} of ${total} pieces`)
    await expect(library.locator('.ml-rows > li .ml-col-style').first()).toHaveText(name)
  }
  await nav.getByRole('link', { name: /^Classical masterpieces/ }).click()
  await library.getByRole('searchbox', { name: 'Search music' }).fill('Ode to Joy')
  const row = library.locator('.ml-rows > li')
  await expect(row).toHaveCount(1)
  // the short name shows; the full one is the tooltip and what screen readers hear
  const author = row.locator('.ml-col-author')
  await expect(author.locator('[aria-hidden="true"]')).toHaveText('Beethoven')
  await expect(author).toHaveAttribute('title', 'Ludwig van Beethoven')
  await expect(author.locator('.ml-sr')).toHaveText('Ludwig van Beethoven')
  await row
    .getByRole('button', {
      name: 'Open a copy of Ode to Joy — Symphony No. 9, Op. 125, IV in the music editor',
    })
    .click()
  const music = await editor(page, 'music')
  await expect(music.locator('.music-title')).toHaveText('Ode to Joy — Symphony No. 9, Op. 125, IV')
  await expect(music.locator('.music-system-svg .vf-notehead').first()).toBeVisible()
})

test('the music library aligns every duration, BPM and author cell with its header in LTR and RTL', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page
    .locator('.create-slot:has(.create-card.music)')
    .getByRole('link', { name: /pieces$/ })
    .click()
  const library = page.locator('dialog.music-library')
  await library.locator('[data-facet-button=sort]').click()
  await library.locator('.ml-popover').getByRole('link', { name: 'Default', exact: true }).click()
  const rows = library.locator('.ml-rows > li')
  await expect(rows.first()).toBeVisible()
  // Firefox clamps a single wheel delta before the end of this long list.
  await rows.last().scrollIntoViewIfNeeded()
  await expect.poll(() => rows.count()).toBeGreaterThanOrEqual(120)
  for (const direction of ['ltr', 'rtl']) {
    await page.locator('html').evaluate((html, dir) => {
      html.setAttribute('dir', dir)
    }, direction)
    const geometry = await library.evaluate((dialog) => {
      const cells = (row: Element) =>
        [...row.querySelectorAll('.ml-col-num, .ml-col-author')].map((cell) => {
          const rect = cell.getBoundingClientRect()
          return { x: rect.x, width: rect.width }
        })
      const style = dialog.querySelector('.ml-rows > li .ml-col-style')!
      const text = document.createRange()
      text.selectNodeContents(style)
      return {
        header: cells(dialog.querySelector('.ml-head')!),
        rows: [...dialog.querySelectorAll('.ml-rows > li')].map(cells),
        pathWidth: text.getBoundingClientRect().width,
        styleWidth: style.getBoundingClientRect().width,
      }
    })
    expect(geometry.pathWidth).toBeLessThanOrEqual(geometry.styleWidth + 1)
    expect(geometry.header).toHaveLength(3)
    expect(geometry.header[0]!.x < geometry.header[1]!.x).toBe(direction === 'ltr')
    expect(geometry.header[1]!.x < geometry.header[2]!.x).toBe(direction === 'ltr')
    for (const [index, row] of geometry.rows.entries()) {
      for (const [column, cell] of row.entries()) {
        expect(
          Math.abs(cell.x - geometry.header[column]!.x),
          `${direction} row ${index}, column ${column}`,
        ).toBeLessThan(1)
        expect(Math.abs(cell.width - geometry.header[column]!.width)).toBeLessThan(1)
      }
    }
  }
})

test('the music library shows whole mood tags and counts the others', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/#/music-lib')
  const cells = page.locator('dialog.music-library .ml-rows .ml-col-moods')
  await expect(cells.first()).toBeVisible()
  // three moods do not fit every row at this width: some row counts one
  await expect(cells.locator('[data-more-moods]').first()).toHaveText(/^\+\d$/)
  const cut = await cells.evaluateAll((nodes) =>
    nodes
      .filter((cell) =>
        [cell, ...cell.children].some((node) => node.scrollWidth > node.clientWidth),
      )
      .map((cell) => cell.textContent),
  )
  expect(cut).toEqual([])
  // a narrow column keeps a tag it can show whole, without a count beside it
  await page.setViewportSize({ width: 1100, height: 800 })
  await expect(cells.locator('[data-more-moods]')).toHaveCount(0)
  const calm = cells.getByRole('link', { name: 'Calm', exact: true }).first()
  expect(await calm.evaluate((tag) => tag.scrollWidth - tag.clientWidth)).toBeLessThanOrEqual(0)
})

test('the music library searches, filters, previews and opens a piece', async ({ page }) => {
  test.setTimeout(180_000)
  const fetched: string[] = []
  page.on('request', (request) => {
    if (request.url().includes('/music/')) fetched.push(new URL(request.url()).pathname)
  })
  const badge = page.locator('.create-slot:has(.create-card.music) .card-templates')
  await expect(badge).toHaveText(/^[\d,]+ pieces$/)
  const homeTotal = (await badge.textContent())!.replace(/ pieces$/, '')
  await page
    .locator('.create-slot:has(.create-card.music)')
    .getByRole('link', { name: /pieces$/ })
    .click()
  const library = page.locator('dialog.music-library')
  await expect(library).toBeVisible()
  await expect(page).toHaveURL(/#\/music-lib$/)
  const count = library.locator('.ml-count')
  await expect(count).toHaveText(/^[\d,]+ of [\d,]+ pieces$/)
  // All music lists the main library (Home's count); "of" counts the video scores too
  const [total, whole] = (await count.textContent())!.replace(/ pieces$/, '').split(' of ')
  expect(homeTotal).toBe(total)
  // the catalogue only, until a search
  expect(fetched.some((path) => path.endsWith('/music/catalog.json'))).toBe(true)
  expect(fetched.some((path) => path.endsWith('/music/search.json'))).toBe(false)

  const rows = library.locator('.ml-rows > li')
  await library.locator('[data-facet-button=sort]').click()
  await library.locator('.ml-popover').getByRole('link', { name: 'Default', exact: true }).click()
  await expect(rows.first().locator('.ml-col-style')).toHaveText('Baroque (c. 1600–1750)')
  await expect(rows.nth(1).locator('.ml-col-style')).toHaveText('Baroque (c. 1600–1750)')
  const classicalLink = library
    .locator('nav')
    .getByRole('link', { name: /^Classical masterpieces/ })
  const classical = (await classicalLink.textContent())!.match(/([\d,]+)\s*$/)![1]!
  await classicalLink.click()
  await expect(rows).toHaveCount(60)
  await expect(count).toHaveText(`${classical} of ${whole} pieces`)
  await library
    .locator('nav')
    .getByRole('link', { name: /^All music/ })
    .click()
  await expect(rows.first().locator('.ml-col-style')).toHaveText('Baroque (c. 1600–1750)')
  await expect(rows.nth(1).locator('.ml-col-style')).toHaveText('Baroque (c. 1600–1750)')

  // a country word finds the music of that place
  await library.getByRole('searchbox', { name: 'Search music' }).fill('Irish')
  await expect(count).not.toHaveText(new RegExp(`^${total} of`))
  // the 20 pieces of Irish styles first, before any that only mention the word
  const styles = await rows.locator('.ml-col-style').allTextContents()
  expect(styles.length).toBeGreaterThanOrEqual(20)
  for (const style of styles.slice(0, 20))
    expect(['Irish folk', 'Celtic (Irish and Scottish)']).toContain(style)
  // the names answer at once, so the rows can be there before the request is seen
  await expect.poll(() => fetched.some((path) => path.endsWith('/music/search.json'))).toBe(true)
  const irish = Number((await count.textContent())!.split(' ')[0])

  // a filter chip narrows it; its chip removes it again
  await library.getByRole('button', { name: /^Mood/ }).click()
  await library.locator('.ml-popover .ml-chip').first().click()
  await page.keyboard.press('Escape')
  await expect(library).toBeVisible()
  await expect(count).not.toHaveText(new RegExp(`^${irish} of`))
  await library.getByRole('button', { name: /^Remove filter:/ }).click()
  await expect(count).toHaveText(new RegExp(`^${irish} of`))
  await library.getByRole('searchbox', { name: 'Search music' }).fill('')
  await library.getByRole('button', { name: 'Loops', exact: true }).click()
  await expect(rows.first().locator('.ml-loop')).toBeVisible()
  await library.getByRole('button', { name: 'Clear filters' }).click()
  await expect(count).toHaveText(new RegExp(`^${total} of`))

  // a style on the left, with its number of pieces (all on the first page of 60)
  const kpopLink = library.locator('nav').getByRole('link', { name: /^K-pop/ })
  const kpop = Number((await kpopLink.textContent())!.match(/(\d+)\s*$/)![1])
  await kpopLink.click()
  await expect(rows).toHaveCount(kpop)
  await expect(rows.locator('.ml-col-style').first()).toHaveText('K-pop')

  // ▶ plays; another row's ▶ switches to it
  const first = rows.nth(0)
  const second = rows.nth(1)
  const firstName = (await first.locator('.ml-name-text').textContent())!
  const secondName = (await second.locator('.ml-name-text').textContent())!
  await first.getByRole('button', { name: `Play ${firstName}` }).click()
  await expect(first.getByRole('button', { name: `Stop ${firstName}` })).toBeVisible({
    timeout: 30_000,
  })
  await expect.poll(async () => (await starts(page)).length, { timeout: 30_000 }).toBeGreaterThan(0)
  await second.getByRole('button', { name: `Play ${secondName}` }).click()
  await expect(second.getByRole('button', { name: `Stop ${secondName}` })).toBeVisible({
    timeout: 30_000,
  })
  await expect(first.getByRole('button', { name: `Play ${firstName}` })).toBeVisible()
  expect(fetched.filter((path) => path.includes('/music/pieces/')).length).toBe(2)
  // sound starts with a one-second chunk, and longer ones follow it back to back
  expect((await starts(page))[0]).toBeCloseTo(1, 1)
  await expect
    .poll(async () => (await starts(page)).reduce((sum, seconds) => sum + seconds, 0), {
      timeout: 30_000,
    })
    .toBeGreaterThan(14)

  // Open: a copy in a new music tab, and the library is gone
  await second
    .getByRole('button', { name: `Open a copy of ${secondName} in the music editor` })
    .click()
  await expect(library).toBeHidden()
  const music = await editor(page, 'music')
  await expect(music.locator('.music-title')).toHaveText(secondName)
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText(secondName)
})

test("the music library opens from the music editor's File menu", async ({ page }) => {
  await page.locator('.create-card.music').click()
  await editor(page, 'music')
  const address = new URL(page.url()).hash
  await fileMenuItem(page, /^Music library/)
  const library = page.locator('dialog.music-library')
  await expect(library).toBeVisible()
  // opened from the editor, the address names its tab (libraries.md, 1)
  await expect(page).toHaveURL(/#\/music-lib\?new=[\w-]+$/)
  await expect(library.locator('.ml-rows > li').first()).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(library).toBeHidden()
  await expect.poll(() => new URL(page.url()).hash).toBe(address)
  await expect(page.locator('.editor-page[data-editor-kind="music"]')).toBeVisible()
})

test('the music library filters, previews and opens re-orchestrated regional instruments', async ({
  page,
}) => {
  test.setTimeout(180_000)
  const modelFiles: string[] = []
  page.on('request', (request) => {
    if (request.url().includes('guzheng')) modelFiles.push(request.url())
  })
  await page
    .locator('.create-slot:has(.create-card.music)')
    .getByRole('link', { name: /pieces$/ })
    .click()
  const library = page.locator('dialog.music-library')
  await library.getByRole('button', { name: /^Instrument/ }).click()
  await library
    .locator('.ml-popover')
    .getByRole('button', { name: /^Guzheng/ })
    .click()
  await page.keyboard.press('Escape')
  const row = library.locator('.ml-rows > li').first()
  const name = (await row.locator('.ml-name-text').textContent())!
  await row.getByRole('button', { name: `Play ${name}` }).click()
  await expect.poll(async () => (await starts(page)).length, { timeout: 60_000 }).toBeGreaterThan(0)
  await expect.poll(() => modelFiles.length).toBeGreaterThan(0)
  await row.getByRole('button', { name: `Open a copy of ${name} in the music editor` }).click()
  const music = await editor(page, 'music')
  await expect(music.locator('.music-title')).toHaveText(name)
  await expect
    .poll(() =>
      music
        .locator('.music-track [role="combobox"]')
        .evaluateAll((triggers) => triggers.map((trigger) => trigger.getAttribute('value'))),
    )
    .toContain('guzheng')
})
