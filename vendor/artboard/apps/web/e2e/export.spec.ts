import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { expect, type Page, test } from '@playwright/test'
import { unzipSync } from 'fflate'

/** open the first presentation template matching `q` in the editor */
async function openTemplate(page: Page, q: string, category = 'presentation') {
  await page.goto(`/#/templates/${category}?q=${q}`)
  const card = page.getByTestId('template-card').first()
  await expect(card.locator('img').first()).toBeVisible({ timeout: 30_000 })
  await card.click()
  await expect(page).toHaveURL(/#\/editor\//, { timeout: 30_000 })
  await expect(page.locator('.oab-viewport img').first()).toBeVisible({ timeout: 30_000 })
}

/** export with the dialog and return the downloaded file's path */
async function exportAs(page: Page, format: 'HTML' | 'SVG', as?: string) {
  await page.getByRole('button', { name: 'Export', exact: true }).first().click()
  await page.getByTitle(`Export as ${format}`).click()
  if (as) await page.getByRole('button', { name: as, exact: true }).click()
  const download = page.waitForEvent('download')
  await page.locator('.fixed').getByRole('button', { name: 'Export', exact: true }).click()
  return (await download).path()
}

function unzipTo(zipPath: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'oab-export-'))
  for (const [name, data] of Object.entries(unzipSync(readFileSync(zipPath)))) {
    mkdirSync(dirname(join(dir, name)), { recursive: true })
    writeFileSync(join(dir, name), data)
  }
  return dir
}

test('a presentation exports as a self-playing HTML deck', async ({ page }) => {
  test.setTimeout(120_000)
  await openTemplate(page, 'tidal')
  const dir = unzipTo(await exportAs(page, 'HTML'))
  expect(readFileSync(join(dir, 'README.md'), 'utf8')).toContain('## Pages')
  await page.goto(pathToFileURL(join(dir, 'index.html')).href)
  const current = page.locator('.oab-slide.is-current')
  await expect(current).toHaveAttribute('data-index', '0')
  await expect(current.locator('img').first()).toBeVisible()
  await page.keyboard.press('ArrowRight')
  await expect(current).toHaveAttribute('data-index', '1')
  await page.keyboard.press('ArrowLeft')
  await expect(current).toHaveAttribute('data-index', '0')
})

test('the same document exports as website pages', async ({ page }) => {
  test.setTimeout(120_000)
  await openTemplate(page, 'tidal')
  const dir = unzipTo(await exportAs(page, 'HTML', 'Website'))
  await page.goto(pathToFileURL(join(dir, 'index.html')).href)
  await expect(page.locator('.oab-frame [data-oab-page]')).toBeVisible()
  const box = await page.locator('.oab-frame').boundingBox()
  // scaled to the window width
  expect(Math.round(box?.width ?? 0)).toBe(page.viewportSize()?.width)
  await page.goto(pathToFileURL(join(dir, 'page-2.html')).href)
  await expect(page.locator('.oab-frame [data-oab-page]')).toBeVisible()
})

test('a website exports as linked pages: its navigation reaches the other files', async ({
  page,
}) => {
  test.setTimeout(120_000)
  await openTemplate(page, 'olive vine', 'website')
  const dir = unzipTo(await exportAs(page, 'HTML'))
  await page.goto(pathToFileURL(join(dir, 'index.html')).href)
  const nav = page.locator('a[href$=".html"]:not([href="index.html"])').first()
  const href = await nav.getAttribute('href')
  expect(href).toBeTruthy()
  // a button's shape and its label both link; the label is on top
  await page.locator(`a[href="${href}"]`).last().click()
  await expect(page).toHaveURL(new RegExp(`/${href}$`))
  await expect(page.locator('.oab-frame [data-oab-page]')).toBeVisible()
  // and back home through the shared nav
  await page.locator('a[href="index.html"]').last().click()
  await expect(page).toHaveURL(/\/index\.html$/)
})

test('a page exports as an SVG with real text', async ({ page }) => {
  test.setTimeout(120_000)
  await openTemplate(page, 'tidal')
  const svg = readFileSync(await exportAs(page, 'SVG'), 'utf8')
  expect(svg).toMatch(/^<svg /)
  expect(svg).toContain('<text')
  expect(svg).toContain('The tide came back')
})
