// SPDX-License-Identifier: Apache-2.0
// Convert to outlines (docs/spec/editors/design-formatting.md): the shape is drawn where the page
// drew the text.
import { expect, test } from '@playwright/test'
import { createDocument, createText } from '../../packages/artboard/src/utils/factory'
import { GLAD_MIME, gladBytes } from './glad-file'
import { dropFile, editor, fallbackFileApis } from './helpers'

test('outlined text covers what the text covered', async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
  const doc = createDocument({ name: 'Outlines', width: 1000, height: 600 })
  doc.pages[0]!.elements = [
    createText({
      id: 'title',
      text: 'Hills and valleys of the north',
      x: 100,
      y: 100,
      width: 700,
      height: 300,
      fontSize: 100,
      align: 'center',
      color: '#000000',
    }),
  ]
  await dropFile(page, 'Outlines.glad', gladBytes(doc), GLAD_MIME)
  const frame = await editor(page, 'design')
  const element = (type: string) =>
    frame.locator(`[data-el-type="${type}"]:not([data-page-thumb] *)`)
  await expect(element('text')).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  const clip = (await element('text').boundingBox())!
  const before = await page.screenshot({ clip })

  await element('text').click({ button: 'right' })
  await frame.getByRole('menuitem', { name: 'Convert to outlines' }).click()
  await expect(element('shape')).toBeVisible()
  await expect(element('text')).toHaveCount(0)
  await page.keyboard.press('Escape')
  const after = await page.screenshot({ clip })

  // the share of the text's dark pixels that are dark in both pictures
  const covered = await page.evaluate(
    async (pictures) => {
      const [a, b] = await Promise.all(
        pictures.map(async (src) => {
          const image = new Image()
          image.src = src
          await image.decode()
          const canvas = new OffscreenCanvas(image.width, image.height)
          const draw = canvas.getContext('2d')!
          draw.drawImage(image, 0, 0)
          return draw.getImageData(0, 0, image.width, image.height).data
        }),
      )
      let both = 0
      let dark = 0
      for (let i = 0; i < a!.length; i += 4) {
        if (a![i]! > 100) continue
        dark++
        if (b![i]! < 160) both++
      }
      return dark && both / dark
    },
    [before, after].map((shot) => `data:image/png;base64,${shot.toString('base64')}`),
  )
  expect(covered).toBeGreaterThan(0.9)
})
