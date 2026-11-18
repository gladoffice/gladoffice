// SPDX-License-Identifier: Apache-2.0
// Helpers for the Sheets nightly specs (keys, Univer menus, dialogs): a new sheet, the
// grid's debug API (on in tests), and grid coordinates for right-clicks on the canvas.
import { expect, type FrameLocator, type Page } from '@playwright/test'
import { editor, fallbackFileApis } from './helpers'

/** Univer's row header width and column header height in GladOffice (view-insert-commands.ts). */
const ROW_HEADER_WIDTH = 46
const COLUMN_HEADER_HEIGHT = 20

/** Opens a new blank sheet and puts keyboard focus on the grid. */
export async function newSheet(page: Page): Promise<FrameLocator> {
  await fallbackFileApis(page)
  await page.goto('/')
  await page.getByRole('link', { name: 'New Sheet', exact: true }).click()
  const frame = await editor(page, 'sheets')
  const cellEditor = frame.locator('#univer-container [contenteditable="true"]').first()
  await expect(cellEditor).toBeAttached()
  await cellEditor.focus()
  return frame
}

/** Runs `source` as a function body with `api` (the Univer facade) and returns its result. */
export function api<T = unknown>(frame: FrameLocator, source: string): Promise<T> {
  return frame.locator('body').evaluate((_, body) => {
    const univerAPI = (window as Window & { __gladofficeDebug?: { univerAPI?: unknown } })
      .__gladofficeDebug?.univerAPI
    if (!univerAPI) throw new Error('Workbook is not ready')
    return new Function('api', body)(univerAPI) as T
  }, source)
}

/** The active range, as A1 notation. */
export const selection = (frame: FrameLocator) =>
  api<string>(frame, 'return api.getActiveWorkbook().getActiveRange().getA1Notation()')

/** Selects `a1` on the active sheet, as a click on the grid does. */
export const select = (frame: FrameLocator, a1: string) =>
  api(frame, `api.getActiveWorkbook().getActiveSheet().getRange('${a1}').activate()`)

/** Writes a block of values starting at `a1`. */
export const fill = (frame: FrameLocator, a1: string, values: unknown[][]) =>
  api(
    frame,
    `api.getActiveWorkbook().getActiveSheet().getRange('${a1}').setValues(${JSON.stringify(values)})`,
  )

/** Page coordinates of a point in the grid: a cell's centre, or a header's. */
export async function gridPoint(
  frame: FrameLocator,
  target: { row?: number; column?: number },
): Promise<{ x: number; y: number }> {
  const sizes = await api<{ widths: number[]; heights: number[] }>(
    frame,
    `const sheet = api.getActiveWorkbook().getActiveSheet()
     const widths = [], heights = []
     for (let i = 0; i < 12; i++) { widths.push(sheet.getColumnWidth(i)); heights.push(sheet.getRowHeight(i)) }
     return { widths, heights }`,
  )
  const box = (await frame
    .locator('#univer-container canvas[id^="univer-sheet-main-canvas"]')
    .boundingBox())!
  const centre = (sizes: number[], index: number) =>
    sizes.slice(0, index).reduce((sum, size) => sum + size, 0) + sizes[index]! / 2
  const x =
    target.column === undefined
      ? ROW_HEADER_WIDTH / 2
      : ROW_HEADER_WIDTH + centre(sizes.widths, target.column)
  const y =
    target.row === undefined
      ? COLUMN_HEADER_HEIGHT / 2
      : COLUMN_HEADER_HEIGHT + centre(sizes.heights, target.row)
  return { x: box.x + x, y: box.y + y }
}

/** An item of Univer's own menus, by the command it runs (Univer renders `data-u-command`). */
export const univerItem = (frame: FrameLocator, command: string) =>
  frame.locator(`[data-u-command="${command}"]`).first()
