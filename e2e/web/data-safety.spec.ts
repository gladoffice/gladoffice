// SPDX-License-Identifier: Apache-2.0
// Data safety (docs/spec/quality.md): an unsaved edit in each editor survives a browser
// crash. The renderer is killed (Chromium's Page.crash; elsewhere the page closes without
// its unload prompt), then a new page in the same profile restores the tab, unsaved, from
// the recovery copy written before the crash. Docs has its own reload test in corpus.spec.
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import JSZip from 'jszip'
import { createDocument, createText } from '../../packages/artboard/src/utils/factory'
import {
  dropFile,
  editor,
  fallbackFileApis,
  insertSlideShape,
  openFile,
  repoRoot,
  type Kind,
} from './helpers'
import { cell, openSheet } from './sheets-helpers'
import { independentlyReadPdfText, openPdf, subsetPdf } from './pdf-helpers'
import { GLAD_MIME, gladBytes, gladText } from './glad-file'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

/** The recovery copy the shell stored for a file name, as bytes; null when none. */
async function recoveryBytes(page: Page, name: string): Promise<Uint8Array | null> {
  const bytes = await page.evaluate(
    (name) =>
      new Promise<number[] | null>((resolve) => {
        const open = indexedDB.open('gladoffice-browser-v1')
        open.onerror = () => resolve(null)
        open.onsuccess = () => {
          const db = open.result
          if (!db.objectStoreNames.contains('autosaves')) {
            db.close()
            return resolve(null)
          }
          const read = db.transaction('autosaves').objectStore('autosaves').getAll()
          read.onsuccess = () => {
            const file = read.result.find((entry: { name: string }) => entry.name === name)
            db.close()
            resolve(file ? Array.from(file.bytes as Uint8Array) : null)
          }
          read.onerror = () => {
            db.close()
            resolve(null)
          }
        }
      }),
    name,
  )
  return bytes && Uint8Array.from(bytes)
}

const utf8 = (bytes: Uint8Array | null) => (bytes ? new TextDecoder().decode(bytes) : '')
/** a recovered design's JSON files, compact (a .glad package; design.md, The .glad file) */
const gladCopy = (bytes: Uint8Array | null) => (bytes ? gladText(bytes) : '')

async function zipText(bytes: Uint8Array | null): Promise<string> {
  if (!bytes) return ''
  const zip = await JSZip.loadAsync(bytes)
  const parts = await Promise.all(
    Object.values(zip.files)
      .filter((entry) => entry.name.endsWith('.xml'))
      .map((entry) => entry.async('string')),
  )
  return parts.join('\n')
}

/** Kill the page as a crash would: no beforeunload, no last capture. */
async function crash(page: Page, context: BrowserContext, browserName: string): Promise<Page> {
  if (browserName === 'chromium') {
    // the renderer dies; the crashed page stays open, so the context lives on
    const cdp = await context.newCDPSession(page)
    void cdp.send('Page.crash').catch(() => {})
    await page.waitForEvent('crash')
  } else await page.close({ runBeforeUnload: false })
  const next = await context.newPage()
  await fallbackFileApis(next)
  await next.goto('/')
  return next
}

/** After the crash: the tab is back, unsaved, and opens its recovery copy. */
async function expectRestored(page: Page, title: string, kind: Kind) {
  const tab = page.locator('.tab', { hasText: title })
  await expect(tab).toHaveCount(1)
  await expect(tab).toHaveClass(/is-dirty/)
  await tab.click()
  return editor(page, kind)
}

interface Case {
  kind: Kind
  /** the file's name, under which its recovery copy is stored */
  title: string
  /** open the document and make one edit */
  edit(page: Page): Promise<void>
  /** whether the stored recovery copy holds the edit */
  holds(bytes: Uint8Array | null): Promise<boolean>
  /** after the restore: the editor shows the edit */
  shows?(page: Page): Promise<void>
}

const marker = 'Crash marker 7731'
const musicSample = resolve(repoRoot, 'fixtures/music/morning-light.gladmusic')

