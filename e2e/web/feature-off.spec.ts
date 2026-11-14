// SPDX-License-Identifier: Apache-2.0
// The SVG and Video switches off (architecture.md, Feature switches; svg-editor.md and
// video.md, Feature switch): no Home card, New entry or route leads to the SVG editor or a
// new video, an .svg opens in Code & Text, and Video's Preview label is gone with its card.
// Run against a build made with GLADOFFICE_FEATURE_SVG=off and/or GLADOFFICE_FEATURE_VIDEO=off,
// with the same variables set for the test run.
import { expect, test } from '@playwright/test'
import { dropFile, editor, fallbackFileApis, featureSvg, featureVideo } from './helpers'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

test.describe('SVG off', () => {
  test.skip(featureSvg, 'checks the build with SVG off')

  test('Home has no SVG card and the command palette no New SVG', async ({ page }) => {
    await expect(page.locator('.create-card.docs')).toBeVisible()
    await expect(page.locator('.create-card.svg')).toHaveCount(0)
    await expect(page.locator('a[href^="#/new/svg"]')).toHaveCount(0)
    await page.locator('#theme-button').focus()
    await page.keyboard.press('Control+k')
    const palette = page.locator('#command-palette')
    await expect(palette).toBeVisible()
    await palette.getByRole('searchbox').fill('New')
    await expect(palette.getByRole('option', { name: 'New Doc' })).toBeVisible()
    await expect(palette.getByRole('option', { name: 'New SVG Vector' })).toHaveCount(0)
  })

  test('the SVG new links fall back to Home like an unknown type', async ({ page }) => {
    for (const route of ['#/new/svg', '#/new/vector', '#/new/drawing']) {
      await page.goto(`/${route}`)
      await expect(page.locator('#home-panel')).toBeVisible()
      await expect(page.locator('.create-card.docs')).toBeVisible()
      await expect(page.locator('.editor-page[data-editor-kind="svg"]')).toHaveCount(0)
      await expect(page.locator('.tab:not(.home-tab)')).toHaveCount(0)
    }
  })

  test('an .svg opens in Code & Text, and nothing offers the SVG editor', async ({ page }) => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>'
    await dropFile(page, 'logo.svg', Buffer.from(svg), 'image/svg+xml')
    const code = await editor(page, 'code')
    await expect(page.locator('.editor-page[data-editor-kind="svg"]')).toHaveCount(0)
    await code.locator('.gladoffice-file-menu-trigger').click()
    await code.getByRole('menuitem', { name: 'Open with' }).hover()
    await expect(code.getByRole('menuitemcheckbox', { name: 'Image' })).toBeVisible()
    await expect(code.getByRole('menuitemcheckbox', { name: 'SVG Vector' })).toHaveCount(0)
  })
})

test.describe('Video off', () => {
  test.skip(featureVideo, 'checks the build with Video off')

  test('Home has no Video card, no Preview label and no video templates', async ({ page }) => {
    await expect(page.locator('.create-card.design')).toBeVisible()
    await expect(page.locator('.create-card.movie')).toHaveCount(0)
    await expect(page.locator('.preview-label')).toHaveCount(0)
    await expect(page.locator('a[href^="#/new/video"]')).toHaveCount(0)
    await page.goto('/#/templates?category=video')
    await expect(page.locator('#template-gallery')).toBeVisible()
    await expect(page.locator('#template-gallery [data-category="video"]')).toHaveCount(0)
  })

  test('the Video new links fall back to Home like an unknown type', async ({ page }) => {
    for (const route of ['#/new/video', '#/new/movie', '#/new/clip']) {
      await page.goto(`/${route}`)
      await expect(page.locator('#home-panel')).toBeVisible()
      await expect(page.locator('.create-card.docs')).toBeVisible()
      await expect(page.locator('.tab:not(.home-tab)')).toHaveCount(0)
    }
  })
})
