// SPDX-License-Identifier: Apache-2.0
// Emphasis and exit animations, several on one element (docs/spec/editors.md).
import { expect, test } from '@playwright/test'
import { resolve } from 'node:path'
import { closeActive, editor, fallbackFileApis, openFile, repoRoot, saveDownload } from './helpers'

const blank = resolve(repoRoot, 'fixtures/blank/blank.pptx')
const canvas = '[data-oab-page]:not([data-page-thumb] *)'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

test('add animation lists several effects on one element', async ({ page }, testInfo) => {
  await openFile(page, blank)
  const frame = await editor(page, 'slides')
  await frame.getByRole('button', { name: 'Elements', exact: true }).first().click()
  await frame.locator('[data-shape="rect"]').first().click()
  await frame.getByRole('button', { name: 'Animate', exact: true }).first().click()
  const panel = frame.locator('[data-animate-selection]')
  await panel.locator('[data-pick-effect="fade"]').click()
  const effects = panel.locator('[data-effects] li')
  await expect(effects).toHaveCount(1)

  await panel.locator('[data-add-animation]').click()
  await panel.getByRole('button', { name: 'Emphasis', exact: true }).click()
  await panel.locator('[data-pick-effect="pulse"]').click()
  await panel.locator('[data-add-animation]').click()
  await panel.getByRole('button', { name: 'Exit', exact: true }).click()
  await panel.locator('[data-pick-effect="fly-out-left"]').click()
  await expect(effects).toHaveCount(3)
  await expect(effects.nth(2)).toContainText('Exit: Fly out to left')

  const saved = await saveDownload(page, testInfo, 'effects.pptx')
  const { unzipSync, strFromU8 } = await import('fflate')
  const xml = strFromU8(unzipSync(new Uint8Array(saved.bytes))['ppt/slides/slide1.xml']!)
  expect(xml).toContain('presetClass="emph"')
  expect(xml).toContain('presetClass="exit"')

  await closeActive(page)
  await openFile(page, saved.path)
  const reopened = await editor(page, 'slides')
  await expect(page.locator('[data-import-strip="compat"]')).toHaveCount(0)
  await reopened.locator(`${canvas} [data-el-type="shape"]`).first().click()
  await reopened.getByRole('button', { name: 'Animate', exact: true }).first().click()
  const back = reopened.locator('[data-animate-selection] [data-effects] li')
  await expect(back).toHaveCount(3)
  await expect(back.nth(1)).toContainText('Emphasis: Pulse')
})

test('a motion path from the gallery saves as a PowerPoint path', async ({ page }, testInfo) => {
  await openFile(page, blank)
  const frame = await editor(page, 'slides')
  await frame.getByRole('button', { name: 'Elements', exact: true }).first().click()
  await frame.locator('[data-shape="rect"]').first().click()
  await frame.getByRole('button', { name: 'Animate', exact: true }).first().click()
  const panel = frame.locator('[data-animate-selection]')
  await panel.getByRole('button', { name: 'Motion paths', exact: true }).click()
  await panel.locator('[data-pick-path="diagonal"]').click()
  await expect(panel.locator('[data-effects] li')).toHaveCount(1)
  await expect(panel.locator('[data-effects] li').first()).toContainText('Motion path')

  const saved = await saveDownload(page, testInfo, 'path.pptx')
  const { unzipSync, strFromU8 } = await import('fflate')
  const xml = strFromU8(unzipSync(new Uint8Array(saved.bytes))['ppt/slides/slide1.xml']!)
  expect(xml).toContain('presetClass="path"')
  expect(xml).toMatch(/<p:animMotion[^>]*path="M\s?0 0 L\s?0\.25 0\.4/)
})
