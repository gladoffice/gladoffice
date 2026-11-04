// SPDX-License-Identifier: Apache-2.0
// Semantic boxes and links (docs/spec/editors.md, Website & App design, Semantic boxes and
// links): the editor keeps a layout frame, its ground and its label; the HTML export writes
// the button as one link that carries the ground's colour and the label, with no SVG.
import { readFile } from 'node:fs/promises'
import { strFromU8, unzipSync } from 'fflate'
import { expect, test } from '@playwright/test'
import { editor, fallbackFileApis } from './helpers'

const TEMPLATE = 'website-dakar-cour-commune-g12477'
/** the hero's call to action (the template opens in the interface's language) */
const LABEL = /Explore the spaces|Découvrir les espaces/
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control'

test.use({ viewport: { width: 1600, height: 1000 } })

test("editing a button's label and ground colour exports one link that carries both, with no SVG", async ({
  page,
}, testInfo) => {
  test.setTimeout(180_000)
  await fallbackFileApis(page)
  await page.goto(`/new?template=${TEMPLATE}`)
  const frame = await editor(page, 'design')
  const text = frame
    .locator('.artboard-page-shell [data-el-type="text"]')
    .filter({ hasText: LABEL })
    .first()
  await expect(text).toBeVisible({ timeout: 30_000 })
  // the same text once its words change
  const id = await text.getAttribute('data-el-id')
  const label = frame.locator(`.artboard-page-shell [data-el-id="${id}"]`).first()

  // the label, edited in place (Ctrl/⌘+double-click edits a text at any depth)
  await label.dblclick({ modifiers: [MOD] })
  const box = frame.locator('[contenteditable="true"]').first()
  await expect(box).toBeVisible()
  await page.keyboard.press(`${MOD}+a`)
  await page.keyboard.type('See every space')
  await page.keyboard.press('Escape')

  // the button: the label's layout frame, whose ground's fill is edited through the frame
  await label.click({ modifiers: [MOD] })
  await page.keyboard.press('Shift+Enter')
  await expect(frame.locator('[data-selection-kind]')).toHaveText('Layout frame')
  await frame.locator('[data-frame-background]').getByRole('button', { name: 'Fill color' }).click()
  const hex = frame.locator('input[spellcheck="false"]').last()
  await hex.fill('#8a1c2b')
  await page.keyboard.press('Escape')

  // File › Export design › HTML
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: /^Export design/ }).click()
  const dialog = frame.getByRole('dialog', { name: 'Export' })
  await dialog.getByTitle('Export as HTML').click()
  await dialog.getByRole('button', { name: 'Website folder (.zip)' }).click()
  const next = page.waitForEvent('download')
  await dialog.getByRole('button', { name: 'Export', exact: true }).click()
  const download = await next
  const path = testInfo.outputPath(download.suggestedFilename())
  await download.saveAs(path)
  const files = unzipSync(new Uint8Array(await readFile(path)))
  const html = strFromU8(files['index.html']!)

  // the exported page in light colours: the button is one link with the colour and the label
  const shown = await page.context().newPage()
  await shown.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })
  await shown.setContent(html, { waitUntil: 'load' })
  const button = shown.locator('.artboard-scale a[data-el-type="group"]', { hasText: 'See every space' }).first()
  await expect(button).toBeVisible()
  expect(await button.evaluate((a) => getComputedStyle(a).backgroundColor)).toBe('rgb(138, 28, 43)')
  expect(await button.locator('svg').count()).toBe(0)
  expect(await button.locator('a[href], [href]').count()).toBe(0)
  expect(await button.getAttribute('href')).toMatch(/^[a-z0-9-]+\.html$/)
  await shown.close()
})
