// SPDX-License-Identifier: Apache-2.0
// SVG Vector's clipboard keys (docs/spec/svg-editor.md, Standard commands).
import { writeFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import {
  allowClipboard,
  clipboardTestOptions,
  editor,
  fallbackFileApis,
  featureSvg,
  featureSvgOff,
  openFile,
} from './helpers'

test.skip(!featureSvg, featureSvgOff)
test.use(clipboardTestOptions)

const drawing = (content: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="160" viewBox="0 0 240 160">${content}</svg>`

test('shapes copied, cut and pasted with the keys, also into another drawing with their pattern', async ({
  page,
  context,
}, testInfo) => {
  await allowClipboard(context)
  await fallbackFileApis(page)
  await page.goto('/')
  const open = async (name: string, content: string) => {
    const path = testInfo.outputPath(name)
    await writeFile(path, drawing(content))
    await openFile(page, path)
    const svg = await editor(page, 'svg')
    // the clipboard keys' own part loads after the editor
    await expect(svg.locator('[data-clipboard-target]')).toBeAttached()
    await svg.locator('.canvas-viewport').click({ position: { x: 20, y: 20 } })
    return { svg, shapes: svg.locator('.artboard [data-node-type="rect"]') }
  }

  const first = await open(
    'dots.svg',
    '<defs><pattern id="dots" width="8" height="8" patternUnits="userSpaceOnUse">' +
      '<circle cx="4" cy="4" r="3" fill="#c01010"/></pattern></defs>' +
      '<rect id="box" width="80" height="60" fill="url(#dots)"/>',
  )
  await expect(first.shapes).toHaveCount(1)
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.press('ControlOrMeta+c')
  await page.keyboard.press('ControlOrMeta+v')
  await expect(first.shapes).toHaveCount(2)
  // the paste is selected: a cut takes it alone
  await page.keyboard.press('ControlOrMeta+x')
  await expect(first.shapes).toHaveCount(1)
  await expect(first.shapes).toHaveAttribute('data-node-id', 'box')

  const other = await open('plain.svg', '<rect id="own" width="30" height="30" fill="#2040c0"/>')
  await expect(other.shapes).toHaveCount(1)
  await page.keyboard.press('ControlOrMeta+v')
  await expect(other.shapes).toHaveCount(2)
  const fill = await other.shapes.last().locator('rect').getAttribute('fill')
  const pattern = /^url\(#(.+)\)$/.exec(fill ?? '')?.[1]
  await expect(other.svg.locator(`pattern[id="${pattern}"] circle`)).toHaveAttribute(
    'fill',
    '#c01010',
  )
  await page.keyboard.press('ControlOrMeta+z')
  await expect(other.shapes).toHaveCount(1)
})
