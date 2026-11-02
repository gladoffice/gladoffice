// SPDX-License-Identifier: Apache-2.0
// Semantic boxes and links (docs/spec/editors.md, Website & App design, Semantic boxes and
// links): the editor keeps a layout frame, its ground and its label; the HTML export writes
// the button as one link that carries the ground's colour and the label, with no SVG.
import { readFile } from 'node:fs/promises'
import { strFromU8, unzipSync } from 'fflate'
import { expect, test } from '@playwright/test'
import { editor, fallbackFileApis } from './helpers'

const TEMPLATE = 'website-dakar-cour-commune-g12477'
const LABEL = 'Découvrir les espaces'
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control'

test.use({ viewport: { width: 1600, height: 1000 } })

test("editing a button's label and ground colour exports one link that carries both, with no SVG", async ({
  page,
}, testInfo) => {
  test.setTimeout(180_000)
  await fallbackFileApis(page)
  await page.goto(`/new?template=${TEMPLATE}`)
  const frame = await editor(page, 'design')
  const text = frame.locator('.artboard-page-shell [data-el-id]', { hasText: LABEL }).last()
  await expect(text).toBeVisible({ timeout: 30_000 })

  // the label, edited in place (Ctrl/⌘+double-click edits a text at any depth)
  await text.dblclick({ modifiers: [MOD] })
  const box = frame.locator('[contenteditable="true"]').first()
  await expect(box).toBeVisible()
  await page.keyboard.press(`${MOD}+a`)
  await page.keyboard.type('Voir les espaces')
  await page.keyboard.press('Escape')

  // the button: the label's layout frame, whose ground's fill is edited through the frame
  await text.click({ modifiers: [MOD] })
  await page.keyboard.press('Shift+Enter')
  await expect(frame.locator('[data-selection-kind]')).toHaveText('Layout frame')
  await frame.locator('[data-frame-background]').getByRole('button', { name: 'Fill color' }).click()
  const hex = frame.locator('input[value^="#"]').last()
  await hex.fill('#8a1c2b')
  await page.keyboard.press('Escape')

  // File › Export design › HTML
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: /^Export design/ }).click()
  const dialog = frame.getByRole('dialog', { name: 'Export' })
  await dialog.getByTitle('Export as HTML').click()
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
  const button = shown.locator('.artboard-scale a[data-el-type="group"]', { hasText: 'Voir les espaces' }).first()
  await expect(button).toBeVisible()
  expect(await button.evaluate((a) => getComputedStyle(a).backgroundColor)).toBe('rgb(138, 28, 43)')
  expect(await button.locator('svg').count()).toBe(0)
  expect(await button.locator('a[href], [href]').count()).toBe(0)
  expect(await button.getAttribute('href')).toBe('les-espaces.html')
  await shown.close()
})
