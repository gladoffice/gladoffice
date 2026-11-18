// SPDX-License-Identifier: Apache-2.0
// Batch convert's "Which formats are supported?" map (docs/spec/conversions.md, 10.8): the
// Knowledge site's conversion map, shared, tied to the converter.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test } from '@playwright/test'
import { unzipSync } from 'fflate'
import { repoRoot } from './helpers'

/** a few bytes are enough: the page lists files by their extension */
const file = (name: string) => ({
  name,
  mimeType: 'application/octet-stream',
  buffer: Buffer.from('x'),
})

async function openMap(page: import('@playwright/test').Page) {
  const details = page.locator('[data-convert-map]')
  await expect(details).not.toHaveAttribute('open')
  await details.locator('summary').click()
  const map = details.locator('.cmap')
  await expect(map).toBeVisible()
  return map
}
const chip = (map: import('@playwright/test').Locator, ext: string) =>
  map.locator(`.cmap-node[data-ext="${ext}"] button`)

test('the formats map expands and a format lights its targets', async ({ page }) => {
  await page.goto('/#/convert')
  const map = await openMap(page)
  await expect(map.locator('[data-convert-map-more]')).not.toHaveAttribute('open')
  await chip(map, 'docx').click()
  await expect(chip(map, 'docx')).toHaveAttribute('aria-pressed', 'true')
  await expect(map.locator('.cmap-node[data-ext="pdf"]')).toHaveClass(/is-to/)
  await expect(map.locator('.cmap-node[data-ext="xlsx"]')).not.toHaveClass(/is-to/)
  await expect(page.locator('[data-convert-map] [role="status"]')).toContainText(
    'DOCX converts to: ',
  )
  // one arrow to each lit target in another box, drawn (the More boxes are folded)
  const arrows = map.locator('.cmap-arrows path.a')
  expect(await arrows.count()).toBeGreaterThan(0)
  // PDF converts back to DOCX: a head at both ends
  expect(await map.locator('.cmap-arrows path.a[marker-start]').count()).toBeGreaterThan(0)
  // Escape clears; a click on empty space clears too
  await page.keyboard.press('Escape')
  await expect(map.locator('.is-src, .is-to')).toHaveCount(0)
  await expect(arrows).toHaveCount(0)
  await chip(map, 'png').focus()
  await page.keyboard.press('Enter')
  await expect(chip(map, 'png')).toHaveAttribute('aria-pressed', 'true')
  await map.locator('.cmap-box h3').first().click()
  await expect(map.locator('.is-src')).toHaveCount(0)
})

test('choosing a format opens More categories for its targets and reset folds it again', async ({
  page,
}) => {
  await page.goto('/#/convert')
  const map = await openMap(page)
  const more = map.locator('[data-convert-map-more]')
  await chip(map, 'docx').click()
  await expect(more).toHaveAttribute('open')
  await expect(chip(map, 'epub')).toBeVisible()
  await expect(map.locator('.cmap-node[data-ext="epub"]')).toHaveClass(/is-to/)
  // one arrow per target box but the chosen one, each at least 48 px long and never across
  // another box's chips
  const check = await map.evaluate((el) => {
    const area = el.getBoundingClientRect()
    const own = el.querySelector('.is-src')!.closest('.cmap-box')
    const boxes = new Set(
      [...el.querySelectorAll('.is-to')]
        .map((n) => n.closest('.cmap-box'))
        .filter((b) => b !== own),
    )
    const chips = [...el.querySelectorAll('.cmap-box')]
      .filter((b) => b !== own)
      .flatMap((b) => [...b.querySelectorAll('.cmap-node')].map((n) => n.getBoundingClientRect()))
    const paths = [...el.querySelectorAll<SVGPathElement>('.cmap-arrows path.a')]
    const crossings: string[] = []
    for (const p of paths)
      for (let at = 0; at <= p.getTotalLength(); at += 2) {
        const { x, y } = p.getPointAtLength(at)
        const [cx, cy] = [x + area.left, y + area.top]
        if (
          chips.some(
            (r) => cx > r.left + 1 && cx < r.right - 1 && cy > r.top + 1 && cy < r.bottom - 1,
          )
        )
          crossings.push(`${Math.round(cx)},${Math.round(cy)}`)
      }
    return { boxes: boxes.size, lengths: paths.map((p) => p.getTotalLength()), crossings }
  })
  expect(check.lengths.length).toBeGreaterThan(0)
  expect(check.lengths.length).toBeLessThanOrEqual(check.boxes)
  for (const length of check.lengths) expect(length).toBeGreaterThanOrEqual(48)
  expect(check.crossings).toEqual([])
  await page.keyboard.press('Escape')
  await expect(more).not.toHaveAttribute('open')
})