const cases: Case[] = [
  {
    kind: 'code',
    title: 'notes.txt',
    async edit(page) {
      await dropFile(page, 'notes.txt', Buffer.from('First line\n'), 'text/plain')
      const code = await editor(page, 'code')
      await code.locator('.cm-content').click()
      await page.keyboard.press('ControlOrMeta+End')
      await page.keyboard.type(marker)
    },
    holds: async (bytes) => utf8(bytes).includes(marker),
    async shows(page) {
      await expect(page.locator('.editor-panel:not([hidden]) .cm-content').first()).toContainText(
        marker,
      )
    },
  },
  {
    kind: 'sheets',
    title: 'compatibility-basic.xlsx',
    async edit(page) {
      const frame = await openSheet(
        page,
        resolve(repoRoot, 'apps/sheets/fixtures/generated/compatibility-basic.xlsx'),
      )
      const cellEditor = frame.locator('#univer-container [contenteditable="true"]').first()
      await expect(cellEditor).toBeAttached()
      await cellEditor.focus()
      // typing on the selected cell replaces it (F2 then select-all does not select the
      // cell editor's text in Linux WebKit)
      await page.keyboard.type(marker)
      await page.keyboard.press('Enter')
      await expect.poll(() => cell(frame, 'A1')).toBe(marker)
    },
    holds: async (bytes) => (await zipText(bytes)).includes(marker),
    async shows(page) {
      const frame = page.frameLocator('iframe[data-editor-kind="sheets"]').last()
      await expect.poll(() => cell(frame, 'A1'), { timeout: 60_000 }).toBe(marker)
    },
  },
  ...(['slides', 'design'] as const).map((kind): Case => ({
    kind,
    title: `crash-${kind}.glad`,
    async edit(page) {
      const doc = createDocument({ width: 1280, height: 720 })
      if (kind === 'slides') (doc as { kind?: string }).kind = 'deck'
      await dropFile(page, `crash-${kind}.glad`, gladBytes(doc), GLAD_MIME)
      const frame = await editor(page, kind)
      await page.keyboard.press('Escape')
      await frame.getByRole('button', { name: 'Elements', exact: true }).first().click()
      await insertSlideShape(frame, 'rect')
      await expect(page.locator('.tab.is-dirty')).toHaveCount(1)
    },
    // a rect is the default shape, left out of the file: the new shape is what shows
    holds: async (bytes) => /"type":"shape"/.test(gladCopy(bytes)),
    async shows(page) {
      const frame = await editor(page, kind)
      await expect(
        frame.locator('[data-artboard-page]:not([data-page-thumb] *) [data-el-type="shape"]'),
      ).toHaveCount(1, { timeout: 60_000 })
    },
  })),
  {
    kind: 'pdf',
    title: 'subset-fonts.pdf',
    async edit(page) {
      const frame = await openPdf(page, subsetPdf)
      await frame.getByTestId('tab-edit').click()
      const run = frame.locator('[data-testid^="pdf-editor-run-"]').first()
      await run.click()
      await page.keyboard.press('End')
      await page.keyboard.type(' the fox')
      await page.keyboard.press('Escape')
      await expect(page.locator('.tab.is-dirty')).toHaveCount(1)
    },
    holds: async (bytes) => !!bytes && (await independentlyReadPdfText(bytes)).includes('the fox'),
    async shows(page) {
      const frame = await editor(page, 'pdf')
      await frame.getByTestId('tab-edit').click()
      await expect(frame.locator('[data-testid^="pdf-editor-run-"]').first()).toContainText(
        'the fox',
        { timeout: 60_000 },
      )
    },
  },
  {
    kind: 'music',
    title: 'morning-light.gladmusic',
    async edit(page) {
      await openFile(page, musicSample)
      const music = await editor(page, 'music')
      await expect(music.locator('.music-render-state')).toHaveText('Ready', { timeout: 120_000 })
      // A's first note (F#5) a step up: G5
      const note = music
        .locator('.music-system-svg')
        .first()
        .locator('[data-track="melody"] .vf-notehead')
        .nth(2)
      await note.scrollIntoViewIfNeeded()
      const box = (await note.boundingBox())!
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
      await expect(music.locator('.music-status')).toContainText('F#5')
      await page.keyboard.press('ArrowUp')
      await expect(music.locator('.music-status')).toContainText('G5')
      await expect(page.locator('.tab.is-dirty')).toHaveCount(1)
    },
    holds: async (bytes) =>
      !!bytes && Buffer.compare(Buffer.from(bytes), await readFile(musicSample)) !== 0,
    // the restored score has the raised note, not the sample's
    async shows(page) {
      const music = await editor(page, 'music')
      await expect(music.locator('.music-render-state')).toHaveText('Ready', { timeout: 120_000 })
      const note = music
        .locator('.music-system-svg')
        .first()
        .locator('[data-track="melody"] .vf-notehead')
        .nth(2)
      await note.scrollIntoViewIfNeeded()
      const box = (await note.boundingBox())!
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
      await expect(music.locator('.music-status')).toContainText('G5')
    },
  },
]

