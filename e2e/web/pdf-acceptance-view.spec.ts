// SPDX-License-Identifier: Apache-2.0
// PDF-030, PDF-051, PDF-055, PDF-061 and PDF-064 (docs/spec/pdf-parity-plan.md, P01 and
// P02): New PDF beside a dirty tab, the explicit CJK glyph-form choice, the resizable
// sidebar, night display and the collapsible ribbon. View preferences never dirty the
// file and survive a reload.
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { pageTextObjectFonts, extractPageText } from '../../apps/pdf/src/engine/pdfium/text'
import { closeActive, editor, fallbackFileApis, saveDownload } from './helpers'
import { inspectPdf, openPdf, samplePdf, subsetPdf } from './pdf-helpers'
import { printedPixel, stubPrint } from './pdf-acceptance-helpers'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await stubPrint(page)
  await page.goto('/')
})

async function chooseLanguage(page: Page, name: string) {
  await page.locator('#language-button').click()
  await page.getByRole('menuitemradio', { name, exact: true }).click()
}

async function cjkDialog(frame: FrameLocator) {
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame
    .locator('.gladoffice-file-menu-panel')
    .getByRole('menuitem', { name: 'CJK glyph forms', exact: true })
    .click()
  return frame.getByRole('dialog')
}

test('PDF ribbon shows the label Attachments on one line', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1000 })
  const frame = await openPdf(page)
  await frame.getByTestId('tab-pages').click()
  const button = frame.locator('[data-command="ribbon.layout.attachments"]')
  await expect(button).toBeVisible()
  await button.evaluate(() => document.fonts.ready)
  const lines = await button.evaluate((element) => {
    const range = document.createRange()
    range.selectNodeContents(element.querySelector('.caption-wrap')!)
    return new Set([...range.getClientRects()].map(({ top }) => Math.round(top))).size
  })
  expect(lines).toBe(1)
})

test('PDF File New opens a blank tab beside a dirty PDF and its saved page reopens', async ({
  page,
}, info) => {
  const source = await openPdf(page)
  await source.getByTestId('tab-pages').click()
  await source.getByTestId('layout-reverse').click()
  await expect(source.getByTestId('busy')).toHaveCount(0)
  await expect(page.locator('.tab.is-dirty')).toHaveCount(1)
  // The PDF File menu's New command (P01) opens through the shell's new-tab route.
  await source.locator('.gladoffice-file-menu-trigger').click()
  await source
    .locator('.gladoffice-file-menu-panel')
    .getByRole('menuitem', { name: /^New(?! from)/ })
    .click()
  // the new tab first: right after the click `editor()` took the source PDF's panel, still
  // shown, and waited for its File button once that panel was hidden (GitHub's runner)
  await expect(page.locator('.tab')).toHaveCount(2)
  // Named and clean like Home ▸ New PDF: only the edited source tab is dirty.
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('Untitled PDF')
  const blank = await editor(page, 'pdf')
  await expect(blank.getByTestId('page-count')).toContainText('1')
  await expect(page.locator('.tab[aria-selected="true"]')).not.toHaveClass(/is-dirty/)
  await expect(page.locator('.tab.is-dirty')).toHaveCount(1)
  // The source tab keeps its unsaved edit.
  await expect(page.locator('.tab', { hasText: 'sample.pdf' })).toHaveClass(/is-dirty/)
  const saved = await saveDownload(page, info, 'new-blank.pdf')
  expect(await inspectPdf(saved.bytes, (doc) => doc.pageCount)).toBe(1)
  await closeActive(page)
  const reopened = await openPdf(page, saved.path)
  await expect(reopened.getByTestId('page-count')).toContainText('1')
  await expect(page.locator('.tab[aria-selected="true"]')).not.toHaveClass(/is-dirty/)
})

