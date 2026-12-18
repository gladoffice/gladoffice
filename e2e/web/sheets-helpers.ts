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

/**
 * Keeps the editor's long notices (shown 20 s, `REVIEW_NOTICE_MS` in Sheets' inspect-workbook.ts)
 * until the test reads them. Under load the open alone outlasted one: in WebKit at load 30 the
 * comma decimal notice closed 20 s after it showed and the test reached it 14 s later. Call it
 * before the page loads, so every editor frame, a prewarmed one too, runs it.
 */
export async function keepNotices(page: Page) {
  await page.addInitScript(() => {
    if (window === window.top) return
    const set = window.setTimeout
    window.setTimeout = ((handler: TimerHandler, ms?: number, ...rest: unknown[]) =>
      set(handler, ms !== undefined && ms >= 20_000 ? 3_600_000 : ms, ...rest)) as typeof set
  })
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
