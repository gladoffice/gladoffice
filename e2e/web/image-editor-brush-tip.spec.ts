// SPDX-License-Identifier: Apache-2.0
// The brush tip and taper (docs/spec/image-editor.md, Tools › Brush tip and taper): the
// options bar sets a flat tip, its angle and taper, and a stroke paints with them.
import { expect, test, type Locator, type Page } from '@playwright/test'
import { editor, fallbackFileApis } from './helpers'

test.setTimeout(120_000)

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

/** a horizontal drag across the canvas's middle at viewport offset `dy`, from -120 to +120 */
async function stroke(page: Page, canvas: Locator, dy: number) {
  const box = (await canvas.boundingBox())!
  const cx = box.x + box.width / 2
  const cy = box.y + box.height / 2
  await page.mouse.move(cx - 120, cy + dy)
  await page.mouse.down()
  await page.mouse.move(cx + 120, cy + dy, { steps: 24 })
  await page.mouse.up()
}

/** how many canvas pixels of the column at viewport offset dx are painted, within ±30 of row dy */
function extent(canvas: Locator, dx: number, dy: number): Promise<number> {
  return canvas.evaluate(
    (node, [dx, dy]) => {
      const c = node as HTMLCanvasElement
      const k = c.width / c.getBoundingClientRect().width
      const x = Math.floor(c.width / 2 + dx! * k)
      const y0 = Math.floor(c.height / 2 + (dy! - 30) * k)
      const d = c.getContext('2d')!.getImageData(x, y0, 1, Math.ceil(60 * k)).data
      let n = 0
      for (let i = 0; i < d.length; i += 4) if (d[i]! < 128) n++
      return n
    },
    [dx, dy],
  )
}

test('the brush options bar sets a flat tip, its angle and taper, and a stroke paints with them', async ({
  page,
}) => {
  await page.goto('/#/new/image')
  const root = await editor(page, 'image')
  const canvas = root.locator('[data-pe-canvas]')
  await expect(canvas).toBeVisible()
  await expect(root.locator('[data-pe-group][aria-pressed="true"]')).toHaveAttribute(
    'data-pe-tool',
    'brush',
  )
  await root.locator('[data-pe-size]').fill('20')
  await root.locator('[data-pe-hardness]').fill('100')

  // a flat tip lying along the stroke: a thin line
  await root.locator('[data-pe-tip]').click()
  await root.locator('[role="option"][data-value="flat"]').click()
  await expect(root.locator('[data-pe-tip]')).toContainText('Flat')
  await root.locator('[data-pe-roundness]').fill('10')
  await stroke(page, canvas, -60)
  await expect.poll(() => extent(canvas, 0, -60)).toBeGreaterThan(0)
  const thin = await extent(canvas, 0, -60)

  // turned by 90°: the tip's full width across the stroke
  await root.locator('[data-pe-angle]').fill('90')
  await stroke(page, canvas, 0)
  await expect.poll(() => extent(canvas, 0, 0)).toBeGreaterThan(thin * 3)

  // with a long taper end the stroke narrows towards its release point
  await root.locator('[data-pe-taper-end]').fill('1000')
  await stroke(page, canvas, 60)
  await expect.poll(() => extent(canvas, -100, 60)).toBeGreaterThan(0)
  expect(await extent(canvas, 100, 60)).toBeLessThan(await extent(canvas, -100, 60))
})