test('with no files, a highlighted target is chosen by click or Enter', async ({ page }) => {
  await page.goto('/#/convert')
  const map = await openMap(page)
  await chip(map, 'docx').click()
  await expect(map.locator('.cmap-node[data-ext="pdf"]')).toHaveClass(/is-to/)
  // a real click at the chip's centre reaches it (nothing lies over a highlighted target)
  await chip(map, 'pdf').click()
  await expect(chip(map, 'pdf')).toHaveAttribute('aria-pressed', 'true')
  await expect(chip(map, 'docx')).toHaveAttribute('aria-pressed', 'false')
  await expect(page.locator('[data-convert-map] [role="status"]')).toContainText(
    'PDF converts to: ',
  )
  // the keyboard: Tab reaches a highlighted target and Enter chooses it
  await chip(map, 'pdf').focus()
  let ext: string | undefined
  for (let step = 0; step < 80 && !ext; step++) {
    await page.keyboard.press('Tab')
    ext = await page.evaluate(
      () =>
        document.activeElement?.closest('.cmap-node.is-to')?.getAttribute('data-ext') ?? undefined,
    )
  }
  expect(ext).toBeTruthy()
  await page.keyboard.press('Enter')
  await expect(chip(map, ext!)).toHaveAttribute('aria-pressed', 'true')
  await expect(chip(map, 'pdf')).toHaveAttribute('aria-pressed', 'false')
})

test("a target click sets the converter's target", async ({ page }) => {
  await page.goto('/#/convert')
  await page.locator('[data-convert-input]').setInputFiles([file('a.docx'), file('b.png')])
  await expect(page.locator('[data-convert-files] li')).toHaveCount(2)
  const map = await openMap(page)
  // A format per type (two categories): DOCX → ODT sets the documents' menu
  await chip(map, 'docx').click()
  await chip(map, 'odt').click()
  await expect(page.locator('[data-convert-target="docs"]')).toHaveAttribute('data-value', 'odt')
  // One format for all: PNG → JPG sets the one menu
  await page.locator('[data-convert-mode="all"]').check()
  await chip(map, 'docx').click()
  await chip(map, 'png').click()
  await chip(map, 'jpg').click()
  await expect(page.locator('[data-convert-all-target]')).toHaveAttribute('data-value', 'jpg')
})

test('a target chosen on the map is the format the converted file is written in', async ({
  page,
}) => {
  test.setTimeout(300_000)
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showSaveFilePicker', { value: undefined, configurable: true })
  })
  await page.goto('/#/convert')
  await page.locator('[data-convert-input]').setInputFiles([
    {
      name: 'matrix.docx',
      mimeType: '',
      buffer: readFileSync(resolve(repoRoot, 'e2e/fixtures/conversion-matrix/matrix.docx')),
    },
  ])
  await expect(page.locator('[data-convert-files] li')).toHaveCount(1)
  const map = await openMap(page)
  await chip(map, 'docx').click()
  await chip(map, 'odt').click()
  // the file's row names the format the map chose, and Convert writes it
  await expect(page.locator('[data-convert-files] li')).toContainText('(.odt)')
  const download = page.waitForEvent('download', { timeout: 240_000 })
  await page.locator('[data-convert-run]').click()
  const file = await download
  expect(file.suggestedFilename()).toBe('matrix.odt')
  const entries = unzipSync(new Uint8Array(readFileSync((await file.path())!)))
  expect(Buffer.from(entries.mimetype!).toString()).toBe('application/vnd.oasis.opendocument.text')
  const content = Buffer.from(entries['content.xml']!).toString('utf8')
  expect(content).toContain('Conversion Matrix')
  expect(content).toContain('Text on the second page.')
})

test("the map shows only the added files' formats", async ({ page }) => {
  await page.goto('/#/convert')
  const map = await openMap(page)
  await expect(chip(map, 'xlsx')).toBeVisible()
  await page.locator('[data-convert-input]').setInputFiles([file('a.mp3')])
  await expect(page.locator('[data-convert-files] li')).toHaveCount(1)
  await expect(map.locator('.cmap-node[data-ext="xlsx"]')).toHaveCount(0)
  // every box shows once files are listed: no More categories
  await expect(map.locator('[data-convert-map-more]')).toHaveCount(0)
  await expect(chip(map, 'mp3')).toBeVisible()
  await expect(chip(map, 'wav')).toBeVisible()
})

test('on a phone the map lists the targets instead of arrows', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 })
  await page.goto('/#/convert')
  const map = await openMap(page)
  await chip(map, 'docx').click()
  await expect(map.locator('.cmap-arrows path.a')).toHaveCount(0)
  const list = page.locator('[data-convert-map-list]')
  await expect(list).toBeVisible()
  // with no files listed there is no converter target to set: a listed target is chosen like
  // its chip
  await expect(list.getByRole('button', { name: '.pdf', exact: true })).toBeVisible()
  await list.getByRole('button', { name: '.pdf', exact: true }).click()
  await expect(chip(map, 'pdf')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('[data-convert-map] [role="status"]')).toContainText(
    'PDF converts to: ',
  )
  const width = await page.evaluate(() => document.documentElement.scrollWidth)
  expect(width).toBeLessThanOrEqual(375)
})
