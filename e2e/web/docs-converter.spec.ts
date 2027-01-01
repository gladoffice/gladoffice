// SPDX-License-Identifier: Apache-2.0
// Docs with the office converter (docs/spec/docs-format-entry.md): doc, odt and rtf open
// through LibreOffice and save back through it. Runs only on a build made with
// GLADOFFICE_CONVERT_DIR; docs-save-as-formats.spec.ts covers the build without it.
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import JSZip from 'jszip'
import { buildBlankDocx } from '@gladoffice/docx-engine'
import {
  closeActive,
  converterManifest,
  dropFile,
  editor,
  fallbackFileApis,
  menuEntries,
  SAVE_ITEM,
  saveDownload,
} from './helpers'

// the first conversion on a page downloads the Writer module (about 25 MB compressed)
test.slow()
const SLOW = 170_000

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
const PROBE = 'GladOffice converter probe'
const EDIT = 'Edited after reopening'

type Legacy = 'doc' | 'odt' | 'rtf'
const MIME: Record<Legacy, string> = {
  doc: 'application/msword',
  odt: 'application/vnd.oasis.opendocument.text',
  rtf: 'application/rtf',
}

/** The bytes are a file of that format, whatever their content. */
async function expectFormat(format: Legacy, bytes: Uint8Array): Promise<void> {
  if (format === 'doc')
    expect([...bytes.slice(0, 8)]).toEqual([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])
  else if (format === 'rtf') expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe('{\\rtf')
  else {
    expect([...bytes.slice(0, 4)]).toEqual([0x50, 0x4b, 0x03, 0x04])
    const zip = await JSZip.loadAsync(bytes)
    expect(await zip.file('mimetype')!.async('string')).toBe(MIME.odt)
  }
}

test.beforeEach(async ({ page, request }) => {
  test.skip(!(await converterManifest(request)), 'built without GLADOFFICE_CONVERT_DIR')
  // conversions outlast the default action and expect timeouts
  page.setDefaultTimeout(SLOW)
  await fallbackFileApis(page)
  await page.goto('/')
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(true)
})

/** The active Docs tab once it has opened, however long its conversion takes. */
async function docs(page: Page): Promise<FrameLocator> {
  const panel = page.locator('.editor-panel:not([hidden])')
  // the loading screen, or the editor's own conversion progress, until the File menu shows
  await expect(panel.locator('.editor-loading')).toHaveCount(0, { timeout: SLOW })
  await expect(
    page
      .frameLocator('iframe[data-editor-kind="docs"]')
      .last()
      .locator('.gladoffice-file-menu-trigger'),
  ).toBeVisible({ timeout: SLOW })
  return editor(page, 'docs')
}

const content = (frame: FrameLocator) => frame.locator('.editor-scroll .tiptap').first()

/** A new DOCX with the probe typed into it. */
async function typedDocument(page: Page): Promise<FrameLocator> {
  await dropFile(page, 'Formats.docx', Buffer.from(await buildBlankDocx()), DOCX)
  const frame = await docs(page)
  await content(frame).click()
  await content(frame).pressSequentially(PROBE)
  await expect(content(frame)).toContainText(PROBE)
  return frame
}

/** Save As ‹format› from a typed DOCX: the saved file's bytes. */
async function savedAs(page: Page, info: import('@playwright/test').TestInfo, format: Legacy) {
  await typedDocument(page)
  const saved = await saveDownload(page, info, `Formats.${format}`, format)
  expect(saved.download.suggestedFilename()).toBe(`Formats.${format}`)
  return saved.bytes
}

test.describe('with a late manifest', () => {
  // the delayed manifest below must reach the test's route, not the service worker
  test.use({ serviceWorkers: 'block' })
  test('Save as type lists doc, odt and rtf when the converter is present', async ({ page }) => {
    // even when the editor's converter check answers late (Firefox once lost this race)
    await page.route(/\/convert\/manifest\.json$/, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 2_000))
      await route.continue()
    })
    const frame = await typedDocument(page)
    await frame.locator('.gladoffice-file-menu-trigger').click()
    await frame.getByRole('menuitem', { name: /^Save As…/ }).click()
    const chooser = page.locator('#save-format-dialog')
    await expect(chooser).toBeVisible()
    // the .gladdoc folder only where the browser can write folders (docs/spec/gladdoc.md)
    const folders = (await page.evaluate(() => 'showDirectoryPicker' in window))
      ? ['GladOffice Document Folder (.gladdoc)']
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
        'Word 97–2003 Document (.doc)',
        'OpenDocument Text (.odt)',
        'Rich Text Format (.rtf)',
        'Plain Text (.txt)',
        'Markdown (.md)',
        'Web Page (.html)',
      ])
    await chooser.getByRole('button', { name: 'Cancel' }).click()
    await expect(chooser).toBeHidden()
  })
})

