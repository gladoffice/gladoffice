// SPDX-License-Identifier: Apache-2.0
// Save As › Save as type in Docs, and doc/odt/rtf without the converter
// (docs/spec/docs-format-entry.md). With the converter, docs-converter.spec.ts covers them.
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { expect, test } from '@playwright/test'
import JSZip from 'jszip'
import { strFromU8, unzipSync } from 'fflate'
import { buildBlankDocx } from '@gladoffice/docx-engine'
import { buildDocx } from '../../packages/docx-engine/tests/helpers/build-docx'
import { openRibbonTab } from './docs-ribbon-helpers'
import {
  converterAvailable,
  dropFile,
  editor,
  fallbackFileApis,
  fileMenuItem,
  menuEntries,
  pickMenu,
  repoRoot,
  saveDownload,
  SAVE_ITEM,
} from './helpers'

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
const PROBE = 'GladOffice Save As probe'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

async function typedDocument(page: import('@playwright/test').Page) {
  await dropFile(page, 'Formats.docx', Buffer.from(await buildBlankDocx()), DOCX)
  const frame = await editor(page, 'docs')
  const content = frame.locator('.editor-scroll .tiptap').first()
  await content.click()
  await content.pressSequentially(PROBE)
  await expect(content).toContainText(PROBE)
  return frame
}

for (const [format, check] of [
  ['md', (text: string) => expect(text.trim()).toBe(PROBE)],
  ['txt', (text: string) => expect(text).toBe(`${PROBE}\n`)],
  [
    'html',
    (text: string) => {
      expect(text).toMatch(/^<!doctype html>/)
      expect(text).toContain(`<p>${PROBE}</p>`)
      expect(text).toContain('<title>Formats</title>')
    },
  ],
] as const)
  test(`docx saves as ${format} with the right content and keeps its tab`, async ({
    page,
  }, info) => {
    await typedDocument(page)
    const saved = await saveDownload(page, info, `Formats.${format}`, format)
    expect(saved.download.suggestedFilename()).toBe(`Formats.${format}`)
    check(new TextDecoder().decode(saved.bytes))
    // a text type is written as a copy: the tab keeps the docx (docs/spec/shell.md)
    const tab = page.locator('.tab[aria-selected="true"]')
    await expect(tab).toContainText('Formats.docx')
    const kept = await editor(page, 'docs')
    await expect(kept.locator('.editor-scroll .tiptap').first()).toContainText(PROBE)
    // and a later Save As offers the docx again and writes it
    const again = await saveDownload(page, info, 'Formats-again.docx')
    expect(again.download.suggestedFilename()).toBe('Formats.docx')
    const zip = await JSZip.loadAsync(again.bytes)
    expect(await zip.file('word/document.xml')!.async('string')).toContain(PROBE)
  })

for (const format of ['md', 'html'])
  test(`a docx saved as ${format} has its notes, linked with their marks`, async ({
    page,
  }, info) => {
    const notes = await readFile(resolve(repoRoot, 'fixtures/docs/12-footnotes-endnotes.docx'))
    await dropFile(page, 'Notes.docx', notes, DOCX)
    const frame = await editor(page, 'docs')
    await expect(frame.locator('.editor-scroll .tiptap').first()).toContainText('Notes and Sources')
    const saved = await saveDownload(page, info, `Notes.${format}`, format)
    const text = new TextDecoder().decode(saved.bytes)
    const parts =
      format === 'md'
        ? ['Cell with a footnote[^6]', '[^6]: A footnote referenced from', '[^i]: ']
        : ['<sup id="ref-6"><a href="#note-6">6</a></sup>', '<li id="note-6">', '<li id="note-i">']
    for (const part of parts) expect(text.split(part), part).toHaveLength(2)
  })

