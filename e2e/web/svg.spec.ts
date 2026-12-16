// SPDX-License-Identifier: Apache-2.0
// The SVG editor in the shell (docs/spec/svg-editor.md, Shell): a new drawing from Home,
// opening, editing and saving a .svg, live language and theme, and the editor choice
// (Code & Text by default, then SVG and Picture).
import { existsSync, readFileSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test, type Locator, type Page } from '@playwright/test'
import {
  dropFile,
  editor,
  fallbackFileApis,
  featureSvg,
  featureSvgOff,
  fileMenuItem,
  openFile,
  saveDownload,
} from './helpers'

test.skip(!featureSvg, featureSvgOff)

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

test('Home shows the SVG Vector card and it creates a blank drawing', async ({ page }) => {
  await page.goto('/')
  const card = page.locator('.create-card[data-kind="svg"]')
  // the editor is called SVG Vector (owner decision, 2026-11-14)
  await expect(card.locator('.card-title')).toHaveText('SVG Vector')
  await expect(page.locator('.create-surface:has(> .create-card.svg)')).toContainText(
    'Vector drawings, icons and animations',
  )
  await expect(card).toHaveAttribute('href', '#/new/svg')
  await expect(page.locator('.card-formats.svg[data-formats="opens"]')).toContainText('.svg')
  // right after Image (the card order, shell.md)
  const ids = await page
    .locator('.create-card')
    .evaluateAll((cards) => cards.map((c) => (c as HTMLElement).dataset.kind))
  expect(ids.slice(ids.indexOf('image'), ids.indexOf('image') + 2)).toEqual(['image', 'svg'])
  await page.locator('.create-card.svg').click()
  const svg = await editor(page, 'svg')
  // a blank 800 × 600 artboard (svg-editor.md, Shell)
  await expect(svg.getByRole('img', { name: '800 by 600 artboard' })).toBeVisible()
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('Untitled')
  await expect(page.locator('.tab[aria-selected="true"] .file-tile')).toHaveClass(/\bsvg\b/)
})

