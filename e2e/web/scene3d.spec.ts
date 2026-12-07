// SPDX-License-Identifier: Apache-2.0
// The 3D editor (docs/spec/scene3d.md, The editor): a new scene from Home gets a cube and a
// light and saves as GLB; a GLB opens in the viewer and moves to the editor; a parametric
// table follows its slider; Render image exports a PNG; Add frames what it adds.
import { expect, test, type Page } from '@playwright/test'
import { dropFile, fallbackFileApis, feature3d, feature3dOff, saveDownload } from './helpers'

// makes or edits 3D content: only with the 3D editor (scene3d.md, Feature switch)
test.skip(!feature3d, feature3dOff)

test.setTimeout(120_000)

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

/** the 3D editor's page, once it shows its File row */
async function sceneEditor(page: Page) {
  const root = page.locator('.editor-panel:not([hidden]) .editor-page[data-editor-kind="scene3d"]')
  await expect(root).toBeVisible()
  await expect(root.locator('.gladoffice-file-menu-trigger')).toBeVisible()
  await expect(root.locator('.s3-viewport canvas')).toBeVisible()
  return root
}

async function add(root: ReturnType<Page['locator']>, entry: string) {
  await root.getByRole('button', { name: 'Add', exact: true }).click()
  await root.getByRole('menuitem', { name: entry, exact: true }).click()
  await expect(root.getByRole('treeitem').filter({ hasText: entry }).first()).toBeVisible()
}

/** a new scene from Home's 3D card */
async function newScene(page: Page) {
  await page.goto('/')
  await page.locator('.create-card.scene3d').click()
  return sceneEditor(page)
}

test('a new 3D scene gets a cube and a light, saves as GLB and opens again', async ({
  page,
}, testInfo) => {
  const root = await newScene(page)
  await add(root, 'Cube')
  await add(root, 'Sunlight')
  const tree = root.getByRole('treeitem')
  await expect(tree).toHaveCount(2)
  await expect(tree.first()).toHaveAttribute('aria-selected', 'false')
  await expect(root.getByRole('button', { name: 'Undo', exact: true })).toBeEnabled()
  const { bytes } = await saveDownload(page, testInfo, 'scene.glb', 'glb')
  expect(bytes.subarray(0, 4).toString('latin1')).toBe('glTF')
  // the saved file opens again in the editor (Open with: the 3D editor) with the same tree
  await page.evaluate(() => localStorage.setItem('gladoffice.shell.openWith:model', 'scene3d'))
  await dropFile(page, 'again.glb', bytes, 'model/gltf-binary')
  const again = await sceneEditor(page)
  await expect(again.getByRole('treeitem')).toHaveText([/Cube/, /Sunlight/])
})

test('a GLB opens in the viewer and Edit in 3D editor opens it in the editor', async ({
  page,
}, testInfo) => {
  const root = await newScene(page)
  await add(root, 'Sphere')
  const { bytes } = await saveDownload(page, testInfo, 'ball.glb', 'glb')
  await dropFile(page, 'ball.glb', bytes, 'model/gltf-binary')
  const viewer = page.locator('.editor-panel:not([hidden]) .editor-page[data-editor-kind="model"]')
  await expect(viewer.locator('canvas')).toBeVisible()
  await viewer.locator('[data-mv-edit]').click()
  const editor = await sceneEditor(page)
  await expect(editor.getByRole('treeitem').filter({ hasText: 'Sphere' })).toBeVisible()
})

test('a parametric table follows its width slider', async ({ page }) => {
  const root = await newScene(page)
  await add(root, 'Table')
  const width = root.getByRole('slider', { name: 'Width', exact: true })
  await expect(width).toHaveAttribute('min', '0.4')
  await expect(width).toHaveAttribute('max', '3')
  const canvas = root.locator('.s3-viewport canvas')
  const before = await canvas.screenshot()
  // the table rebuilds when the slider is released
  await width.fill('2.5')
  await expect(root.locator('.s3-props')).toHaveAttribute('aria-busy', 'false')
  await expect.poll(async () => (await canvas.screenshot()).equals(before)).toBe(false)
  await expect(root.locator('.s3-props input[type="number"]').first()).toBeVisible()
  // one undo step brings the table back to its default width
  await root.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(width).toHaveValue('1.2')
})

test('Render image exports a PNG', async ({ page }) => {
  const root = await newScene(page)
  await add(root, 'Cube')
  await root.getByRole('button', { name: 'Render image', exact: true }).click()
  const dialog = root.getByRole('dialog')
  await expect(dialog).toBeVisible()
  // the shared Select: open the list, pick the row
  await dialog.locator('[data-testid="render-preset"]').click()
  await dialog.locator('[role="option"]').nth(1).click()
  await dialog.locator('[data-testid="render-format"]').click()
  await dialog.locator('[role="option"][data-value="png"]').click()
  const download = page.waitForEvent('download')
  await dialog.locator('[data-testid="render-start"]').click()
  const file = await download
  expect(file.suggestedFilename()).toMatch(/\.png$/)
})

/** the canvas as drawn once two screenshots in a row agree */
async function steadyShot(canvas: ReturnType<Page['locator']>) {
  let last = await canvas.screenshot()
  await expect
    .poll(async () => {
      const next = await canvas.screenshot()
      const same = next.equals(last)
      last = next
      return same
    })
    .toBe(true)
  return last
}

test('adding the small Mug frames it', async ({ page }) => {
  // owner decision 2026-11-12 (scene3d.md, The editor): Add frames what it adds, so the
  // 8 cm Mug is not tiny; its share of the canvas is what changes when it is hidden
  const root = await newScene(page)
  await add(root, 'Mug')
  const canvas = root.locator('.s3-viewport canvas')
  const shown = await steadyShot(canvas)
  const row = root.getByRole('treeitem').filter({ hasText: 'Mug' })
  await row.getByRole('button', { name: 'Hide', exact: true }).click()
  await expect(row.getByRole('button', { name: 'Show', exact: true })).toBeVisible()
  await expect.poll(async () => (await canvas.screenshot()).equals(shown)).toBe(false)
  const hidden = await steadyShot(canvas)
  const share = await page.evaluate(
    async ([a, b]) => {
      const pixels = async (base64: string) => {
        // decoded here: the page's CSP lets no fetch() read a data: URL
        const bytes = Uint8Array.from(atob(base64), (ch) => ch.charCodeAt(0))
        const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }))
        const c = new OffscreenCanvas(bitmap.width, bitmap.height)
        const g = c.getContext('2d')!
        g.drawImage(bitmap, 0, 0)
        return g.getImageData(0, 0, bitmap.width, bitmap.height).data
      }
      const [x, y] = await Promise.all([pixels(a!), pixels(b!)])
      let changed = 0
      for (let i = 0; i < x.length; i += 4)
        if (
          Math.abs(x[i]! - y[i]!) +
            Math.abs(x[i + 1]! - y[i + 1]!) +
            Math.abs(x[i + 2]! - y[i + 2]!) >
          24
        )
          changed++
      return changed / (x.length / 4)
    },
    [shown.toString('base64'), hidden.toString('base64')],
  )
  // framed, the mug fills a good part of the view (unframed it was under 1 %)
  expect(share).toBeGreaterThan(0.05)
})