for (const format of ['doc', 'odt', 'rtf'] as const)
  test(`docx saves as ${format} through the converter and the copy opens with its text`, async ({
    page,
  }, info) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    const bytes = await savedAs(page, info, format)
    await expectFormat(format, bytes)
    if (format === 'rtf') expect(new TextDecoder().decode(bytes)).toContain(PROBE)
    if (format === 'odt')
      expect(await (await JSZip.loadAsync(bytes)).file('content.xml')!.async('string')).toContain(
        PROBE,
      )
    // a copy: the tab keeps its own file (docs/spec/shell.md, Save as type)
    await expect(page.locator('.tab[aria-selected="true"]')).toContainText('Formats.docx')
    // and the saved file opens on its own
    await dropFile(page, `Reopened.${format}`, bytes, MIME[format])
    await expect(content(await docs(page))).toContainText(PROBE)
    expect(errors).toEqual([])
  })

/** The text a saved file holds: Word 97 stores it as UTF-16 or as single bytes. */
async function textOf(format: 'doc' | 'odt', bytes: Uint8Array): Promise<string> {
  if (format === 'odt') return (await JSZip.loadAsync(bytes)).file('content.xml')!.async('string')
  return Buffer.from(bytes).toString('utf16le') + Buffer.from(bytes).toString('latin1')
}

/**
 * A file of that format made through the app, opened, edited and saved with Save (its
 * own format): the saved file.
 */
async function editedAndSaved(
  page: Page,
  info: import('@playwright/test').TestInfo,
  format: 'doc' | 'odt',
) {
  const source = await savedAs(page, info, format)
  // the typed docx stays unsaved: its Save As wrote a copy
  await closeActive(page)
  await page.locator('#close-dialog').getByRole('button', { name: 'Discard' }).click()
  await dropFile(page, `Legacy.${format}`, source, MIME[format])
  const frame = await docs(page)
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText(`Legacy.${format}`)
  await expect(content(frame)).toContainText(PROBE)
  await content(frame).click()
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.press('Enter')
  await page.keyboard.type(EDIT)
  await expect(content(frame)).toContainText(EDIT)
  // Save As keeps the file's own format
  const saved = await saveDownload(page, info, `Legacy-saved.${format}`)
  expect(saved.download.suggestedFilename()).toBe(`Legacy.${format}`)
  return saved.bytes
}

for (const format of ['doc', 'odt'] as const) {
  test(`a ${format} file opens, edits and saves as ${format}`, async ({ page }, info) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    const saved = await editedAndSaved(page, info, format)
    await expectFormat(format, saved)
    const text = await textOf(format, saved)
    expect(text).toContain(PROBE)
    expect(text).toContain(EDIT)
    expect(errors).toEqual([])
  })

  test(`a ${format} file edited and saved reopens with its text`, async ({ page }, info) => {
    const saved = await editedAndSaved(page, info, format)
    await closeActive(page)
    await dropFile(page, `Again.${format}`, saved, MIME[format])
    const again = content(await docs(page))
    await expect(again).toContainText(PROBE)
    await expect(again).toContainText(EDIT)
  })
}