test('svg opens, edits and saves', async ({ page }, testInfo) => {
  // the SVG editor is the default for .svg (svg-editor.md, Shell)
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
  // the editor's project model rides along in a GladOffice namespace, laid out for git
  // the model's JSON starts with its format and schema (docs/format/README.md)
  expect(saved).toMatch(
    /\n {2}<metadata>\n {4}<gladoffice:svg [^>]*>\n\{\n {2}"format": "glad-svg",\n {2}"schema": 1,/,
  )
  expect(saved.endsWith('</svg>\n')).toBe(true)
  await expect(page.locator('.tab.is-dirty')).toHaveCount(0)
})

test('File › Import Lottie… opens a Lottie with a null parent, a precomposition, a matte, a solid and text as a new drawing', async ({
  page,
}) => {
  // docs/spec/svg-editor.md, Lottie import (the corpus file of the unit tests)
  await page.goto('/')
  await page.locator('.create-card.svg').click()
  await editor(page, 'svg')
  const chooser = page.waitForEvent('filechooser')
  await fileMenuItem(page, /^Import Lottie…/)
  await (
    await chooser
  ).setFiles(join(__dirname, '../../apps/svg/src/io/__fixtures__/lottie/composite.json'))
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('composite')
  const svg = await editor(page, 'svg')
  // it opens in Animate: the timeline lists the layers; the null layer's transform wraps
  // each of its two children (a text layer and a precomposition holding a matte)
  const names = svg.locator('.timeline-layer-name')
  await expect(names.filter({ hasText: /^Controller$/ })).toHaveCount(2)
  for (const name of ['Caption', 'Badge'])
    await expect(names.filter({ hasText: new RegExp(`^${name}$`) })).toHaveCount(1)
  await expect(svg.getByRole('img', { name: '200 by 200 artboard' })).toBeVisible()
})

test('SVG zoom: the zoom group at the bottom right, Ctrl+wheel and the keys, never the page', async ({
  page,
}) => {
  // svg-editor.md, Zoom (owner request, 2026-11-20)
  await page.goto('/')
  await page.locator('.create-card.svg').click()
  const svg = await editor(page, 'svg')
  // the device's own scale (Desktop Safari's is 2); a page zoom would change it
  const dpr = await page.evaluate(() => window.devicePixelRatio)
  const group = svg.locator('.zoom-controls [data-zoom-group]')
  // the zoom controls after the view tools (Hand and Zoom, svg-view-tools.spec.ts)
  const controls = group.locator('button:not(.view-tool), [role="slider"]')
  await expect(controls).toHaveCount(6)
  const labels = await controls.evaluateAll((all) => all.map((c) => c.getAttribute('aria-label')))
  expect(labels).toEqual([
    'Zoom out',
    'Zoom',
    'Zoom in',
    expect.stringMatching(/^Zoom level \d+%$/),
    'Fit width',
    'Fit width & height',
  ])
  const percent = group.locator('[data-zoom-percent]')
  const value = async () => parseInt((await percent.textContent()) ?? '', 10)
  // the keys, focus on the canvas, by key code: Ctrl+Alt+1 is 100 %, Ctrl+= one step in
  await svg.getByRole('img', { name: /artboard/ }).click()
  await page.keyboard.press('Control+Alt+Digit1')
  await expect(percent).toHaveText('100%')
  await page.keyboard.press('Control+Equal')
  await expect(percent).toHaveText('125%')
  await page.keyboard.press('Control+Minus')
  await expect(percent).toHaveText('100%')
  // Ctrl+wheel over the canvas zooms it
  const box = (await svg.locator('.canvas-viewport').boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.keyboard.down('Control')
  await page.mouse.wheel(0, -100)
  await page.keyboard.up('Control')
  await expect.poll(value).toBeGreaterThan(100)
  // the two fits, and the slider's centre is 100 %
  await group.getByRole('button', { name: 'Fit width & height' }).click()
  const page100 = await value()
  await group.getByRole('button', { name: 'Fit width', exact: true }).click()
  expect(await value()).toBeGreaterThanOrEqual(page100)
  const slider = (await group.getByRole('slider').boundingBox())!
  await page.mouse.click(slider.x + slider.width / 2, slider.y + slider.height / 2)
  await expect(percent).toHaveText('100%')
  // the page itself never zoomed
  expect(await page.evaluate(() => window.devicePixelRatio)).toBe(dpr)
  // a phone: no slider
  await page.setViewportSize({ width: 600, height: 800 })
  await expect(group.getByRole('slider')).toBeHidden()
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

test('an SVG opens in the SVG Vector editor and Open with offers Code & Text and Image', async ({
  page,
}) => {
  await page.goto('/')
  await dropFile(page, 'logo.svg', drawing, 'image/svg+xml')
  // the SVG editor is the default on beta (svg-editor.md, Shell), with no strip above the tab
  const svg = await editor(page, 'svg')
  await expect(svg.getByRole('img', { name: /artboard/ })).toBeVisible()
  await expect(page.locator('[data-editor-strip]')).toHaveCount(0)
  await svg.locator('.gladoffice-file-menu-trigger').click()
  await svg.getByRole('menuitem', { name: 'Open with' }).click()
  // accessible names, not raw text: the items also render a check mark (aria-hidden)
  const choices = svg.getByRole('menuitemcheckbox')
  await expect(choices).toHaveCount(3)
  for (const [index, name] of ['SVG Vector', 'Code & Text', 'Image'].entries()) {
    await expect(choices.nth(index)).toHaveAccessibleName(name)
  }
  await expect(choices.nth(0)).toHaveAttribute('aria-checked', 'true')
  await expect(choices.nth(1)).toHaveAttribute('aria-checked', 'false')
  await svg.getByRole('menuitemcheckbox', { name: 'Code & Text', exact: true }).click()
  await editor(page, 'code')
  await expect(page.locator('.tab')).toHaveCount(1)
  expect(await page.evaluate(() => localStorage.getItem('gladoffice.shell.openWith:svg'))).toBe(
    'code',
  )
  // Home's recent files offer the three editors too
  await page.getByRole('button', { name: 'GladOffice home' }).click()
  const file = page.locator('.recent-file', { hasText: 'logo.svg' })
  await file.click({ button: 'right' })
  await expect(page.getByRole('menu', { name: 'logo.svg' }).getByRole('menuitem')).toHaveText([
    'Open with SVG Vector',
    'Open with Code & Text',
    'Open with Image',
  ])
})

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true })

  test('on a phone the canvas keeps the width and the inspector opens under it', async ({
    page,
  }) => {
    // svg-editor.md, Look: Phone layout
    await page.goto('/#/new/svg')
    const svg = await editor(page, 'svg')
    const canvas = svg.locator('.canvas-stage')
    const inspector = svg.getByRole('complementary', { name: 'Inspector' })
    const toggle = inspector.getByRole('button', { name: 'Inspector' })
    // closed at first: the canvas takes the width beside the tool rail
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await expect(inspector.getByRole('tab', { name: 'Properties' })).toBeHidden()
    expect((await canvas.boundingBox())!.width).toBeGreaterThan(300)
    // Export stays in sight
    const exportBox = (await svg.locator('.export-button').boundingBox())!
    expect(exportBox.x + exportBox.width).toBeLessThanOrEqual(390)

    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-expanded', 'true')
    await expect(inspector.getByRole('tab', { name: 'Properties' })).toBeVisible()
    const canvasBox = (await canvas.boundingBox())!
    expect(canvasBox.width).toBeGreaterThan(300)
    expect((await inspector.boundingBox())!.y).toBeGreaterThanOrEqual(
      canvasBox.y + canvasBox.height - 1,
    )

    // no sideways scroll after a drag
    await drawWith(page, svg, 'Rectangle')
    const root = svg.locator('.gladoffice-svg')
    expect(await root.evaluate((node) => node.scrollLeft)).toBe(0)
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      ),
    ).toBe(true)

    // the timeline fits under the canvas in Animate
    await svg.locator('[data-command="svg.mode.animate"]').click()
    const timeline = (await svg.getByRole('region', { name: 'Timeline' }).boundingBox())!
    expect(timeline.x + timeline.width).toBeLessThanOrEqual(390)
    expect(timeline.y).toBeGreaterThanOrEqual(canvasBox.y)
  })
})

