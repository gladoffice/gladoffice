// SPDX-License-Identifier: Apache-2.0
// The Picture editor kind (docs/spec/picture-editor.md): a new picture from Home, a picture
// file opening in it, drawing, undo, and Save As writing a PNG.
import { resolve } from 'node:path'
import { expect, test } from '@playwright/test'
import { editor, fallbackFileApis, openFile, repoRoot, saveDownload } from './helpers'

test.setTimeout(120_000)
const PICTURE = resolve(repoRoot, 'packages/templates/assets/img/g31243-jar.webp')

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

test('Home opens a new Picture tab and a picture file opens in it', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('link', { name: 'New Picture', exact: true }).click()
  const pictureTab = await editor(page, 'picture')
  await expect(pictureTab.locator('[data-pe-canvas]')).toBeVisible()
  await openFile(page, PICTURE)
  const opened = await editor(page, 'picture')
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('g31243-jar')
  await expect(opened.locator('[data-pe-layer]')).toHaveCount(1)
})

test('the picture editor draws, undoes and saves a PNG', async ({ page }, testInfo) => {
  await page.goto('/#/new/picture')
  const root = await editor(page, 'picture')
  const canvas = root.locator('[data-pe-canvas]')
  const box = (await canvas.boundingBox())!
  const undo = root.getByRole('button', { name: 'Undo', exact: true })
  await expect(undo).toBeDisabled()
  await page.mouse.move(box.x + box.width / 2 - 100, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 + 100, box.y + box.height / 2, { steps: 10 })
  await page.mouse.up()
  await expect(undo).toBeEnabled()
  await undo.click()
  await expect(root.getByRole('button', { name: 'Redo', exact: true })).toBeEnabled()
  await root.getByRole('button', { name: 'Redo', exact: true }).click()
  const { bytes } = await saveDownload(page, testInfo, 'drawing.png', 'png')
  expect([...bytes.subarray(1, 4)].map((b) => String.fromCharCode(b)).join('')).toBe('PNG')
})
