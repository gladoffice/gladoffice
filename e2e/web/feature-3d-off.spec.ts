// SPDX-License-Identifier: Apache-2.0
// The 3D switch off (docs/spec/scene3d.md, Feature switch; architecture.md, Feature switches):
// no Home card, New entry, route, Insert entry or Open with leads to the 3D editor, and a
// model file still opens in the 3D model viewer.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test } from '@playwright/test'
import { dropFile, editor, fallbackFileApis, feature3d, repoRoot } from './helpers'

test.skip(feature3d, 'checks the build with 3D off')

const cube = readFileSync(resolve(repoRoot, 'packages/scene3d-core/tests/fixtures/box-meshopt.glb'))
const no3d = /3D editor|^3D$|3D scene|3D model/

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

test('Home has no 3D card and the command palette no New 3D', async ({ page }) => {
  await expect(page.locator('.create-card.docs')).toBeVisible()
  await expect(page.locator('.create-card.scene3d')).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'New 3D scene', exact: true })).toHaveCount(0)
  await expect(page.locator('a[href^="#/new/3d"]')).toHaveCount(0)
  // the shell's palette lists a New entry for every editor (shell.md, Command palette)
  await page.locator('#theme-button').focus()
  await page.keyboard.press('Control+k')
  const palette = page.locator('#command-palette')
  await expect(palette).toBeVisible()
  await palette.getByRole('searchbox').fill('New')
  await expect(palette.getByRole('option', { name: 'New Doc' })).toBeVisible()
  await expect(palette.getByRole('option', { name: /3D/ })).toHaveCount(0)
})

test('the 3D new links fall back to Home like an unknown type', async ({ page }) => {
  for (const route of ['#/new/3d', '#/new/3d?scenes', '#/new/scene']) {
    await page.goto(`/${route}`)
    await expect(page.locator('#home-panel')).toBeVisible()
    await expect(page.locator('.create-card.docs')).toBeVisible()
    await expect(page.locator('.editor-page[data-editor-kind="scene3d"]')).toHaveCount(0)
    await expect(page.locator('.tab:not(.home-tab)')).toHaveCount(0)
  }
})

test('Slides, Design and Docs offer no 3D model to insert', async ({ page }) => {
  // Slides and Design: the Elements panel has no 3D models section (scene3d-embed.md)
  // a PowerPoint deck, as slides-model3d.spec.ts opens one
  await page.goto('/new/pptx')
  const slides = await editor(page, 'slides')
  await slides.getByRole('button', { name: 'Elements', exact: true }).first().click()
  await expect(slides.getByText('Lines', { exact: true }).first()).toBeVisible()
  await expect(slides.locator('[data-insert-model3d], [data-model3d-input]')).toHaveCount(0)
  await expect(slides.getByText('3D models', { exact: true })).toHaveCount(0)

  await page.getByRole('button', { name: 'GladOffice home' }).click()
  await page.getByRole('link', { name: 'New Design', exact: true }).click()
  const design = await editor(page, 'design')
  await design.getByRole('button', { name: 'Elements', exact: true }).first().click()
  await expect(design.getByText('Lines', { exact: true }).first()).toBeVisible()
  await expect(design.locator('[data-insert-model3d], [data-model3d-input]')).toHaveCount(0)
  await expect(design.getByText('3D models', { exact: true })).toHaveCount(0)

  // Docs: the Insert tab has no 3D model button (docs-model3d.md)
  await page.getByRole('button', { name: 'GladOffice home' }).click()
  await page.getByRole('link', { name: 'New Doc', exact: true }).click()
  const docs = await editor(page, 'docs')
  await docs.locator('.ribbon-tabs').getByRole('tab', { name: 'Insert', exact: true }).click()
  const ribbon = docs.locator('.ribbon-body')
  await expect(ribbon.getByRole('button', { name: 'Bookmark', exact: true })).toBeVisible()
  await expect(ribbon.getByRole('button', { name: '3D model', exact: true })).toHaveCount(0)
})

test('a GLB opens in the model viewer, and nothing offers the 3D editor', async ({ page }) => {
  await dropFile(page, 'cube.glb', cube, 'model/gltf-binary')
  const viewer = await editor(page, 'model')
  await expect(viewer.locator('canvas')).toBeVisible()
  await expect(viewer.locator('[data-mv-reset]')).toBeVisible()
  // no Edit in 3D editor button
  await expect(viewer.locator('[data-mv-edit]')).toHaveCount(0)
  await expect(viewer.getByRole('button', { name: 'Edit in 3D editor' })).toHaveCount(0)
  // File menu: no Open with (the viewer is a model's only editor) and no 3D entry
  await viewer.locator('.gladoffice-file-menu-trigger').click()
  await expect(viewer.getByRole('menuitem', { name: 'Save As…' })).toBeVisible()
  await expect(viewer.getByRole('menuitem', { name: 'Open with' })).toHaveCount(0)
  await expect(viewer.getByRole('menuitem', { name: no3d })).toHaveCount(0)
  await expect(viewer.getByRole('menuitemcheckbox', { name: no3d })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(page.locator('.editor-page[data-editor-kind="scene3d"]')).toHaveCount(0)

  // Home's recent file has no Open with menu either
  await page.getByRole('button', { name: 'GladOffice home' }).click()
  const file = page.locator('.recent-file', { hasText: 'cube.glb' })
  await expect(file).toBeVisible()
  await file.click({ button: 'right' })
  await expect(page.getByRole('menuitem', { name: /Open with/ })).toHaveCount(0)
})
