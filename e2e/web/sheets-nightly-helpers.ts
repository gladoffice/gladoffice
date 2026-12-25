// SPDX-License-Identifier: Apache-2.0
// Helpers for the Sheets nightly specs (keys, Univer menus, dialogs): a new sheet, the
// grid's debug API (on in tests), and grid coordinates for right-clicks on the canvas.
import { expect, type FrameLocator, type Locator, type Page } from '@playwright/test'
import { editor, fallbackFileApis } from './helpers'

/** Univer's row header width and column header height in GladOffice (view-insert-commands.ts). */
const ROW_HEADER_WIDTH = 46
const COLUMN_HEADER_HEIGHT = 20

/**
 * The key Univer reads as Ctrl/Cmd. Its platform check reads `navigator.appVersion`, and
 * Playwright's WebKit reports a Mac one on every host, so there Univer takes Cmd (Meta) as
 * its Ctrl key, as it does in Safari on a Mac; a Control press reaches no Univer shortcut.
 */
export const modKey = (browserName: string) => (browserName === 'webkit' ? 'Meta' : 'ControlOrMeta')

/** Opens a new blank sheet and puts keyboard focus on the grid. */
export async function newSheet(page: Page): Promise<FrameLocator> {
  await fallbackFileApis(page)
  await page.goto('/')
  await page.locator('.create-card.sheets').click()
  const frame = await editor(page, 'sheets')
  // while the workbook opens the frame is inert: it holds no focus and takes no keys
  await expect(frame.locator('main.app-shell')).toHaveAttribute('aria-busy', 'false')
  await frame.locator('#univer-container [contenteditable="true"]').first().focus()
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

/**
 * Writes a block of values starting at `a1`. The range is sized to the block: the facade's
 * setValues writes only as many cells as its range holds.
 */
export const fill = (frame: FrameLocator, a1: string, values: unknown[][]) =>
  api(
    frame,
    `const sheet = api.getActiveWorkbook().getActiveSheet()
     const start = sheet.getRange('${a1}')
     sheet.getRange(start.getRow(), start.getColumn(), ${values.length}, ${values[0]?.length ?? 1})
       .setValues(${JSON.stringify(values)})`,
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

/**
 * An item of Univer's own context menus (its popup and submenus), by its English label.
 * Univer renders these items as plain buttons with no id or data attribute, so the label is
 * the only handle; the menus are Univer's, outside GladOffice's own UI.
 */
export const univerItem = (frame: FrameLocator, label: string | RegExp) =>
  frame
    .locator('section.univer-popup, [data-u-context-menu-submenu]')
    .locator('button')
    .filter({ hasText: typeof label === 'string' ? new RegExp(`^${label}$`) : label })
    .first()

/**
 * A ribbon control by its coverage id (`data-command`). At the test window's width the
 * band folds its right-hand groups into menus (Chrome.svelte); this opens the folded group
 * that holds the control.
 */
export async function ribbonControl(frame: FrameLocator, command: string): Promise<Locator> {
  const control = frame.locator(`[data-command="${command}"]`).first()
  const shown = () =>
    control.waitFor({ state: 'visible', timeout: 1_000 }).then(
      () => true,
      () => false,
    )
  if (await shown()) return control
  const folds = frame.locator('.ribbon-group.folded .ribbon-group-fold')
  for (let index = 0, count = await folds.count(); index < count; index++) {
    await folds.nth(index).click()
    if (await shown()) return control
    await folds.nth(index).click()
  }
  throw new Error(`No ribbon control ${command}`)
}
