// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import type { Template } from '../../packages/artboard/src/types'
import { createDocument, createText } from '../../packages/artboard/src/utils/factory'
import { GLAD_MIME, gladBytes } from './glad-file'
import { dropFile, editor, fallbackFileApis } from './helpers'

test("a light field's preset, colour, speed and brightness edit and undo, and Insert light field adds one at the bottom", async ({
  page,
}) => {
  test.slow()
  const template = JSON.parse(
    readFileSync(
      join(
        __dirname,
        '../../packages/templates/templates/thessaloniki-shelter-friends-astra150.json',
      ),
      'utf8',
    ),
  ) as Template
  const field = template.pages[0]!.elements.find((el) => el.id === 'p1-threshold-light')!
  const doc = createDocument({ name: 'Edit light', width: 1920, height: 1080 })
  doc.kind = 'deck'
  doc.pages[0]!.elements = [field, createText({ id: 'title', text: 'Title', x: 120, y: 120 })]
  await fallbackFileApis(page)
  await page.goto('/')
  await dropFile(page, 'Edit light.glad', gladBytes(doc), GLAD_MIME)
  const root = await editor(page, 'slides')
  const slide = root.locator('.artboard-viewport [data-artboard-page]')
  await slide.locator('[data-el-id="title"]').click()
  await expect(root.locator('[data-selection-id="title"] [data-handle]').first()).toBeVisible()
  await slide.click()
  await expect(root.locator('[data-selection-id]')).toHaveCount(0)

  const layers = root.locator('[data-command="panel.tab.layers"]')
  await layers.click()
  const ground = root.getByRole('treeitem', { name: 'Light field', exact: true })
  await ground.click()
  const handles = root.locator(`[data-selection-id="${field.id}"] [data-handle]`)
  await expect(handles.first()).toBeVisible()
  await slide.click()
  await expect(handles).toHaveCount(0)
  await ground.click()
  const controls = root.locator('[data-lightfield-controls]')
  await controls.click()
  const ribbons = root.getByRole('button', { name: 'Ribbons', exact: true })
  const vortex = root.getByRole('button', { name: 'Vortex', exact: true })
  await expect(ribbons).toHaveAttribute('aria-pressed', 'true')
  await vortex.click()
  await expect(vortex).toHaveAttribute('aria-pressed', 'true')
  await expect(ribbons).toHaveAttribute('aria-pressed', 'false')
  const first = root.locator('[data-lightfield-color="1"]')
  const speed = root.getByRole('slider', { name: 'Speed' })
  const brightness = root.getByRole('slider', { name: 'Brightness' })
  const original = 'rgb(189, 118, 82)'
  const red = 'rgb(255, 0, 0)'
  await expect(first).toHaveCSS('background-color', original)
  // the shared colour field: its well opens the palette, a swatch picks
  await first.click()
  await root
    .locator('.menu-select', { has: first })
    .locator('.gcp-standard-row')
    .getByRole('gridcell', { name: 'Red', exact: true })
    .click()
  await speed.fill('200')
  await brightness.fill('150')
  await expect(first).toHaveCSS('background-color', red)
  await expect(speed).toHaveValue('200')
  await expect(brightness).toHaveValue('150')

  // Send Undo from a toolbar button so the editor handles the shortcut.
  await controls.focus()
  await page.keyboard.press('ControlOrMeta+z')
  await expect(brightness).toHaveValue('100')
  await expect(speed).toHaveValue('200')
  await page.keyboard.press('ControlOrMeta+z')
  await expect(speed).toHaveValue('100')
  await expect(first).toHaveCSS('background-color', red)
  await page.keyboard.press('ControlOrMeta+z')
  await expect(first).toHaveCSS('background-color', original)
  await expect(vortex).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('ControlOrMeta+z')
  await expect(ribbons).toHaveAttribute('aria-pressed', 'true')
  // the popover lies over the side rail's tabs: Escape closes it
  await page.keyboard.press('Escape')
  await expect(ribbons).toHaveCount(0)
  await root.locator('[data-command="panel.tab.elements"]').click()
  await root.locator('[data-insert-lightfield]').click()
  await layers.click()
  const rows = root.getByRole('treeitem')
  await expect(rows).toHaveCount(3)
  await expect(rows.nth(0)).toHaveAttribute('data-layer-id', 'title')
  await expect(rows.nth(1)).toHaveAttribute('data-layer-id', field.id)
  await expect(rows.last()).toHaveAccessibleName('Light field')
  await expect(rows.last()).toHaveAttribute('aria-selected', 'true')
})
