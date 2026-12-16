// SPDX-License-Identifier: Apache-2.0
// The SVG editor's Code mode (docs/spec/svg-editor.md, Code mode): the markup beside the canvas,
// applied as one undoable step through the same reading as an opened file.
import { expect, test } from '@playwright/test'
import { editor, fallbackFileApis, featureSvg, featureSvgOff } from './helpers'

test.skip(!featureSvg, featureSvgOff)

test.setTimeout(120_000)

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

test('Code mode shows the markup, Apply changes the drawing and Undo brings it back', async ({
  page,
}) => {
  await page.goto('/')
  await page.locator('.create-card.svg').click()
  const svg = await editor(page, 'svg')
  await expect(svg.getByRole('img', { name: '800 by 600 artboard' })).toBeVisible()

  await svg.locator('[data-command="svg.mode.code"]').click()
  await expect(svg.locator('[data-command="svg.mode.code"]')).toHaveAttribute(
    'aria-checked',
    'true',
  )
  const pane = svg.getByRole('region', { name: 'Code' })
  const code = pane.locator('.cm-content')
  await expect(code).toContainText('width="800"')
  // the canvas stays beside the pane
  await expect(svg.getByRole('img', { name: '800 by 600 artboard' })).toBeVisible()

  await code.click()
  await page.keyboard.press('ControlOrMeta+A')
  await page.keyboard.insertText(
    '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="48"><rect width="10" height="10"/></svg>',
  )
  await expect(pane.getByText('Not applied')).toBeVisible()
  await page.keyboard.press('ControlOrMeta+Enter')
  await expect(svg.getByRole('img', { name: '64 by 48 artboard' })).toBeVisible()
  await expect(code).toContainText('<metadata>')
  await expect(page.locator('.tab.is-dirty')).toHaveCount(1)

  // markup that does not parse changes nothing
  await code.click()
  await page.keyboard.press('ControlOrMeta+A')
  await page.keyboard.insertText('<svg><rect></svg>')
  await pane.locator('[data-command="svg.code.apply"]').click()
  await expect(pane.getByRole('alert')).toContainText('Nothing changed')
  await expect(svg.getByRole('img', { name: '64 by 48 artboard' })).toBeVisible()
  await pane.locator('[data-command="svg.code.discard"]').click()
  await expect(code).toContainText('width="64"')

  // Escape returns to the canvas, where Undo takes back the whole Apply
  await code.click()
  await page.keyboard.press('Escape')
  await expect(svg.locator('.canvas-viewport')).toBeFocused()
  await page.keyboard.press('ControlOrMeta+Z')
  await expect(svg.getByRole('img', { name: '800 by 600 artboard' })).toBeVisible()
  await expect(code).toContainText('width="800"')

  // Design leaves Code mode; the pane is kept, hidden
  await svg.locator('[data-command="svg.mode.design"]').click()
  await expect(pane).toBeHidden()
})
