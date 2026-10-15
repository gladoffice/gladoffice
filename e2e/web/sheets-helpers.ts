// SPDX-License-Identifier: Apache-2.0
// Sheets helpers shared by the format specs.
import { expect, type FrameLocator, type Page } from '@playwright/test'
import { editor, openFile } from './helpers'

/** A cell's value through the grid's debug API (the debug hooks are on in tests). */
export const cell = (frame: FrameLocator, ref: string) =>
  frame.locator('body').evaluate((_, at) => {
    const debug = (
      window as Window & {
        __gladofficeDebug?: {
          univerAPI?: {
            getActiveWorkbook(): {
              getActiveSheet(): { getRange(range: string): { getValue(): unknown } }
            }
          }
        }
      }
    ).__gladofficeDebug
    return debug?.univerAPI?.getActiveWorkbook().getActiveSheet().getRange(at).getValue()
  }, ref)

export async function openSheet(page: Page, path: string) {
  await openFile(page, path)
  // an xls or ods may first download the office converter
  await expect(
    page.frameLocator('iframe[data-editor-kind="sheets"]').last().locator('#univer-container'),
  ).toBeVisible({ timeout: 170_000 })
  const frame = await editor(page, 'sheets')
  await expect(frame.locator('#univer-container canvas').first()).toBeVisible()
  return frame
}

/** The active sheet's row count through the grid's debug API. */
export const rowCount = (frame: FrameLocator) =>
  frame.locator('body').evaluate(() => {
    const debug = (
      window as Window & {
        __gladofficeDebug?: {
          univerAPI?: { getActiveWorkbook(): { getActiveSheet(): { getMaxRows(): number } } }
        }
      }
    ).__gladofficeDebug
    return debug?.univerAPI?.getActiveWorkbook().getActiveSheet().getMaxRows()
  })