test('a docx with a header and a comment saved as Markdown keeps its tab, header and comment', async ({
  page,
}, info) => {
  const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
  const bytes = await buildDocx({
    bodyXml:
      '<w:p><w:commentRangeStart w:id="0"/><w:r><w:t>Reviewed body text</w:t></w:r>' +
      '<w:commentRangeEnd w:id="0"/><w:r><w:commentReference w:id="0"/></w:r></w:p>',
    extraRels:
      '<Relationship Id="rIdHeader" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/>' +
      '<Relationship Id="rIdComments" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments" Target="comments.xml"/>',
    sectPrExtra: '<w:headerReference w:type="default" r:id="rIdHeader"/>',
    extraParts: [
      {
        path: 'word/header1.xml',
        contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml',
        xml: `<w:hdr xmlns:w="${W}"><w:p><w:r><w:t>Kept header</w:t></w:r></w:p></w:hdr>`,
      },
      {
        path: 'word/comments.xml',
        contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml',
        xml: `<w:comments xmlns:w="${W}"><w:comment w:id="0" w:author="Ada" w:date="2026-01-01T00:00:00Z"><w:p><w:r><w:t>Kept comment</w:t></w:r></w:p></w:comment></w:comments>`,
      },
    ],
  })
  await dropFile(page, 'Reviewed.docx', Buffer.from(bytes), DOCX)
  const frame = await editor(page, 'docs')
  const content = frame.locator('.editor-scroll .tiptap').first()
  await expect(content).toContainText('Reviewed body text')
  const header = frame.locator('.page-wrap .page-hf-header').first()
  await expect(header).toContainText('Kept header')
  await openRibbonTab(frame, 'review')
  await frame.getByRole('button', { name: 'Show Comments', exact: true }).click()
  await expect(frame.locator('.comment-text')).toHaveText(['Kept comment'])

  const saved = await saveDownload(page, info, 'Reviewed.md', 'md')
  expect(saved.download.suggestedFilename()).toBe('Reviewed.md')
  expect(saved.bytes.toString('utf8')).toContain('Reviewed body text')
  // the copy holds neither; the tab keeps its file, header and comment
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('Reviewed.docx')
  const kept = await editor(page, 'docs')
  await expect(kept.locator('.editor-scroll .tiptap').first()).toContainText('Reviewed body text')
  await expect(kept.locator('.page-wrap .page-hf-header').first()).toContainText('Kept header')
  await expect(kept.locator('.comment-text')).toHaveText(['Kept comment'])

  // a later Save writes the docx, with both
  const download = page.waitForEvent('download')
  await fileMenuItem(page, SAVE_ITEM)
  const docx = await download
  expect(docx.suggestedFilename()).toBe('Reviewed.docx')
  const path = info.outputPath('Reviewed-saved.docx')
  await docx.saveAs(path)
  const zip = await JSZip.loadAsync(await readFile(path))
  const files = Object.keys(zip.files)
  const header1 = files.find((name) => /^word\/header\d*\.xml$/.test(name))
  expect(header1).toBeDefined()
  expect(await zip.file(header1!)!.async('string')).toContain('Kept header')
  expect(await zip.file('word/comments.xml')!.async('string')).toContain('Kept comment')
})

test('docx saves as dotx with the template content type and keeps its tab', async ({
  page,
}, info) => {
  await typedDocument(page)
  const saved = await saveDownload(page, info, 'Formats.dotx', 'dotx')
  expect(saved.download.suggestedFilename()).toBe('Formats.dotx')
  const zip = await JSZip.loadAsync(saved.bytes)
  expect(await zip.file('[Content_Types].xml')!.async('string')).toContain(
    'wordprocessingml.template.main+xml',
  )
  expect(await zip.file('word/document.xml')!.async('string')).toContain(PROBE)
  // a copy: the tab keeps its own file (docs/spec/shell.md, Save as type)
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('Formats.docx')
})

