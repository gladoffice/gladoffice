// SPDX-License-Identifier: Apache-2.0
// Undo and reopen paths that the feature specs leave out (docs/spec/pdf-parity-plan.md,
// "Acceptance (2026-10-11)"): flat-form marks (PDF-116), paper size (PDF-130),
// decoration removal (PDF-137) and text edits across Save (‡).
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { ANNOT, readAnnotations } from '../../apps/pdf/src/engine/pdfium/annots'
import { readDecorationGroups } from '../../apps/pdf/src/engine/pdfium/decoration-groups'
import { extractDocumentText, extractPageText } from '../../apps/pdf/src/engine/pdfium/text'
import { closeActive, fallbackFileApis, saveDownload } from './helpers'
import { inspectPdf, openPdf, saveAndReopenPdf, subsetPdf } from './pdf-helpers'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

async function undo(page: Page, frame: FrameLocator, redo = false) {
  await frame.getByTestId('page-stage').focus()
  await page.keyboard.press(redo ? 'ControlOrMeta+Shift+z' : 'ControlOrMeta+z')
  await expect(frame.getByTestId('busy')).toHaveCount(0)
}

const stampRects = (bytes: Uint8Array) =>
  inspectPdf(bytes, (doc) =>
    readAnnotations(doc, 0)
      .filter((annotation) => annotation.subtype === ANNOT.STAMP)
      .map((annotation) => annotation.rect),
  )

test('PDF check mark undoes, redoes, saves, and after reopening moves and deletes', async ({
  page,
}, info) => {
  const frame = await openPdf(page)
  const stamps = frame.locator('[data-testid^="annot-0-"][data-subtype="13"]')
  await frame.getByTestId('tab-forms').click()
  await frame.getByTestId('forms-check').click()
  const box = (await frame.getByTestId('page-0').boundingBox())!
  await page.mouse.click(box.x + 120, box.y + 200)
  await expect(stamps).toHaveCount(1)
  await undo(page, frame)
  await expect(stamps).toHaveCount(0)
  await undo(page, frame, true)
  await expect(stamps).toHaveCount(1)

  const saved = await saveAndReopenPdf(page, info, 'check-mark.pdf')
  const [placed] = await stampRects(saved.bytes)
  expect(placed!.right - placed!.left).toBeCloseTo(24, 1)
  const reopened = saved.frame
  const mark = reopened.locator('[data-testid^="annot-0-"][data-subtype="13"]')
  await expect(mark).toHaveCount(1)
  // The Hand tool (the default) moves annotations; Select is for page text.
  await expect(reopened.getByTestId('tool-hand')).toHaveAttribute('aria-pressed', 'true')
  const at = (await mark.boundingBox())!
  await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2)
  await page.mouse.down()
  await page.mouse.move(at.x + at.width / 2 + 80, at.y + at.height / 2, { steps: 8 })
  await page.mouse.up()
  await expect(page.locator('.tab[aria-selected="true"]')).toHaveClass(/is-dirty/)
  const moved = await saveDownload(page, info, 'check-moved.pdf')
  const [after] = await stampRects(moved.bytes)
  expect(after!.left).toBeGreaterThan(placed!.left + 20)
  expect(after!.right - after!.left).toBeCloseTo(24, 1)

  await mark.click()
  await page.keyboard.press('Delete')
  await expect(mark).toHaveCount(0)
  const removed = await saveDownload(page, info, 'check-removed.pdf')
  expect(await stampRects(removed.bytes)).toEqual([])
})

