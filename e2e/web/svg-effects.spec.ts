// SPDX-License-Identifier: Apache-2.0
// SVG Vector effects (docs/spec/svg-effects.md): blur and drop shadow set in Properties ›
// Effects draw on the canvas and are saved as an SVG filter.
import { writeFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import {
  editor,
  fallbackFileApis,
  featureSvg,
  featureSvgOff,
  openFile,
  saveDownload,
} from './helpers'

test.skip(!featureSvg, featureSvgOff)

test.setTimeout(120_000)

const drawing = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="160" viewBox="0 0 240 160">\n' +
    '  <circle id="dot" cx="60" cy="60" r="30" fill="#3276cd"/>\n' +
    '</svg>\n',
)

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

test('blur and drop shadow from the Effects section show on the canvas and in the saved file', async ({
  page,
}, testInfo) => {
  await page.goto('/')
  const path = testInfo.outputPath('effects.svg')
  await writeFile(path, drawing)
  await openFile(page, path)
  const svg = await editor(page, 'svg')
  await svg.locator('.layer-row', { hasText: 'dot' }).click()

  const blur = svg.getByRole('spinbutton', { name: 'Blur', exact: true })
  await blur.fill('3')
  await svg.getByRole('button', { name: 'Add drop shadow' }).click()
  await svg.getByRole('spinbutton', { name: 'Offset X' }).fill('6')

  // the canvas draws the layer through its filter
  const shape = svg.locator('.artboard [data-node-id="dot"] [filter]')
  await expect(shape).toHaveCount(1)
  const reference = (await shape.getAttribute('filter'))!
  const filterId = /url\(#([^)]+)\)/.exec(reference)![1]
  const filter = svg.locator(`filter[id="${filterId}"]`)
  await expect(filter.locator('feGaussianBlur')).toHaveAttribute('stdDeviation', '3')
  await expect(filter.locator('feDropShadow')).toHaveAttribute('dx', '6')

  const saved = (await saveDownload(page, testInfo, 'effects-saved.svg')).bytes.toString('utf8')
  expect(saved).toMatch(/<filter id="filter-1"[^>]*><feGaussianBlur stdDeviation="3"\/><feDropShadow dx="6"/)
  expect(saved).toContain('filter="url(#filter-1)"')
})
