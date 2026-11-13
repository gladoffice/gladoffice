// SPDX-License-Identifier: Apache-2.0
// Edit mode of the 3D editor (docs/spec/scene3d.md, Phase 2: modelling): a cube's top face is
// extruded in the real view and the scene saves as GLB.
import { expect, test, type Page } from '@playwright/test'
import { fallbackFileApis, feature3d, feature3dOff, saveDownload } from './helpers'

// makes or edits 3D content: only with the 3D editor (scene3d.md, Feature switch)
test.skip(!feature3d, feature3dOff)

test.setTimeout(120_000)

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

async function newScene(page: Page) {
  await page.goto('/')
  await page.getByRole('link', { name: 'New 3D scene', exact: true }).click()
  const root = page.locator('.editor-panel:not([hidden]) .editor-page[data-editor-kind="scene3d"]')
  await expect(root.locator('.s3-viewport canvas')).toBeVisible()
  return root
}

test("a cube's top face is extruded and the scene saves", async ({ page }, testInfo) => {
  const root = await newScene(page)
  await root.getByRole('button', { name: 'Add', exact: true }).click()
  await root.getByRole('menuitem', { name: 'Cube', exact: true }).click()
  await expect(root.getByRole('treeitem').filter({ hasText: 'Cube' })).toBeVisible()
  // edit mode, past the notice that the shape becomes a plain mesh
  await root.getByRole('button', { name: 'Edit mesh', exact: true }).click()
  await root.getByRole('dialog').getByRole('button', { name: 'Edit mesh', exact: true }).click()
  const status = root.locator('.s3-edit-status')
  await expect(status).toContainText('Faces 0/6')
  // from the top, the middle of the view is the cube's top face
  await root.getByRole('button', { name: 'Views', exact: true }).click()
  await root.getByRole('menuitem', { name: 'Top', exact: true }).click()
  const canvas = root.locator('.s3-viewport canvas')
  const box = (await canvas.boundingBox())!
  await canvas.click({ position: { x: box.width / 2, y: box.height / 2 } })
  await expect(status).toContainText('Faces 1/6')
  await root.getByRole('button', { name: 'Extrude', exact: true }).click()
  const panel = root.locator('.s3-edit-panel')
  await expect(panel).toBeVisible()
  await panel.getByRole('button', { name: 'Apply', exact: true }).click()
  await expect(status).toContainText('Faces 1/10')
  await root.getByRole('button', { name: 'Done', exact: true }).click()
  await expect(status).toHaveCount(0)
  await expect(root.getByRole('treeitem').filter({ hasText: 'Cube' })).toBeVisible()
  const { bytes } = await saveDownload(page, testInfo, 'extruded.glb', 'glb')
  expect(bytes.subarray(0, 4).toString('latin1')).toBe('glTF')
})
