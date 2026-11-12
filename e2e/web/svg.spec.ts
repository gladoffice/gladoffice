// SPDX-License-Identifier: Apache-2.0
// The SVG editor in the shell (docs/spec/svg-editor.md, Shell): a new drawing from Home,
// opening, editing and saving a .svg, live language and theme, and the editor choice
// (Code & Text by default, then SVG and Picture).
import { writeFile } from 'node:fs/promises'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { dropFile, editor, fallbackFileApis, openFile, saveDownload } from './helpers'

test.setTimeout(120_000)

const drawing = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="160" viewBox="0 0 240 160">\n' +
    '  <circle cx="60" cy="60" r="30" fill="#3276cd"/>\n' +
    '</svg>\n',
)

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

async function chooseLanguage(page: Page, name: string): Promise<void> {
  await page.locator('#language-button').click()
  await page.getByRole('menuitemradio', { name, exact: true }).click()
}

/** drags a shape with the named tool across the middle of the artboard */
async function drawWith(page: Page, root: Locator, tool: string): Promise<void> {
  await root.getByRole('button', { name: tool, exact: true }).click()
  const artboard = root.getByRole('img', { name: /artboard/ })
  const box = (await artboard.boundingBox())!
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.3)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.7, { steps: 8 })
  await page.mouse.up()
}

test('Home shows the SVG card and it creates a blank drawing', async ({ page }) => {
  await page.goto('/')
  const card = page.locator('.create-card[data-kind="svg"]')
  await expect(card).toContainText('SVG')
  await expect(card).toContainText('Vector drawings and animations')
  await expect(page.locator('.card-formats.svg[data-formats="opensAndSaves"]')).toContainText(
    '.svg',
  )
  // after Picture, before Audio
  const ids = await page
    .locator('.create-card')
    .evaluateAll((cards) => cards.map((c) => (c as HTMLElement).dataset.kind))
  expect(ids.slice(ids.indexOf('picture'), ids.indexOf('picture') + 3)).toEqual([
    'picture',
    'svg',
    'audio',
  ])
  await page.getByRole('link', { name: 'New SVG', exact: true }).click()
  const svg = await editor(page, 'svg')
  // a blank 800 × 600 artboard (svg-editor.md, Shell)
  await expect(svg.getByRole('img', { name: '800 by 600 artboard' })).toBeVisible()
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('Untitled')
  await expect(page.locator('.tab[aria-selected="true"] .file-tile')).toHaveClass(/\bsvg\b/)
})

test('svg opens, edits and saves', async ({ page }, testInfo) => {
  // the SVG editor was chosen for .svg before (File › Open with remembers it)
  await page.addInitScript(() => localStorage.setItem('gladoffice-svg-editor', 'svg'))
  await page.goto('/')
  const path = testInfo.outputPath('drawing.svg')
  await writeFile(path, drawing)
  await openFile(page, path)
  const svg = await editor(page, 'svg')
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('drawing')
  await drawWith(page, svg, 'Rectangle')
  await expect(page.locator('.tab.is-dirty')).toHaveCount(1)
  const saved = (await saveDownload(page, testInfo, 'drawn.svg')).bytes.toString('utf8')
  expect(saved).toContain('<circle')
  expect(saved).toContain('<rect')
  // the editor's project model rides along in a GladOffice namespace
  expect(saved).toMatch(/<metadata><gladoffice:svg /)
  await expect(page.locator('.tab.is-dirty')).toHaveCount(0)
})

test('SVG editor follows language and theme live', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' })
  await page.goto('/#/new/svg')
  const svg = await editor(page, 'svg')
  const tools = svg.getByRole('complementary', { name: 'Drawing tools' })
  await expect(tools).toBeVisible()
  const light = await tools.evaluate((node) => getComputedStyle(node).backgroundColor)
  await page.locator('#theme-button').click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect
    .poll(() => tools.evaluate((node) => getComputedStyle(node).backgroundColor))
    .not.toBe(light)
  await chooseLanguage(page, 'Français')
  await expect(svg.locator('.gladoffice-file-menu-trigger')).toHaveText('Fichier')
  await expect(svg.getByRole('complementary', { name: 'Outils de dessin' })).toBeVisible()
  // the tab is the same one: no reload
  await expect(page.locator('.tab')).toHaveCount(1)
})

test('an SVG opens in the SVG editor from Open with', async ({ page }) => {
  await page.goto('/')
  await dropFile(page, 'logo.svg', drawing, 'image/svg+xml')
  // Code & Text is the default (svg-editor.md, Shell), with no strip above the tab
  const code = await editor(page, 'code')
  await expect(page.locator('[data-editor-strip]')).toHaveCount(0)
  await code.locator('.gladoffice-file-menu-trigger').click()
  await code.getByRole('menuitem', { name: 'Open with' }).click()
  // accessible names, not raw text: the items also render a check mark (aria-hidden)
  const choices = code.getByRole('menuitemcheckbox')
  await expect(choices).toHaveCount(3)
  for (const [index, name] of ['Code & Text', 'SVG', 'Picture'].entries()) {
    await expect(choices.nth(index)).toHaveAccessibleName(name)
  }
  await expect(choices.nth(0)).toHaveAttribute('aria-checked', 'true')
  await expect(choices.nth(1)).toHaveAttribute('aria-checked', 'false')
  await code.getByRole('menuitemcheckbox', { name: 'SVG', exact: true }).click()
  const svg = await editor(page, 'svg')
  await expect(page.locator('.tab')).toHaveCount(1)
  await expect(svg.getByRole('img', { name: /artboard/ })).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('gladoffice-svg-editor'))).toBe('svg')
  // Home's recent files offer the three editors too
  await page.getByRole('button', { name: 'GladOffice home' }).click()
  const file = page.locator('.recent-file', { hasText: 'logo.svg' })
  await file.click({ button: 'right' })
  await expect(page.getByRole('menu', { name: 'logo.svg' }).getByRole('menuitem')).toHaveText([
    'Open with Code & Text',
    'Open with SVG',
    'Open with Picture',
  ])
})
