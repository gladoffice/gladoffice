// SPDX-License-Identifier: Apache-2.0
// The CAD drawing viewer (docs/spec/viewers.md, CAD drawing): a hand-written DXF opens,
// one layer is hidden from the Layers popover, and Save As SVG writes only the shown layer.
import { expect, test } from '@playwright/test'
import { dropFile, fallbackFileApis, saveDownload } from './helpers'

test.setTimeout(120_000)

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

/** two layers, Walls (red) and Notes (green), a line on each and a text on Notes */
function planDxf(): Buffer {
  const groups: [number, string | number][] = [
    [0, 'SECTION'],
    [2, 'HEADER'],
    [9, '$ACADVER'],
    [1, 'AC1015'],
    [0, 'ENDSEC'],
    [0, 'SECTION'],
    [2, 'TABLES'],
    [0, 'TABLE'],
    [2, 'LAYER'],
    [0, 'LAYER'],
    [2, 'Walls'],
    [62, 1],
    [70, 0],
    [0, 'LAYER'],
    [2, 'Notes'],
    [62, 3],
    [70, 0],
    [0, 'ENDTAB'],
    [0, 'ENDSEC'],
    [0, 'SECTION'],
    [2, 'ENTITIES'],
    [0, 'LINE'],
    [8, 'Walls'],
    [10, 0],
    [20, 0],
    [11, 100],
    [21, 50],
    [0, 'LINE'],
    [8, 'Notes'],
    [10, 0],
    [20, 50],
    [11, 100],
    [21, 0],
    [0, 'TEXT'],
    [8, 'Notes'],
    [10, 10],
    [20, 10],
    [40, 5],
    [1, 'Kitchen'],
    [0, 'ENDSEC'],
    [0, 'EOF'],
  ]
  return Buffer.from(groups.map(([code, value]) => `${code}\n${value}\n`).join(''))
}

test('a DXF file opens, hides a layer and saves as SVG', async ({ page }, testInfo) => {
  await page.goto('/')
  await dropFile(page, 'plan.dxf', planDxf(), 'image/vnd.dxf')
  const root = page.locator('.editor-panel:not([hidden]) .editor-page[data-editor-kind="cad"]')
  const view = root.locator('[data-cad-view]')
  await expect(view).toBeVisible()
  await expect(view.locator('g[data-name="Notes"]')).toBeVisible()

  // zoom and Fit move the drawing
  const transform = () => root.locator('[data-cad-transform]').getAttribute('transform')
  // the drawing is up, unscaled, a frame before the view knows its size and fits it
  await expect.poll(transform).not.toBe('matrix(1 0 0 1 0 0)')
  const fitted = await transform()
  await root.locator('[data-cad-zoom-in]').click()
  await expect.poll(transform).not.toBe(fitted)
  await root.locator('[data-cad-fit]').click()
  await expect.poll(transform).toBe(fitted)

  await root.locator('[data-cad-layers]').click()
  const notes = root.getByRole('menuitemcheckbox', { name: 'Notes' })
  await notes.click()
  await expect(notes).toHaveAttribute('aria-checked', 'false')
  await expect(view.locator('g[data-name="Notes"]')).toBeHidden()
  await page.keyboard.press('Escape')

  const { bytes } = await saveDownload(page, testInfo, 'plan.svg', 'svg')
  const svg = bytes.toString('utf8')
  expect(svg).toContain('data-name="Walls"')
  expect(svg).not.toContain('data-name="Notes"')
  expect(svg).not.toContain('Kitchen')
})
