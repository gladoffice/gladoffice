// SPDX-License-Identifier: Apache-2.0
// The template's language in the editor's Use this template dialog
// (docs/spec/template-semantics.md, The template's language): the choices that bring the
// template's text in come with its Language list, and the chosen language is the text
// that comes in.
import { expect, test } from '@playwright/test'
import { createDocument, createText } from '../../packages/artboard/src/utils/factory'
import { dropFile, fallbackFileApis } from './helpers'

const FLYER = 'Birdspeed Sunday Ride'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

test("Replace the whole design brings the template's text in the chosen language", async ({
  page,
}) => {
  test.setTimeout(120_000)
  const doc = createDocument({ name: 'Ride', width: 794, height: 1123 })
  doc.kind = 'design'
  doc.pages[0]!.elements = [createText({ text: 'Bike day', x: 40, y: 40, width: 700, height: 120 })]
  await dropFile(
    page,
    'Ride.glad',
    Buffer.from(JSON.stringify(doc)),
    'application/vnd.gladoffice+json',
  )
  await expect(page.locator('iframe[data-editor-kind="design"]').last()).toBeVisible()
  await expect(page.locator('.editor-panel:not([hidden]) .editor-loading')).toHaveCount(0, {
    timeout: 30_000,
  })
  const frame = page.frameLocator('iframe[data-editor-kind="design"]').last()
  const show = frame.getByTitle('Show pages')
  if (await show.isVisible()) await show.click()

  const search = frame.getByPlaceholder('Search templates')
  await expect(async () => {
    if (!(await search.isVisible()))
      await frame.getByRole('button', { name: 'Templates', exact: true }).click()
    await expect(search).toBeVisible({ timeout: 2000 })
  }).toPass()
  await search.fill(FLYER)
  const tile = frame.locator('button').filter({ hasText: FLYER }).first()
  await expect(tile).toBeVisible({ timeout: 60_000 })
  await tile.click()

  const dialog = frame.getByRole('alertdialog', { name: 'Use this template' })
  const language = dialog.getByLabel('Language')
  await expect(language).toBeVisible()
  // the interface language first, the original marked
  await expect(language).toHaveValue('en')
  await expect(language.locator('option[value="en"]')).toHaveText('English (original)')
  // grouped with the choices bringing the template's text in, below those keeping content
  const keep = await dialog.getByRole('button', { name: /Apply to this page/ }).boundingBox()
  const list = await language.boundingBox()
  const replace = await dialog
    .getByRole('button', { name: /Replace the current page/ })
    .boundingBox()
  expect(list!.y).toBeGreaterThan(keep!.y + keep!.height)
  expect(list!.y).toBeLessThan(replace!.y)

  await language.selectOption('fr')
  await dialog.getByRole('button', { name: /Replace the whole design/ }).click()
  const pages = frame.locator('[data-page-thumb]')
  await expect(pages.first()).toContainText('Un dimanche à vélo', { timeout: 30_000 })
  await expect(pages.first()).not.toContainText('A slow Sunday ride')
  await expect(pages.first()).not.toContainText('Bike day')
})
