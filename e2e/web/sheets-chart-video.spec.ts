// SPDX-License-Identifier: Apache-2.0
// Insert › Chart video (docs/spec/data-film.md): a range of a sheet opens as a film in the
// Video editor.
import { writeFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { editor, fallbackFileApis } from './helpers'
import { cell, openSheet } from './sheets-helpers'

test('a range becomes a chart film in the Video editor', async ({ page }, info) => {
  await fallbackFileApis(page)
  await page.goto('/')
  const path = info.outputPath('stays.csv')
  await writeFile(path, 'City,2021,2022,2023\nLisbon,4,2,5\nPorto,1,6,3\nFaro,2,3,3\nBraga,1,1,2\n')
  const frame = await openSheet(page, path)
  await expect.poll(() => cell(frame, 'D5')).toBe(2)
  await frame.locator('body').evaluate(() => {
    const { univerAPI } = (
      window as unknown as {
        __gladofficeDebug: {
          univerAPI: {
            getActiveWorkbook(): {
              getActiveSheet(): { getRange(range: string): { activate(): void } }
            }
          }
        }
      }
    ).__gladofficeDebug
    univerAPI.getActiveWorkbook().getActiveSheet().getRange('A1:D5').activate()
  })
  await frame.locator('.ribbon-tabs').getByRole('tab', { name: 'Insert', exact: true }).click()
  await frame.locator('[data-command="ribbon.insert-chart-video"]').click()
  const dialog = frame.locator('.chart-video-dialog')
  await expect(dialog.getByRole('combobox', { name: 'Chart: Bar race' })).toBeVisible()
  await dialog.locator('input[name="title"]').fill('Overnight stays')
  await dialog.getByRole('combobox', { name: 'Style: Isotype' }).click()
  await frame.getByRole('option', { name: 'Chalkboard' }).click()
  await dialog.getByRole('button', { name: 'Create' }).click()

  const film = await editor(page, 'design')
  const scenes = film.locator('[data-scene-strip] .scene')
  await expect(scenes).toHaveCount(3)
  await scenes.nth(1).locator('.scene-body').click()
  // the finished chart: every bar's name and value can be edited
  await expect(film.locator('[data-el-id]').filter({ hasText: 'Lisbon' }).first()).toBeVisible()
})
