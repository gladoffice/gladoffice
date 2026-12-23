// SPDX-License-Identifier: Apache-2.0
// Format Background in Slides (docs/spec/editors.md, Format Background).
import { expect, test } from '@playwright/test'
import { resolve } from 'node:path'
import { closeActive, editor, fallbackFileApis, openFile, repoRoot, saveDownload } from './helpers'

const blank = resolve(repoRoot, 'fixtures/blank/blank.pptx')
const picture = resolve(repoRoot, 'apps/web/public/icon-192.png')

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

test('format background applies a picture to all slides', async ({ page }, testInfo) => {
  test.slow()
  await openFile(page, blank)
  const frame = await editor(page, 'slides')
  await frame.locator('[data-add-slide]').click()
  const thumbs = frame.locator('[data-slide-rail] [data-page-thumb]')
  await expect(thumbs).toHaveCount(2)
  await thumbs.first().click()
  // nothing selected: the page toolbar
  await frame.locator('.artboard-page-shell').click({ position: { x: 5, y: 5 } })
  await page.keyboard.press('Escape')

  await frame.locator('[data-format-background]').click()
  const panel = frame.locator('[data-background-panel]')
  await panel.locator('[data-background-file]').setInputFiles(picture)
  const canvasBg = frame.locator('.artboard-page-shell [data-bg-image]')
  // a new picture fills the page, cropped (owner, 2026-11-21: Fill, then Stretch and Tile)
  await expect(canvasBg).toHaveAttribute('data-bg-image', 'fill')
  await panel.getByRole('button', { name: 'Tile', exact: true }).click()
  await expect(canvasBg).toHaveAttribute('data-bg-image', 'tile')
  await panel.locator('[data-background-all]').click()
  await expect(thumbs.nth(1).locator('[data-bg-image="tile"]')).toHaveCount(1)
  await page.keyboard.press('Escape')

  const saved = await saveDownload(page, testInfo, 'background.pptx')
  const { unzipSync, strFromU8 } = await import('fflate')
  const zip = unzipSync(new Uint8Array(saved.bytes))
  for (const n of [1, 2]) {
    const xml = strFromU8(zip[`ppt/slides/slide${n}.xml`]!)
    expect(xml).toMatch(/<p:bg><p:bgPr><a:blipFill/)
    expect(xml).toContain('<a:tile ')
  }

  await closeActive(page)
  await openFile(page, saved.path)
  const reopened = await editor(page, 'slides')
  await expect(reopened.locator('.artboard-page-shell [data-bg-image]')).toHaveAttribute(
    'data-bg-image',
    'tile',
  )
})