test('docx saves as a .gladdoc copy; a .gladdoc opens and saves with its ids', async ({
  page,
}, info) => {
  test.slow()
  // the package read with a plain ZIP reader: `mimetype` first, the body as text lines
  const body = (bytes: Uint8Array) => {
    const entries = unzipSync(bytes)
    expect(Object.keys(entries)[0]).toBe('mimetype')
    expect(strFromU8(entries.mimetype!)).toBe('application/vnd.gladoffice.document+zip')
    return strFromU8(entries['text/document.gdt']!)
  }
  await typedDocument(page)
  const saved = await saveDownload(page, info, 'Formats.gladdoc', 'gladdoc')
  expect(saved.download.suggestedFilename()).toBe('Formats.gladdoc')
  expect(body(saved.bytes)).toContain(PROBE)
  // a copy: the tab keeps its own file, and the written package opens on its own
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('Formats.docx')
  await dropFile(
    page,
    'Formats.gladdoc',
    Buffer.from(saved.bytes),
    'application/vnd.gladoffice.document+zip',
  )
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('Formats.gladdoc')
  const reopened = await editor(page, 'docs')
  const content = reopened.locator('.editor-scroll .tiptap').first()
  await expect(content).toContainText(PROBE)
  // an edit saves as .gladdoc again, keeping the paragraph's id
  const ids = (bytes: Uint8Array) =>
    body(bytes)
      .split('\n')
      .flatMap((line) => /^([0-9a-z]{8}) /.exec(line)?.[1] ?? [])
  await content.press('End')
  await content.pressSequentially(' more')
  const download = page.waitForEvent('download')
  await fileMenuItem(page, SAVE_ITEM)
  const again = await download
  expect(again.suggestedFilename()).toBe('Formats.gladdoc')
  const path = info.outputPath('Formats-again.gladdoc')
  await again.saveAs(path)
  const bytes = new Uint8Array(await readFile(path))
  expect(ids(bytes)).toEqual(ids(saved.bytes))
  expect(body(bytes)).toContain('more')
})

test('the Save as type chooser cancels cleanly and names what a format loses', async ({ page }) => {
  const frame = await typedDocument(page)
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: /^Save As…/ }).click()
  const chooser = page.locator('#save-format-dialog')
  await expect(chooser).toBeVisible()
  await expect(chooser.locator('.save-format-field')).toHaveAttribute('data-value', 'docx')
  await expect(chooser.locator('.save-format-notice')).toHaveText('')
  await pickMenu(chooser, 'txt')
  await expect(chooser.locator('.save-format-notice')).toContainText('formatting')
  // doc, odt and rtf are listed only when the converter can write them here
  // the .gladdoc folder only where the browser can write folders (docs/spec/gladdoc.md)
  const folders = (await page.evaluate(() => 'showDirectoryPicker' in window))
    ? ['GladOffice Document Folder (.gladdoc)']
    : []
  const converted = (await converterAvailable(page))
    ? ['Word 97–2003 Document (.doc)', 'OpenDocument Text (.odt)', 'Rich Text Format (.rtf)']
    : []
  await expect
    .poll(async () => (await menuEntries(chooser)).map((entry) => entry.label))
    .toEqual([
      'Word Document (.docx)',
      'Word Macro-Enabled Document (.docm)',
      'Word Template (.dotx)',
      'Word Macro-Enabled Template (.dotm)',
      'GladOffice Document (.gladdoc)',
      ...folders,
      ...converted,
      'Plain Text (.txt)',
      'Markdown (.md)',
      'Web Page (.html)',
    ])
  await chooser.getByRole('button', { name: 'Cancel' }).click()
  await expect(chooser).toBeHidden()
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('Formats.docx')
  await expect(page.locator('.notice-error')).toHaveCount(0)
})

test('after Save As the focus is back in the document', async ({ page }, info) => {
  const frame = await typedDocument(page)
  await saveDownload(page, info, 'Formats.docx', 'docx')
  const content = frame.locator('.editor-scroll .tiptap').first()
  await expect(content).toBeFocused()
  // the next keys go to the document: undo takes back the typed text
  await page.keyboard.press('ControlOrMeta+z')
  await expect(content).not.toContainText(PROBE)
})

for (const [extension, mime] of [
  ['rtf', 'application/rtf'],
  ['odt', 'application/vnd.oasis.opendocument.text'],
] as const)
  test(`${extension} shows the unavailable converter message cleanly`, async ({ page }) => {
    test.skip(await converterAvailable(page), 'the converter is available here')
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await dropFile(page, `Legacy.${extension}`, Buffer.from('{\\rtf1 Legacy}'), mime)
    const panel = page.locator('.editor-panel:not([hidden]) .editor-error')
    await expect(panel).toBeVisible()
    await expect(panel).toContainText(
      'This format needs the document converter, which is not available in this build.',
    )
    expect(errors).toEqual([])
  })
