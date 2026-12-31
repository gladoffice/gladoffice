// SPDX-License-Identifier: Apache-2.0
// Mind maps and flowcharts on a slide (docs/spec/diagrams.md, Editing).
import { expect, test } from '@playwright/test'
import { editor, fallbackFileApis } from './helpers'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
  await page.locator('.create-card.slides').click()
})

const canvas = '[data-artboard-page]:not([data-page-thumb] *)'

test('a mind map grows by Tab and Enter and undoes step by step', async ({ page }) => {
  const frame = await editor(page, 'slides')
  await frame.getByRole('button', { name: 'Elements', exact: true }).first().click()
  await frame.locator('[data-smartart="mind-map"]').click()
  const group = frame.locator(`${canvas} [data-el-type="group"]`)
  await expect(group).toHaveCount(1)
  const texts = group.locator('[data-el-type="text"]')
  await expect(texts.first()).toBeVisible()
  const count = await texts.count()
  // the keys of a node load with the diagram's controls
  await expect(frame.locator('[data-smartart-controls]')).toBeVisible()

  const typing = group.locator('[contenteditable="true"]')
  await texts.first().dblclick()
  await expect(typing).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(texts).toHaveCount(count + 1)
  await expect(typing).toBeFocused()
  await page.keyboard.type('Ideas')
  await page.keyboard.press('Enter')
  await expect(texts).toHaveCount(count + 2)
  await expect(typing).toBeFocused()
  await page.keyboard.type('Plans')
  await page.keyboard.press('Escape')
  await expect(typing).toHaveCount(0)
  await expect(group).toContainText('Ideas')
  await expect(group).toContainText('Plans')

  await frame.locator('.artboard-root').press('Control+z')
  await expect(group).not.toContainText('Plans')
  await expect(group).toContainText('Ideas')
})

test('a flowchart is edited as an outline', async ({ page }) => {
  const frame = await editor(page, 'slides')
  await frame.getByRole('button', { name: 'Elements', exact: true }).first().click()
  await frame.locator('[data-smartart="flowchart-down"]').click()
  const panel = frame.locator('[data-smartart-controls]')
  await panel.locator('[data-smartart-action="outline"]').click()
  const text = frame.locator('[data-diagram-outline-text]')
  await expect(text).toBeFocused()
  const before = await text.inputValue()
  await text.fill('(Go)\nTry\nGood? -> [No] Try\n(Stop)')
  await frame.locator('[data-diagram-outline-apply]').click()
  await expect(text).toHaveCount(0)
  const group = frame.locator(`${canvas} [data-el-type="group"]`)
  // four steps and one label
  await expect(group.locator('[data-el-type="text"]')).toHaveCount(5)
  await expect(group.locator('[data-el-type="line"]')).toHaveCount(4)

  await frame.locator('.artboard-root').press('Control+z')
  await expect(group).not.toContainText('Stop')
  // the selection may go with an undo
  await group.locator('[data-el-type="text"]').first().click()
  await panel.locator('[data-smartart-action="outline"]').click()
  await expect(text).toHaveValue(before)
})
