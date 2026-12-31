// SPDX-License-Identifier: Apache-2.0
// A menu's Paste reads the system clipboard, a page script never does
// (docs/spec/desktop-electron.md, Permissions).
import {
  expect,
  test,
  type ElectronApplication,
  type FrameLocator,
  type Page,
} from '@playwright/test'
import { editor, homeCardName, type EditorRoot } from '../web/helpers'
import { api, gridPoint } from '../web/sheets-nightly-helpers'
import { homeReady } from './desktop-helpers'
import { launchApp } from './electron'

const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

const openNew = async (page: Page, action: string, kind: 'design' | 'sheets' | 'svg') => {
  await homeReady(page)
  await page.getByRole('link', { name: homeCardName(action) }).click()
  return editor(page, kind)
}
const copyPicture = (app: ElectronApplication) =>
  app.evaluate(
    ({ clipboard, ClipboardItem }, png) =>
      clipboard.write([
        new ClipboardItem({
          'image/png': new Blob([Buffer.from(png, 'base64')], { type: 'image/png' }),
        }),
      ]),
    PNG,
  )
/** what a script of the editor's page gets when it asks for the clipboard */
const scriptReads = (root: EditorRoot) =>
  root
    .locator('.menu-bar, .artboard-viewport')
    .first()
    .evaluate(() =>
      navigator.clipboard.readText().then(
        (text) => `read: ${text}`,
        (error: Error) => error.name,
      ),
    )

test("Design's menu pastes what another program copied, and no script reads it", async () => {
  const launched = await launchApp()
  try {
    const { page, app } = launched
    const design = await openNew(page, 'New Design', 'design')
    await app.evaluate(({ clipboard }) => clipboard.writeText('From another program'))
    const texts = design.locator('.artboard-page-shell [data-el-type="text"]')
    const canvas = design.locator('.artboard-viewport')
    await canvas.click({ button: 'right', position: { x: 10, y: 10 } })
    const paste = design.locator('[data-command="canvas.paste"]')
    await expect(paste).toBeVisible()
    expect(await scriptReads(design)).toBe('NotAllowedError')
    await paste.click()
    await expect(texts.last()).toContainText('From another program')
    // the click was for that one read
    expect(await scriptReads(design)).toBe('NotAllowedError')
  } finally {
    await launched.close()
  }
})

test("the Sheets grid's right-click Paste pastes what another program copied", async () => {
  const launched = await launchApp()
  try {
    const { page, app } = launched
    // `api` reads the grid through the debug hooks, which must be on before a workbook opens; the
    // app's window is already loading, and with it perhaps the spare Sheets frame: loaded again
    await page.addInitScript(() => {
      ;(window as Window & { __gladofficeDebugHooks?: boolean }).__gladofficeDebugHooks = true
    })
    await page.reload()
    const sheet = (await openNew(page, 'New Sheet', 'sheets')) as FrameLocator
    // while the workbook opens the frame is inert and takes no clicks
    await expect(sheet.locator('main.app-shell')).toHaveAttribute('aria-busy', 'false')
    await app.evaluate(({ clipboard }) => clipboard.writeText('From another program'))
    const cell = await gridPoint(sheet, { row: 1, column: 1 })
    await page.mouse.click(cell.x, cell.y)
    await page.mouse.click(cell.x, cell.y, { button: 'right' })
    // Univer's own item: the name comes from our patch of @univerjs/ui
    await sheet.locator('[data-command="univer.command.paste"]').click()
    await expect
      .poll(() =>
        api(sheet, "return api.getActiveWorkbook().getActiveSheet().getRange('B2').getValue()"),
      )
      .toBe('From another program')
  } finally {
    await launched.close()
  }
})

test('SVG Vector’s Edit › Paste places the picture another program copied', async () => {
  const launched = await launchApp()
  try {
    const { page, app } = launched
    const svg = await openNew(page, 'New SVG Vector', 'svg')
    await copyPicture(app)
    // on the drawing itself: the Layers tab is closed in a new one
    const pictures = svg.locator('image[href^="data:image/png"]')
    await expect(pictures).toHaveCount(0)
    await svg.getByRole('button', { name: 'Edit', exact: true }).click()
    await svg.locator('[data-command="svg.edit.paste"]').click()
    await expect(pictures).toHaveCount(1)
  } finally {
    await launched.close()
  }
})

test('Paste run from command search pastes what another program copied', async () => {
  const launched = await launchApp()
  try {
    const { page, app } = launched
    const svg = await openNew(page, 'New SVG Vector', 'svg')
    await copyPicture(app)
    const pictures = svg.locator('image[href^="data:image/png"]')
    const field = svg.locator('.gladoffice-command-search-field')
    const paste = svg.locator('[data-search-id="svg.edit.paste"]')
    for (const run of [
      () => paste.locator('.gladoffice-command-search-run').click(),
      () => field.press('Shift+Enter'),
    ]) {
      const before = await pictures.count()
      await svg.locator('[data-command="quick.search"]').click()
      // not the first row: Copy and Cut stand before it
      await field.fill('clipboard')
      await paste.hover()
      await expect(paste).toHaveAttribute('aria-selected', 'true')
      await run()
      await expect(pictures).toHaveCount(before + 1)
    }
    expect(await scriptReads(svg)).toBe('NotAllowedError')
  } finally {
    await launched.close()
  }
})
