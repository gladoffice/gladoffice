// SPDX-License-Identifier: Apache-2.0
// A synthesized sound in the Audio editor (docs/spec/sound-effects.md, .gladsound documents):
// opened, its layers changed, saved as itself.
import { readFile, writeFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { fallbackFileApis, openFile } from './helpers'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

test('a gladsound opens with its layers, takes a change and saves as a gladsound', async ({
  page,
}, testInfo) => {
  const path = testInfo.outputPath('blip.gladsound')
  const layers = [{ recipe: 'tone', params: { freq: 700, decay: 0.03 } }]
  await writeFile(path, JSON.stringify({ format: 'gladsound', schema: 1, layers }))
  await page.goto('/')
  await openFile(page, path)
  const root = page.locator('.editor-panel:not([hidden]) .editor-page[data-editor-kind="audio"]')
  const pitch = root.locator('[data-command="layer.freq"]')
  await expect(pitch).toHaveValue('700')
  await pitch.fill('900')
  await pitch.press('Enter')
  await root.getByRole('button', { name: 'Add layer', exact: true }).click()
  await root.locator('[data-command="layer.add.tick"]').click()
  await expect(root.locator('[data-command="layer.remove"]')).toHaveCount(2)

  const saved = page.waitForEvent('download')
  await page.keyboard.press('ControlOrMeta+s')
  const download = await saved
  expect(download.suggestedFilename()).toBe('blip.gladsound')
  expect(JSON.parse(await readFile(await download.path(), 'utf8'))).toEqual({
    format: 'gladsound',
    schema: 1,
    layers: [{ recipe: 'tone', params: { freq: 900, decay: 0.03 } }, { recipe: 'tick' }],
  })
})
