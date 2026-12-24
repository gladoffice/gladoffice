// SPDX-License-Identifier: Apache-2.0
// docs/spec/docs-encrypted-files.md, Sheets and Slides, Old formats: a password-protected
// workbook or deck asks for its password and keeps it; a file that cannot open says why.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import {
  closeActive,
  converterManifest,
  dropFile,
  editor,
  fallbackFileApis,
  insertSlideShape,
  repoRoot,
  saveDownload,
} from './helpers'

// context.route sees no request a service worker makes in Firefox and WebKit
test.use({ serviceWorkers: 'block' })
test.slow()

// the fixtures' password (e2e/fixtures/protected/README.md)
const PASSWORD = 'GladOffice pässwörd 1'
const COMPOUND = [0xd0, 0xcf, 0x11, 0xe0]
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
const PPTX = 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
const read = (file: string) => readFileSync(resolve(repoRoot, file))
const failure = (page: Page) => page.locator('.editor-panel:not([hidden]) .editor-error p')

/** Answers the password prompt that shows before the editor mounts. */
async function unlock(page: Page, kind: 'sheets' | 'slides', password: string) {
  const dialog = page
    .frameLocator(`iframe[data-editor-kind="${kind}"]`)
    .last()
    .locator('.pwd-dialog')
  await expect(dialog).toBeVisible()
  await dialog.locator('input').fill(password)
  await dialog.locator('.gladoffice-dialog-primary').click()
  return dialog
}

/** The grid's debug API (on in tests) */
interface Book {
  getActiveSheet(): { getRange(range: string): { getValue(): unknown } }
  setActiveRange(range: unknown): void
}
type Debug = Window & {
  __gladofficeDebug?: { univerAPI?: { getActiveWorkbook(): Book | null } }
}

/** A cell's value; undefined until the workbook is there. */
const cell = (frame: FrameLocator, ref: string) =>
  frame.locator('body').evaluate((_, at) => {
    const book = (window as Debug).__gladofficeDebug?.univerAPI?.getActiveWorkbook()
    return book?.getActiveSheet().getRange(at).getValue()
  }, ref)

/** Selects a cell, ready for typing. */
async function select(frame: FrameLocator, ref: string) {
  await frame.locator('body').evaluate((_, at) => {
    const book = (window as Debug).__gladofficeDebug!.univerAPI!.getActiveWorkbook()!
    book.setActiveRange(book.getActiveSheet().getRange(at))
  }, ref)
  await frame.locator('#univer-container [contenteditable="true"]').first().focus()
}

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

test('a protected xlsx opens after its password and saves protected', async ({ page }, info) => {
  const fixture = read('e2e/fixtures/protected/book.xlsx')
  await dropFile(page, 'Budget.xlsx', fixture, XLSX)
  const dialog = await unlock(page, 'sheets', 'not the password')
  await expect(dialog.locator('.fld-error')).toBeVisible()
  await unlock(page, 'sheets', PASSWORD)
  const frame = await editor(page, 'sheets')
  await expect.poll(() => cell(frame, 'C3')).toBe(6)

  const untouched = await saveDownload(page, info, 'untouched.xlsx')
  expect(untouched.bytes.equals(fixture)).toBe(true)

  await select(frame, 'E1')
  await page.keyboard.type('Edited')
  await page.keyboard.press('Enter')
  await expect.poll(() => cell(frame, 'E1')).toBe('Edited')
  const saved = await saveDownload(page, info, 'edited.xlsx')
  expect([...saved.bytes.subarray(0, 4)]).toEqual(COMPOUND)

  await closeActive(page)
  await dropFile(page, 'Reopened.xlsx', saved.bytes, XLSX)
  await unlock(page, 'sheets', PASSWORD)
  const again = await editor(page, 'sheets')
  await expect.poll(() => cell(again, 'E1')).toBe('Edited')
})

