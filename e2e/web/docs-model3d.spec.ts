// SPDX-License-Identifier: Apache-2.0
// 3D models in Docs (docs/spec/docs-model3d.md): insert a GLB, turn it, save the document as
// .docx and open it again as a 3D picture. The model is the 3D core's own test cube.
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

async function docsReady(page: Page) {
  await expect(page.locator('iframe[data-editor-kind="docs"]').last()).toBeVisible()
  await expect(page.locator('.editor-panel:not([hidden]) .editor-loading')).toHaveCount(0, {
    timeout: 30_000,
  })
  return page.frameLocator('iframe[data-editor-kind="docs"]').last()
}

test('a GLB inserted in a document turns, saves to docx and opens again as a 3D picture', async ({
  page,
}, testInfo) => {
  await fallbackFileApis(page)
  await page.goto('/')
  await page.getByRole('link', { name: 'New Doc', exact: true }).click()
  const frame = await docsReady(page)
  await frame.getByRole('tab', { name: 'Insert', exact: true }).click()
  const chooser = page.waitForEvent('filechooser')
  await frame.getByRole('button', { name: '3D model', exact: true }).click()
  await (await chooser).setFiles(cube)
  const picture = frame.locator('img.doc-protected-img').first()
  // the poster is drawn before the picture appears
  await expect(picture).toHaveAttribute('src', /^data:image\/png;base64,/, { timeout: 30_000 })
  const before = await picture.getAttribute('src')

  // a double click turns it: drag, then Done; the poster is drawn again
  await picture.dblclick()
  const turn = frame.locator('[data-model3d-turn]')
  await expect(turn.locator('canvas')).toBeVisible()
  const box = (await turn.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 + 80, box.y + box.height / 2 + 20, { steps: 8 })
  await page.mouse.up()
  await turn.getByRole('button', { name: 'Done', exact: true }).click()
  await expect(turn).toHaveCount(0)
  await expect(picture).not.toHaveAttribute('src', before!)

  // Word: the document saves as .docx with the model and its picture
  const { path, bytes } = await saveDownload(page, testInfo, 'cube.docx')
  expect(bytes.subarray(0, 2).toString()).toBe('PK')

  // opened again: the Picture tab shows the 3D model group for the picture
  await openFile(page, path)
  const again = await docsReady(page)
  await again.locator('img.doc-protected-img').first().click()
  await expect(again.locator('[data-testid="docs-picture-3d"]')).toBeVisible()
})