test('PDF explicit Japanese glyph forms win over a Chinese UI and survive a reload', async ({
  page,
}, info) => {
  let frame = await openPdf(page, subsetPdf)
  const dialog = await cjkDialog(frame)
  const select = dialog.getByRole('combobox', { name: 'CJK glyph forms', exact: true })
  await expect(select).toHaveAttribute('value', 'auto')
  await select.click()
  await dialog.locator('[role="option"][data-value="JP"]').click()
  await dialog.getByRole('button', { name: 'Close', exact: true }).last().click()
  await expect(dialog).toHaveCount(0)
  await expect(page.locator('.tab.is-dirty')).toHaveCount(0)

  // Automatic choice would pick Simplified Chinese for a Chinese UI.
  await chooseLanguage(page, '简体中文')
  await expect(frame.locator('html')).toHaveAttribute('lang', /^zh/)
  await frame.getByTestId('tab-edit').click()
  const run = frame.locator('[data-testid^="pdf-editor-run-"]').first()
  await run.click()
  await page.keyboard.press('End')
  await page.keyboard.insertText(' 日本語')
  await expect(run).toContainText('日本語')
  await expect(frame.getByTestId('busy')).toHaveCount(0)
  await chooseLanguage(page, 'English')
  const saved = await saveDownload(page, info, 'japanese-forms.pdf')
  await inspectPdf(saved.bytes, (doc) => {
    expect(extractPageText(doc, 0)).toContain('日本語')
    // subsets of the GladOffice Noto Sans JP only: the Chinese families are never used
    const fonts = pageTextObjectFonts(doc, 0).map((font) => font.baseFont)
    expect(fonts).toContainEqual(expect.stringMatching(/NotoSansJP/))
    expect(fonts.filter((font) => /NotoSans(SC|TC)/.test(font))).toEqual([])
  })

  // The choice is a browser preference: it survives a reload and a new document.
  await closeActive(page)
  await page.reload()
  frame = await openPdf(page, samplePdf)
  const reloaded = await cjkDialog(frame)
  await expect(reloaded.getByRole('combobox', { name: 'CJK glyph forms' })).toHaveAttribute(
    'value',
    'JP',
  )
  await reloaded.getByRole('combobox', { name: 'CJK glyph forms' }).click()
  await reloaded.locator('[role="option"][data-value="auto"]').click()
  await reloaded.getByRole('button', { name: 'Close', exact: true }).last().click()
})

test('PDF sidebar resizes by keyboard and pointer, clamps and restores its width after reload', async ({
  page,
}, info) => {
  let frame = await openPdf(page)
  const separator = frame.getByRole('separator', { name: 'Resize sidebar', exact: true })
  const content = frame.getByTestId('pdf-sidebar-content')
  await separator.focus()
  await page.keyboard.press('Home')
  await expect(separator).toHaveAttribute('aria-valuenow', '120')
  await page.keyboard.press('ArrowRight')
  await expect(separator).toHaveAttribute('aria-valuenow', '130')
  await page.keyboard.press('Shift+ArrowRight')
  await expect(separator).toHaveAttribute('aria-valuenow', '170')
  expect((await content.boundingBox())!.width).toBeCloseTo(170, 0)
  await page.keyboard.press('End')
  const max = Number(await separator.getAttribute('aria-valuemax'))
  expect(max).toBeLessThanOrEqual(320)
  await expect(separator).toHaveAttribute('aria-valuenow', String(max))
  // Pointer drag, clamped to the minimum.
  const handle = (await separator.boundingBox())!
  await page.mouse.move(handle.x + 2, handle.y + handle.height / 2)
  await page.mouse.down()
  // Stay inside the window: past the minimum, not past the browser edge.
  await page.mouse.move(handle.x - 250, handle.y + handle.height / 2, { steps: 8 })
  await page.mouse.up()
  await expect(separator).toHaveAttribute('aria-valuenow', '120')
  await separator.focus()
  await page.keyboard.press('Shift+ArrowRight')
  await page.keyboard.press('Shift+ArrowRight')
  await expect(separator).toHaveAttribute('aria-valuenow', '200')
  await expect(page.locator('.tab.is-dirty')).toHaveCount(0)
  const saved = await saveDownload(page, info, 'sidebar.pdf')
  expect(saved.bytes).toEqual(await readFile(samplePdf))

  await closeActive(page)
  await page.reload()
  frame = await openPdf(page)
  await expect(
    frame.getByRole('separator', { name: 'Resize sidebar', exact: true }),
  ).toHaveAttribute('aria-valuenow', '200')
  expect((await frame.getByTestId('pdf-sidebar-content').boundingBox())!.width).toBeCloseTo(200, 0)
})

