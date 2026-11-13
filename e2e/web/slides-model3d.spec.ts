// SPDX-License-Identifier: Apache-2.0
// 3D models on slides (docs/spec/scene3d-embed.md): insert a GLB, turn it, export the deck
// to PowerPoint and open it again. The model is the 3D core's own test cube.
import { expect, test, type Page } from '@playwright/test'
import { resolve } from 'node:path'
import {
  fallbackFileApis,
  feature3d,
  feature3dOff,
  openFile,
  repoRoot,
  saveDownload,
} from './helpers'

// makes or edits 3D content: only with the 3D editor (scene3d.md, Feature switch)
test.skip(!feature3d, feature3dOff)

const cube = resolve(repoRoot, 'packages/scene3d-core/tests/fixtures/box-meshopt.glb')

const slidesFrame = (page: Page) => page.frameLocator('iframe[data-editor-kind="slides"]').last()

async function slidesReady(page: Page) {
  await expect(page.locator('iframe[data-editor-kind="slides"]').last()).toBeVisible()
  await expect(page.locator('.editor-panel:not([hidden]) .editor-loading')).toHaveCount(0, {
    timeout: 30_000,
  })
  return slidesFrame(page)
}

test('a GLB inserted on a slide turns, exports to pptx and opens again as a 3D model', async ({
  page,
}, testInfo) => {
  await fallbackFileApis(page)
  // a PowerPoint deck (/new/pptx saves as .pptx; a deck from Home saves as .glad)
  await page.goto('/new/pptx')
  const frame = await slidesReady(page)
  await frame.getByRole('button', { name: 'Elements', exact: true }).first().click()
  await frame.locator('[data-model3d-input]').setInputFiles(cube)
  // the element on the canvas, not its copy in the slide strip
  const model = frame.locator('.artboard-viewport [data-model3d]').first()
  await expect(model).toBeVisible({ timeout: 30_000 })
  // the poster is drawn before the element appears
  await expect(model.locator('img')).toHaveAttribute('src', /^data:image\/png;base64,/)
  const before = await model.locator('img').getAttribute('src')

  // a double click turns it: drag, then Done; the poster is drawn again
  await model.dblclick()
  const orbit = frame.locator('[data-model3d-orbit]')
  await expect(orbit.locator('canvas')).toBeVisible()
  const box = (await orbit.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 + 80, box.y + box.height / 2 + 20, { steps: 8 })
  await page.mouse.up()
  await frame.locator('[data-model3d-turn]').click()
  await expect(orbit).toHaveCount(0)
  await expect(model.locator('img')).not.toHaveAttribute('src', before!)

  // PowerPoint: the deck saves as .pptx, with the model and its picture
  const { path, bytes } = await saveDownload(page, testInfo, 'cube.pptx')
  expect(bytes.subarray(0, 2).toString()).toBe('PK')

  // opened again: a 3D model, not a picture
  await openFile(page, path)
  const again = await slidesReady(page)
  await expect(again.locator('.artboard-viewport [data-model3d] img')).toHaveCount(1)
})