test('PDF paper size undoes to the original page size after Save As', async ({ page }, info) => {
  const frame = await openPdf(page)
  await frame.getByTestId('tab-pages').click()
  await frame.getByTestId('layout-page-size').click()
  const dialog = frame.getByTestId('page-tools-dialog')
  await dialog.getByTestId('page-tools-paper').click()
  await dialog.locator('[role="option"][data-value="A5"]').click()
  await dialog.getByRole('button', { name: 'Apply', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(frame.getByTestId('busy')).toHaveCount(0)
  const resized = await saveDownload(page, info, 'a5.pdf')
  const size = (bytes: Uint8Array) =>
    inspectPdf(bytes, (doc) =>
      Array.from({ length: doc.pageCount }, (_, index) => doc.pageInfo(index)),
    )
  for (const page of await size(resized.bytes))
    expect(page).toMatchObject({ width: 420, height: 595 })
  await undo(page, frame)
  // Undo reopens the document without a busy overlay; Redo is offered once it is through
  await expect(frame.locator('[data-command="quick.redo"]')).toBeEnabled()
  const undone = await saveDownload(page, info, 'a5-undone.pdf')
  for (const page of await size(undone.bytes))
    expect(page).toMatchObject({ width: 595, height: 842 })
})

test('PDF decoration removal undoes back to the removed group and reopens', async ({
  page,
}, info) => {
  const frame = await openPdf(page)
  await frame.getByTestId('tab-pages').click()
  await frame.getByRole('button', { name: 'Watermark', exact: true }).click()
  await frame.getByTestId('watermark-text').fill('Undo marker')
  await frame.getByTestId('watermark-submit').click()
  await expect(frame.getByRole('dialog')).toHaveCount(0)
  const marked = await saveDownload(page, info, 'marked.pdf')
  const [group] = await inspectPdf(marked.bytes, readDecorationGroups)
  await frame.locator(`[data-decoration-id="${group!.id}"]`).first().click()
  await frame
    .getByTestId('decoration-selection')
    .getByRole('button', { name: 'Remove', exact: true })
    .first()
    .click()
  await expect(frame.getByTestId('busy')).toHaveCount(0)
  await expect(frame.locator(`[data-decoration-id="${group!.id}"]`)).toHaveCount(0)
  await undo(page, frame)
  await expect(frame.locator(`[data-decoration-id="${group!.id}"]`).first()).toBeAttached()
  const restored = await saveDownload(page, info, 'marked-restored.pdf')
  expect((await inspectPdf(restored.bytes, readDecorationGroups)).map((g) => g.id)).toEqual([
    group!.id,
  ])
  expect((await inspectPdf(restored.bytes, extractDocumentText)).join('\n')).toContain(
    'Undo marker',
  )
  await closeActive(page)
  const reopened = await openPdf(page, restored.path)
  await reopened.getByTestId('tab-pages').click()
  await expect(reopened.locator(`[data-decoration-id="${group!.id}"]`).first()).toBeAttached()
})

test('PDF text edit undoes after Save and the next Save writes the original text', async ({
  page,
}, info) => {
  const frame = await openPdf(page, subsetPdf)
  await frame.getByTestId('tab-edit').click()
  const run = frame.locator('[data-testid^="pdf-editor-run-"]').first()
  await expect(run).toContainText('quick brown fox')
  await run.click()
  await page.keyboard.press('End')
  await page.keyboard.type(' the fox')
  await page.keyboard.press('Escape')
  const tab = page.locator('.tab[aria-selected="true"]')
  await expect(tab).toHaveClass(/is-dirty/)
  const text = (bytes: Uint8Array) => inspectPdf(bytes, (doc) => extractPageText(doc, 0))

  const edited = await saveDownload(page, info, 'edited.pdf')
  expect(await text(edited.bytes)).toContain('the fox')
  await expect(tab).not.toHaveClass(/is-dirty/)

  await undo(page, frame)
  await expect(run).not.toContainText('the fox')
  await expect(tab).toHaveClass(/is-dirty/)
  const undone = await saveDownload(page, info, 'undone.pdf')
  expect(await text(undone.bytes)).toContain('quick brown fox')
  expect(await text(undone.bytes)).not.toContain('the fox')

  await undo(page, frame, true)
  await expect(run).toContainText('the fox')
  const redone = await saveDownload(page, info, 'redone.pdf')
  expect(await text(redone.bytes)).toContain('the fox')
})
