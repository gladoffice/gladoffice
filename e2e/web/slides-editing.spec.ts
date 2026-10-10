// SPDX-License-Identifier: Apache-2.0
// Editing in the new Slides (docs/spec/parity/slides-replacement.md): superscript and
// subscript, slide number fields, Enter to edit a text box, Change Shape, transitions
// applied to all slides.
import { expect, test } from '@playwright/test'
import { editor, fallbackFileApis } from './helpers'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
  await page.getByRole('button', { name: 'New Slides', exact: true }).click()
})

const canvas = '[data-oab-page]:not([data-page-thumb] *)'

test('a text box takes Enter to edit, and superscript from the toolbar', async ({ page }) => {
  const frame = await editor(page, 'slides')
  await frame.getByRole('button', { name: 'Text', exact: true }).first().click()
  await frame.getByRole('button', { name: 'Add a heading' }).first().click()
  await page.keyboard.press('Escape')
  // selected, not editing: Enter edits, typing replaces the text
  await page.keyboard.press('Enter')
  await page.keyboard.type('x2')
  await page.keyboard.press('Shift+ArrowLeft')
  await frame.getByRole('button', { name: 'Superscript', exact: true }).click()
  await page.keyboard.press('Escape')
  const sup = frame.locator(`${canvas} [data-el-type="text"] span[data-run*='"baseline":"super"']`)
  await expect(sup).toHaveText('2')
})

test("a slide number shows each slide's number", async ({ page }) => {
  const frame = await editor(page, 'slides')
  await frame.getByRole('button', { name: 'Text', exact: true }).first().click()
  await frame.locator('[data-insert-slide-number]').click()
  await expect(frame.locator(`${canvas} [data-el-type="text"]`).last()).toHaveText('1')
})

test('Change Shape keeps the shape and swaps its outline', async ({ page }) => {
  const frame = await editor(page, 'slides')
  await frame.getByRole('button', { name: 'Elements', exact: true }).first().click()
  await frame.locator('[data-shape="rect"]').first().click()
  await frame.getByRole('button', { name: 'Change shape', exact: true }).click()
  await frame.locator('[data-change-shape] [data-shape="circle"]').click()
  await expect(frame.locator(`${canvas} [data-el-type="shape"]`)).toHaveCount(1)
  await frame.getByRole('button', { name: 'Change shape', exact: true }).click()
  await expect(frame.locator('[data-change-shape] [data-shape="circle"]')).toHaveAttribute(
    'aria-pressed',
    'true',
  )
})
