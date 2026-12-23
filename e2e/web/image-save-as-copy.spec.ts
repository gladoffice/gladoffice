// SPDX-License-Identifier: Apache-2.0
// Save As in another format writes a copy in the Image editor (docs/spec/shell.md, Save as
// type › Media keep their document; owner decision, 2026-11-13): the tab keeps its layers,
// its undo history and its own file.
import { expect, test } from '@playwright/test'
import { editor, fallbackFileApis, saveDownload } from './helpers'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

test('an Image Save As JPEG writes a copy and the tab keeps its layers and history', async ({
  page,
}, testInfo) => {
  await page.goto('/#/new/image')
  const root = await editor(page, 'image')
  await expect(root.locator('[data-pe-canvas]')).toBeVisible()
  const tab = page.locator('.tab[aria-selected="true"]')

  // saved once as PNG: the tab's own file
  const png = await saveDownload(page, testInfo, 'first.png', 'png')
  await expect(tab).toContainText('.png')
  const own = (await tab.textContent())!.trim()

  // a second layer, then Save As JPEG
  await root.locator('[data-pe-new-layer]').click()
  await expect(root.locator('[data-pe-layer]')).toHaveCount(2)
  const { bytes } = await saveDownload(page, testInfo, 'copy.jpg', 'jpeg')
  expect([...bytes.subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff])
  // the copy reopens as the same picture: its size, and the white of the new picture
  const look = (data: number[], type: string) =>
    page.evaluate(
      async ([data, type]) => {
        const bitmap = await createImageBitmap(
          new Blob([new Uint8Array(data as number[])], { type: type as string }),
        )
        const c = new OffscreenCanvas(bitmap.width, bitmap.height)
        const g = c.getContext('2d')!
        g.drawImage(bitmap, 0, 0)
        const d = g.getImageData(bitmap.width >> 1, bitmap.height >> 1, 1, 1).data
        return { width: bitmap.width, height: bitmap.height, centre: [d[0]!, d[1]!, d[2]!, d[3]!] }
      },
      [data, type] as const,
    )
  const original = await look([...png.bytes], 'image/png')
  const copied = await look([...bytes], 'image/jpeg')
  expect([copied.width, copied.height]).toEqual([original.width, original.height])
  copied.centre.forEach((v, i) =>
    expect(Math.abs(v - original.centre[i]!), `channel ${i}`).toBeLessThanOrEqual(3),
  )

  // the same tab: still the PNG, both layers, unsaved, and Undo takes the layer back
  await expect(tab).toContainText(own)
  await expect(tab).not.toContainText('.jpg')
  await expect(root.locator('[data-pe-layer]')).toHaveCount(2)
  await root.locator('[data-pe-canvas]').focus()
  await page.keyboard.press('Control+z')
  await expect(root.locator('[data-pe-layer]')).toHaveCount(1)
})