for (const item of cases) {
  test(`${item.kind}: an unsaved edit survives a browser crash`, async ({
    page,
    context,
    browserName,
  }) => {
    await item.edit(page)
    // the copy follows the edit within seconds
    await expect
      .poll(async () => item.holds(await recoveryBytes(page, item.title)), { timeout: 20_000 })
      .toBe(true)
    // and the tab list with it
    await page.waitForTimeout(500)
    const stored = await recoveryBytes(page, item.title)
    // a design names its tab after the document, not the file
    const tabTitle = (await page.locator('.tab[aria-selected="true"] .tab-title').textContent())!
    const next = await crash(page, context, browserName)
    await expectRestored(next, tabTitle.trim(), item.kind)
    expect(await recoveryBytes(next, item.title)).toEqual(stored)
    await item.shows?.(next)
  })
}

// An imported PowerPoint deck's recovery copy is its Save bytes, written onto the original
// package: the restored tab holds the edit and every part the editor did not touch.
test('slides: an imported PowerPoint deck with an unsaved edit survives a browser crash', async ({
  page,
  context,
  browserName,
}) => {
  const path = resolve(repoRoot, 'packages/pptx-engine/tests/fixtures/01_standard_business.pptx')
  const name = '01_standard_business.pptx'
  const original = await JSZip.loadAsync(await readFile(path))
  const slide1 = (zip: JSZip) => zip.file('ppt/slides/slide1.xml')!.async('string')
  const before = await slide1(original)
  await openFile(page, path)
  const frame = await editor(page, 'slides')
  await expect(frame.getByText('Q3 Business Review').first()).toBeVisible()
  await page.keyboard.press('Escape')
  await page.keyboard.press('t')
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type(marker)
  await page.keyboard.press('Escape')
  await expect(page.locator('.tab.is-dirty')).toHaveCount(1)
  await expect
    .poll(async () => (await zipText(await recoveryBytes(page, name))).includes(marker), {
      timeout: 20_000,
    })
    .toBe(true)
  await page.waitForTimeout(500)
  const stored = (await recoveryBytes(page, name))!
  const copy = await JSZip.loadAsync(stored)
  expect(await slide1(copy)).not.toBe(before)
  for (const entry of Object.values(original.files)) {
    if (entry.dir || entry.name === 'ppt/slides/slide1.xml') continue
    expect(await copy.file(entry.name)?.async('base64'), entry.name).toBe(
      await entry.async('base64'),
    )
  }
  const tabTitle = (await page.locator('.tab[aria-selected="true"] .tab-title').textContent())!
  const next = await crash(page, context, browserName)
  const restored = await expectRestored(next, tabTitle.trim(), 'slides')
  expect(await recoveryBytes(next, name)).toEqual(stored)
  await expect(restored.getByText(marker).first()).toBeVisible()
  await expect(restored.getByText('Q3 Business Review').first()).toBeVisible()
})

// A long text edit on a slide is never only in memory: the copy holds what is typed while
// the text box is still open, and the capture leaves it open (docs/spec/quality.md).
test('slides: a text box still being typed in survives a browser crash', async ({
  page,
  context,
  browserName,
}) => {
  const doc = createDocument({ width: 1280, height: 720 })
  ;(doc as { kind?: string }).kind = 'deck'
  doc.pages[0]!.elements.push(createText({ id: 'note', text: 'Draft', width: 600 }))
  await dropFile(page, 'crash-typing.glad', gladBytes(doc), GLAD_MIME)
  const frame = await editor(page, 'slides')
  const box = frame.locator('[data-artboard-page]:not([data-page-thumb] *) [data-el-type="text"]')
  await box.first().dblclick()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type(marker)
  const editing = frame.locator('[contenteditable="true"][role="textbox"]')
  await expect(editing).toBeFocused()
  await expect
    .poll(async () => gladCopy(await recoveryBytes(page, 'crash-typing.glad')).includes(marker), {
      timeout: 20_000,
    })
    .toBe(true)
  // the capture did not close the edit: typing goes on in the same box
  await expect(editing).toBeFocused()
  await page.keyboard.type(' more')
  await expect(editing).toContainText(`${marker} more`)
  await page.waitForTimeout(500)
  const tabTitle = (await page.locator('.tab[aria-selected="true"] .tab-title').textContent())!
  const next = await crash(page, context, browserName)
  const restored = await expectRestored(next, tabTitle.trim(), 'slides')
  await expect(
    restored.locator('[data-artboard-page]:not([data-page-thumb] *) [data-el-type="text"]').first(),
  ).toContainText(marker)
})