test('a protected pptx opens after its password and saves protected', async ({ page }, info) => {
  await dropFile(page, 'Talk.pptx', read('e2e/fixtures/protected/deck.pptx'), PPTX)
  await unlock(page, 'slides', PASSWORD)
  const frame = await editor(page, 'slides')
  const shapes = frame.locator('[data-artboard-page]:not([data-page-thumb] *) [data-el-id]')
  await expect(frame.getByText('Quarterly numbers').first()).toBeVisible()
  const before = await shapes.count()
  await frame.getByRole('button', { name: 'Elements', exact: true }).first().click()
  await insertSlideShape(frame, 'rect')
  await expect(shapes).toHaveCount(before + 1)
  const saved = await saveDownload(page, info, 'talk.pptx')
  expect([...saved.bytes.subarray(0, 4)]).toEqual(COMPOUND)

  await closeActive(page)
  await dropFile(page, 'Reopened.pptx', saved.bytes, PPTX)
  await unlock(page, 'slides', PASSWORD)
  const again = await editor(page, 'slides')
  await expect(again.getByText('Quarterly numbers').first()).toBeVisible()
  await expect(
    again.locator('[data-artboard-page]:not([data-page-thumb] *) [data-el-id]'),
  ).toHaveCount(before + 1)
})

test('a protected xltx asks for its password and opens as a new workbook', async ({
  page,
}, info) => {
  await dropFile(page, 'Budget.xltx', read('e2e/fixtures/protected/book.xlsx'), XLSX)
  await unlock(page, 'sheets', PASSWORD)
  const frame = await editor(page, 'sheets')
  await expect.poll(() => cell(frame, 'C3')).toBe(6)
  const saved = await saveDownload(page, info, 'budget.xlsx')
  expect(saved.download.suggestedFilename()).toBe('Budget.xlsx')
  expect([...saved.bytes.subarray(0, 4)]).toEqual(COMPOUND)
})

test('cancelling the password names the reason in the tab', async ({ page }) => {
  await dropFile(page, 'Budget.xlsx', read('e2e/fixtures/protected/book.xlsx'), XLSX)
  const frame = page.frameLocator('iframe[data-editor-kind="sheets"]').last()
  await frame.locator('.pwd-dialog [data-close]').click()
  await expect(failure(page)).toHaveText('The document was not opened: it needs its password.')
})

const OLD = [
  ['Old.doc', 'packages/file-parse/tests/fixtures/legacy-sample.doc', 'application/msword'],
  ['Old.xls', 'fixtures/generated/styled-workbook.xls', 'application/vnd.ms-excel'],
  [
    'Old.ppt',
    'packages/file-parse/tests/fixtures/legacy-sample.ppt',
    'application/vnd.ms-powerpoint',
  ],
] as const

test('an old format with no connection asks to connect once', async ({ page, context }) => {
  await context.route('**/convert/manifest.json', (route) => route.abort('internetdisconnected'))
  for (const [name, file, mime] of OLD) {
    await dropFile(page, name, read(file), mime)
    await expect(failure(page), name).toContainText('Connect to the internet once to download it')
    await closeActive(page)
  }
})

test('an old file with a password says so', async ({ page, request }) => {
  test.skip(!(await converterManifest(request)), 'built without GLADOFFICE_CONVERT_DIR')
  for (const [name, file, mime] of OLD) {
    await dropFile(page, name, locked(read(file)), mime)
    await expect(failure(page), name).toContainText('protected with a password', {
      timeout: 170_000,
    })
    await closeActive(page)
  }
})

/**
 * `file` marked as encrypted where its format says so, its content left as it was: LibreOffice
 * believes an xls's and a doc's mark, but opens a ppt by its content, so that one's first record
 * is made unreadable too, as encryption leaves it.
 */
function locked(file: Buffer): Buffer {
  for (let at = 512; at < file.length; at += 64) {
    // the record after an xls's BOF becomes FilePass
    if (file.readUInt32LE(at) === 0x00100809) file.writeUInt16LE(0x2f, at + 20)
    // a doc's fEncrypted
    else if (file.readUInt16LE(at) === 0xa5ec) file[at + 11]! |= 1
    // a ppt's CurrentUserAtom headerToken
    else if (file.readUInt32LE(at) === 0x0ff60000) file.writeUInt32LE(0xf3d1c4df, at + 12)
    // its DocumentContainer
    else if (file.readUInt32LE(at) === 0x03e8000f) file.fill(0xa5, at, at + 64)
  }
  return file
}