/** the SVG assets the build serves (docs/spec/svg-editor.md, SVG assets) */
const samples = (
  JSON.parse(readFileSync(join(__dirname, '../../apps/svg/samples/samples.json'), 'utf8')) as {
    samples: { id: string; name: string }[]
  }
).samples
/** the library pack's assets follow the samples (svg-asset-library.md, 14); none without the pack */
const LIBRARY_INDEX = join(__dirname, '../../apps/svg/library/index.json')
const libraryCount = existsSync(LIBRARY_INDEX)
  ? (JSON.parse(readFileSync(LIBRARY_INDEX, 'utf8')) as { assets: unknown[] }).assets.length
  : 0

test('File › New from asset in the SVG Vector editor applies an asset in the blank SVG tab', async ({
  page,
}) => {
  test.skip(!samples.length, 'no assets in apps/svg/samples/samples.json yet')
  await page.goto('/')
  await page.locator('.create-card.svg').click()
  const svg = await editor(page, 'svg')
  await svg.locator('.gladoffice-file-menu-trigger').click()
  // the SVG assets are not templates: New from asset…, never the gallery
  await expect(svg.getByRole('menuitem', { name: /^New from template/ })).toHaveCount(0)
  await svg.getByRole('menuitem', { name: /^New from asset/ }).click()
  // the shell's shared library dialog at the SVG asset library's address (libraries.md, 1)
  const dialog = page.getByRole('dialog', { name: 'SVG asset library' })
  await expect(dialog).toHaveAttribute('data-library', 'svg-assets')
  const tiles = dialog.locator('[data-svg-asset]')
  // the grid shows a page at a time; the status line counts them all
  await expect(dialog.locator('[data-svg-assets-status]')).toContainText(
    `${(samples.length + libraryCount).toLocaleString('en')} `,
  )
  // a tile shows the asset's thumbnail
  await expect(tiles.first().locator('img')).toHaveJSProperty('complete', true)
  await tiles.first().click()
  await editor(page, 'svg')
  await expect(dialog).toBeHidden()
  // the blank SVG tab is empty, so the asset is applied in it: the tab stays where it is, now
  // the asset's document (libraries.md, 3); from a tab with content it would ask Overwrite / New
  await expect(page.locator('.tab .file-tile.svg')).toHaveCount(1)
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText(samples[0]!.name)
})