test('an .odt with a hidden section keeps its text hidden through an edit and a save', async ({
  page,
}, info) => {
  const ns = ['office', 'text']
    .map((name) => `xmlns:${name}="urn:oasis:names:tc:opendocument:xmlns:${name}:1.0"`)
    .join(' ')
  const zip = new JSZip()
  zip.file('mimetype', MIME.odt, { compression: 'STORE' })
  zip.file(
    'content.xml',
    `<office:document-content ${ns} office:version="1.3"><office:automatic-styles/><office:body>` +
      `<office:text><text:p>${PROBE}</text:p><text:section text:name="Prices" text:display="none">` +
      '<text:p>Secret price</text:p></text:section><text:p>End</text:p>' +
      '</office:text></office:body></office:document-content>',
  )
  zip.file(
    'META-INF/manifest.xml',
    '<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0">' +
      `<manifest:file-entry manifest:full-path="/" manifest:media-type="${MIME.odt}"/>` +
      '<manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/>' +
      '</manifest:manifest>',
  )
  await dropFile(page, 'Hidden.odt', await zip.generateAsync({ type: 'nodebuffer' }), MIME.odt)
  const frame = await docs(page)
  await expect(content(frame)).toContainText(PROBE)
  await expect(content(frame).getByText('Secret price')).toBeHidden()
  // the section goes, its text stays hidden: the notes say the one and not the other
  const notes = frame.getByText(/Format conversion notes: /)
  await expect(notes).toContainText('some content was simplified or left out')
  await expect(notes).not.toContainText('may now show')
  await content(frame).click()
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.type(EDIT)
  await expect(content(frame)).toContainText(EDIT)
  // the first plain Save says what the converter does before it writes
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: SAVE_ITEM }).click()
  const chooser = page.locator('#save-format-dialog')
  await expect(chooser).toContainText('The document converter writes this format.')
  const next = page.waitForEvent('download')
  await chooser.locator('button[value="save"]').click()
  const path = info.outputPath('saved.odt')
  await (await next).saveAs(path)
  const saved = await JSZip.loadAsync(await readFile(path))
  const xml = await saved.file('content.xml')!.async('string')
  const hiding = /style:name="(\w+)"[^>]*><style:text-properties[^>]* text:display="none"/.exec(xml)
  expect(xml).toContain(EDIT)
  expect(xml).toMatch(new RegExp(`"${hiding?.[1]}">Secret price`))
})

test.describe('with a held download', () => {
  // the held download below must reach the test's route, not the service worker
  test.use({ serviceWorkers: 'block' })
  test('opening through the converter shows its progress and cancels to a tab that retries', async ({
    page,
  }) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    // in the dark theme, which the editor follows before it has mounted
    await page.emulateMedia({ colorScheme: 'dark' })
    // hold the last part of the module, so the download stays in progress until Cancel
    let release!: () => void
    const held = new Promise<void>((resolve) => (release = resolve))
    const lastPart = await page.evaluate(async () => {
      const { modules } = await (await fetch('convert/manifest.json')).json()
      const { wasm } = await (await fetch(`${modules.writer}parts.json`)).json()
      return new URL(modules.writer + wasm.at(-1), location.href).href
    })
    const part = lastPart
    await page.route(part, async (route) => {
      await held
      await route.continue().catch(() => {})
    })
    const rtf = Buffer.from(
      '{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0 Arial;}}\\f0\\pard GladOffice RTF probe\\par}',
    )
    await dropFile(page, 'Progress.rtf', rtf, MIME.rtf)
    const frame = page.frameLocator('iframe[data-editor-kind="docs"]').last()
    const status = frame.locator('.docs-conversion[role="status"]')
    await expect(status).toContainText(/Downloading the document converter… \d+\s?%/)
    const cancel = status.getByRole('button', { name: 'Cancel' })
    // the page behind the progress and the progress itself are dark
    const dark = (selector: string) =>
      frame.locator(selector).evaluate((element) => {
        const [r, g, b] = getComputedStyle(element).backgroundColor.match(/\d+/g)!.map(Number)
        return 0.2126 * r! + 0.7152 * g! + 0.0722 * b! < 96
      })
    expect(await dark('body')).toBe(true)
    expect(await dark('.docs-conversion')).toBe(true)
    // the progress is in front of the user: nothing in the shell covers it
    const box = (await cancel.boundingBox())!
    expect(
      await page.evaluate(
        ({ x, y }) => document.elementFromPoint(x, y)?.getAttribute('data-editor-kind'),
        { x: box.x + box.width / 2, y: box.y + box.height / 2 },
      ),
    ).toBe('docs')
    await cancel.click()
    // the tab says so and offers to try again
    const panel = page.locator('.editor-panel:not([hidden]) .editor-error')
    await expect(panel).toContainText('The document conversion was cancelled.')
    await expect(page.locator('.tab[aria-selected="true"]')).toContainText('Progress.rtf')
    release()
    await page.unroute(part)
    await panel.getByRole('button', { name: 'Try again' }).click()
    await expect(content(await docs(page))).toContainText('GladOffice RTF probe')
    expect(errors).toEqual([])
  })
})