test('PDF night display inverts only the screen: saved bytes and printed pixels stay unchanged', async ({
  page,
}, info) => {
  let frame = await openPdf(page)
  const night = frame.getByRole('button', { name: 'Night display', exact: true })
  await expect(night).toHaveAttribute('aria-pressed', 'false')
  await night.click()
  await expect(night).toHaveAttribute('aria-pressed', 'true')
  await expect(frame.locator('[data-pdf-night="true"]')).toHaveCount(1)
  const canvas = frame.getByTestId('page-0').locator('canvas').first()
  await expect
    .poll(() => canvas.evaluate((element) => getComputedStyle(element).filter))
    .toContain('invert')
  await expect(page.locator('.tab.is-dirty')).toHaveCount(0)

  // Print renders document pixels: white paper stays white in night display.
  await page.keyboard.press('ControlOrMeta+p')
  await expect(frame.getByTestId('print-dialog')).toBeVisible()
  await frame.getByTestId('print-submit').click()
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as unknown as { gladofficePdfPrinted: number }).gladofficePdfPrinted,
      ),
    )
    .toBe(1)
  expect((await printedPixel(frame, { x: 500, y: 100 })).slice(0, 3)).toEqual([255, 255, 255])
  await expect
    .poll(() =>
      frame
        .frameLocator('[data-testid="print-frame"]')
        .locator('img.page')
        .first()
        .evaluate((element) => getComputedStyle(element).filter),
    )
    .toBe('none')

  const saved = await saveDownload(page, info, 'night.pdf')
  expect(saved.bytes).toEqual(await readFile(samplePdf))

  // A display preference: it survives reload without touching the file.
  await closeActive(page)
  await page.reload()
  frame = await openPdf(page)
  const restored = frame.getByRole('button', { name: 'Night display', exact: true })
  await expect(restored).toHaveAttribute('aria-pressed', 'true')
  await restored.click()
  await expect(frame.locator('[data-pdf-night="true"]')).toHaveCount(0)
  await expect(page.locator('.tab.is-dirty')).toHaveCount(0)
})

test('PDF active-tab click collapses the ribbon, keeps tool state, and the choice survives reload', async ({
  page,
}, info) => {
  let frame = await openPdf(page)
  const panel = frame.locator('#pdf-ribbon-panel')
  await frame.getByTestId('tool-select').click()
  await expect(frame.getByTestId('tab-home')).toHaveAttribute('aria-selected', 'true')
  await frame.getByTestId('tab-home').click()
  await expect(panel).toBeHidden()
  const toggle = frame.locator('.pdf-ribbon-toggle')
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await expect(toggle).toHaveAccessibleName('Expand ribbon')
  await toggle.click()
  await expect(panel).toBeVisible()
  await expect(frame.getByTestId('tab-home')).toHaveAttribute('aria-selected', 'true')
  await expect(frame.getByTestId('tool-select')).toHaveAttribute('aria-pressed', 'true')
  await toggle.click()
  await expect(panel).toBeHidden()
  // Choosing another tab expands the ribbon on that tab.
  await frame.getByTestId('tab-forms').click()
  await expect(panel).toBeVisible()
  await expect(frame.getByTestId('forms-next')).toBeVisible()
  await frame.getByTestId('tab-forms').click()
  await expect(panel).toBeHidden()
  await expect(page.locator('.tab.is-dirty')).toHaveCount(0)
  const saved = await saveDownload(page, info, 'ribbon.pdf')
  expect(saved.bytes).toEqual(await readFile(samplePdf))

  await closeActive(page)
  await page.reload()
  frame = await openPdf(page)
  await expect(frame.locator('#pdf-ribbon-panel')).toBeHidden()
  await frame.locator('.pdf-ribbon-toggle').click()
  await expect(frame.locator('#pdf-ribbon-panel')).toBeVisible()
})
