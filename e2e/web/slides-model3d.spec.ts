// SPDX-License-Identifier: Apache-2.0
// 3D models on slides (docs/spec/scene3d-embed.md): insert a GLB, turn it, export the deck
// to PowerPoint and open it again. The model is the 3D core's own test cube.
import { expect, test } from '@playwright/test'
import { resolve } from 'node:path'
import { editor, fallbackFileApis, openFile, repoRoot, saveDownload } from './helpers'

// the 3D model element is in Slides without the 3D switch (scene3d-embed.md, Without the 3D switch)

const cube = resolve(repoRoot, 'packages/scene3d-core/tests/fixtures/box-meshopt.glb')

test('the Model library and its close button fit the window in Website and Slides', async ({
  page,
}) => {
  for (const [route, kind, width, height] of [
    ['/new/website', 'design', 390, 844],
    ['/new/pptx', 'slides', 1280, 800],
  ] as const) {
    await page.setViewportSize({ width, height })
    await page.goto(route)
    const frame = await editor(page, kind)
    await frame.getByRole('button', { name: 'Elements', exact: true }).first().click()
    await frame.locator('[data-insert-model3d-library]').click()
    const dialog = frame.locator('[data-library]')
    await expect(dialog.locator('[data-library-item]').first()).toBeVisible()
    await expect(dialog).toBeInViewport({ ratio: 1 })
    await expect(dialog.locator('[data-library-close]')).toBeInViewport({ ratio: 1 })
  }
})

test('a GLB inserted on a slide turns, exports to pptx and opens again as a 3D model', async ({
  page,
}, testInfo) => {
  test.slow()
  await fallbackFileApis(page)
  // a PowerPoint deck (/new/pptx saves as .pptx; a deck from Home saves as .glad)
  await page.goto('/new/pptx')
  const frame = await editor(page, 'slides')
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
  const again = await editor(page, 'slides')
  await expect(again.locator('.artboard-viewport [data-model3d] img')).toHaveCount(1)
})
