// SPDX-License-Identifier: Apache-2.0
// Wider document coverage than roundtrip.spec.ts: more real upstream OOXML
// fixtures, ZIP-member preservation after an edit, and every editor at phone
// width. Generated fixtures come from `bun run fixtures` and
// `bun run --filter @gladoffice/sheets fixtures`.
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { readFile, writeFile } from 'node:fs/promises'
import { basename, resolve } from 'node:path'
import JSZip from 'jszip'
import { PDFDocument } from 'pdf-lib'
import {
  editor,
  fallbackFileApis,
  openFile,
  repoRoot,
  saveDownload,
  type IslandKind,
  type Kind,
  homeCardName,
} from './helpers'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

const corpus: { kind: IslandKind; path: string }[] = [
  { kind: 'docs', path: 'apps/docs/tests/pagination-corpus/docx/kitchen-sink.docx' },
  { kind: 'docs', path: 'apps/docs/tests/pagination-corpus/docx/02-chinese-long-docgrid.docx' },
  { kind: 'docs', path: 'apps/docs/tests/pagination-corpus/docx/05-long-table.docx' },
  { kind: 'docs', path: 'apps/docs/tests/pagination-corpus/docx/06-with-footnotes.docx' },
  { kind: 'docs', path: 'apps/docs/tests/pagination-corpus/docx/08-multi-section-paper.docx' },
  { kind: 'docs', path: 'apps/docs/tests/pagination-corpus/docx/22-two-columns.docx' },
  { kind: 'docs', path: 'e2e/assets/justify-pagegap-fr.docx' },
  { kind: 'sheets', path: 'packages/xlsx-wasm/tests/fixture.xlsx' },
  { kind: 'sheets', path: 'apps/sheets/fixtures/generated/compatibility-basic.xlsx' },
  { kind: 'sheets', path: 'apps/sheets/fixtures/generated/compatibility-structure.xlsx' },
  { kind: 'sheets', path: 'apps/sheets/fixtures/generated/compatibility-kitchen-sink.xlsx' },
  { kind: 'slides', path: 'packages/pptx-engine/tests/fixtures/05_unicode_cjk_emoji.pptx' },
]

async function expectNoError(page: Page): Promise<void> {
  await expect(page.locator('#notices [role="alert"]')).toHaveCount(0)
}

// Untouched files save their original bytes, so prove the engine parsed them.
async function expectRendered(frame: FrameLocator, kind: IslandKind): Promise<void> {
  if (kind === 'docs')
    await expect
      .poll(async () => (await frame.locator('.tiptap').first().innerText()).trim().length)
      .toBeGreaterThan(20)
  else if (kind === 'sheets')
    await expect(frame.locator('#univer-container canvas').first()).toBeVisible()
  else if (kind === 'slides')
    await expect
      .poll(() => frame.locator('[data-slide-rail] [data-page-thumb]').count())
      .toBeGreaterThan(0)
}

for (const item of corpus) {
  test(`${item.kind}: ${basename(item.path)} opens and saves unchanged byte-for-byte`, async ({
    page,
  }, testInfo) => {
    const path = resolve(repoRoot, item.path)
    const original = await readFile(path)
    await openFile(page, path)
    await expectRendered(await editor(page, item.kind), item.kind)
    await expectNoError(page)
    const saved = await saveDownload(page, testInfo, basename(item.path))
    // Slides saves onto the original package: every part keeps its bytes
    if (item.kind === 'slides') expect(await changedMembers(original, saved.bytes)).toEqual([])
    else expect(saved.bytes.equals(original)).toBe(true)
  })
}

async function changedMembers(before: Buffer, after: Buffer): Promise<string[]> {
  const a = await JSZip.loadAsync(before)
  const b = await JSZip.loadAsync(after)
  const changed: string[] = []
  for (const [name, entry] of Object.entries(a.files)) {
    if (entry.dir) continue
    const next = b.file(name)
    if (!next) changed.push(`removed ${name}`)
    else if (!(await entry.async('nodebuffer')).equals(await next.async('nodebuffer')))
      changed.push(name)
  }
  for (const [name, entry] of Object.entries(b.files))
    if (!entry.dir && !a.files[name]) changed.push(`added ${name}`)
  return changed.sort()
}

async function member(bytes: Buffer, name: string): Promise<string> {
  return (await JSZip.loadAsync(bytes)).file(name)!.async('string')
}

test('docs: an edit rewrites only the document part and keeps every other member', async ({
  page,
}, testInfo) => {
  const path = resolve(repoRoot, 'apps/docs/tests/pagination-corpus/docx/kitchen-sink.docx')
  await openFile(page, path)
  const frame = await editor(page, 'docs')
  await frame.locator('.tiptap p').first().click()
  await page.keyboard.press('End')
  await page.keyboard.type(' GladOffice edit')
  await expect(page.locator('.tab.is-dirty')).toHaveCount(1)
  const saved = await saveDownload(page, testInfo, 'edited.docx')
  expect(await changedMembers(await readFile(path), saved.bytes)).toEqual(['word/document.xml'])
  expect(await member(saved.bytes, 'word/document.xml')).toContain('GladOffice edit')
})

test('sheets: a cell edit keeps every member outside the workbook, sheet and styles', async ({
  page,
}, testInfo) => {
  const path = resolve(repoRoot, 'apps/sheets/fixtures/generated/compatibility-kitchen-sink.xlsx')
  await openFile(page, path)
  const frame = await editor(page, 'sheets')
  await expect(frame.locator('#univer-container canvas').first()).toBeVisible()
  await frame.locator('#univer-container [contenteditable="true"]').first().focus()
  // beside the table on A1:B2, whose header cells also name its columns
  const nameBox = frame.locator('#univer-container input').first()
  await expect(nameBox).toHaveValue('A1')
  for (const column of 'BCDEFG') {
    await page.keyboard.press('ArrowRight')
    await expect(nameBox).toHaveValue(`${column}1`)
  }
  await page.keyboard.type('424242')
  await page.keyboard.press('Enter')
  await expect(page.locator('.tab.is-dirty')).toHaveCount(1)
  const saved = await saveDownload(page, testInfo, 'edited.xlsx')
  const changed = await changedMembers(await readFile(path), saved.bytes)
  expect(changed).toContain('xl/worksheets/sheet1.xml')
  expect(
    changed.filter(
      (name) => !['xl/workbook.xml', 'xl/styles.xml', 'xl/worksheets/sheet1.xml'].includes(name),
    ),
  ).toEqual([])
  expect(await member(saved.bytes, 'xl/worksheets/sheet1.xml')).toMatch(/<v>424242<\/v>/)
})

test('slides: adding a text box rewrites only that slide, and drops the old preview', async ({
  page,
}, testInfo) => {
  const path = resolve(repoRoot, 'packages/pptx-engine/tests/fixtures/01_standard_business.pptx')
  await openFile(page, path)
  const frame = await editor(page, 'slides')
  await expect(frame.getByText('Q3 Business Review').first()).toBeVisible()
  await page.keyboard.press('Escape')
  await page.keyboard.press('t')
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('GladOffice edit')
  await page.keyboard.press('Escape')
  const saved = await saveDownload(page, testInfo, 'edited.pptx')
  expect(await changedMembers(await readFile(path), saved.bytes)).toEqual([
    // the old preview picture and titles may still show what was deleted
    '_rels/.rels',
    'docProps/app.xml',
    'ppt/slides/slide1.xml',
    'removed docProps/thumbnail.jpeg',
  ])
  expect(await member(saved.bytes, 'ppt/slides/slide1.xml')).toContain('GladOffice edit')
})

const phone = { width: 390, height: 844 }
const created: { kind: Kind; action: string }[] = [
  { kind: 'docs', action: 'New Doc' },
  { kind: 'sheets', action: 'New Sheet' },
  { kind: 'slides', action: 'New Slides' },
  { kind: 'code', action: 'New Text' },
]

async function expectFitsPhone(page: Page, kind: Kind): Promise<void> {
  await editor(page, kind)
  await expectNoError(page)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    phone.width,
  )
  const frame = await page
    .locator(`.editor-panel:not([hidden]) [data-editor-kind="${kind}"]`)
    .last()
    .boundingBox()
  expect(frame).not.toBeNull()
  expect(frame!.width).toBeGreaterThan(0)
  expect(frame!.height).toBeGreaterThan(0)
  expect(frame!.x + frame!.width).toBeLessThanOrEqual(phone.width + 1)
}

for (const item of created) {
  test(`${item.kind}: editor opens at phone width without overflowing the shell`, async ({
    page,
  }) => {
    await page.setViewportSize(phone)
    await page.getByRole('link', { name: homeCardName(item.action) }).click()
    await expectFitsPhone(page, item.kind)
  })
}

test('pdf: editor opens at phone width without overflowing the shell', async ({
  page,
}, testInfo) => {
  await page.setViewportSize(phone)
  const document = await PDFDocument.create()
  document.addPage([500, 650]).drawText('GladOffice phone PDF', { x: 50, y: 580, size: 20 })
  const path = testInfo.outputPath('phone.pdf')
  await writeFile(path, await document.save())
  await openFile(page, path)
  await expectFitsPhone(page, 'pdf')
})

for (const item of corpus.filter((entry) => entry.path.endsWith('.docx')).slice(0, 2)) {
  test(`docs: opening ${basename(item.path)} leaves the tab clean until an edit`, async ({
    page,
  }) => {
    await openFile(page, resolve(repoRoot, item.path))
    const frame = await editor(page, 'docs')
    await expectRendered(frame, 'docs')
    // Give late layout passes time to report; none of them is a user edit.
    await page.waitForTimeout(1500)
    await expect(page.locator('.tab.is-dirty')).toHaveCount(0)
    await frame.locator('.tiptap p').first().click()
    await page.keyboard.press('End')
    await page.keyboard.type(' edited')
    await expect(page.locator('.tab.is-dirty')).toHaveCount(1)
  })
}

test('docs: an untouched document closes without asking to save', async ({ page }) => {
  await openFile(
    page,
    resolve(repoRoot, 'apps/docs/tests/pagination-corpus/docx/kitchen-sink.docx'),
  )
  await expectRendered(await editor(page, 'docs'), 'docs')
  await page.waitForTimeout(1500)
  await page.locator('.tab[aria-selected="true"] .tab-close').click()
  await expect(page.getByRole('dialog').filter({ hasText: 'Save your changes?' })).toHaveCount(0)
  await expect(page.locator('iframe[data-editor-kind="docs"]')).toHaveCount(0)
})

test('docs: unsaved edits survive a reload and still ask to save on close', async ({ page }) => {
  test.slow()
  await openFile(
    page,
    resolve(repoRoot, 'apps/docs/tests/pagination-corpus/docx/kitchen-sink.docx'),
  )
  const frame = await editor(page, 'docs')
  await expectRendered(frame, 'docs')
  const recoveryText = async () => {
    const bytes = await page.evaluate(
      () =>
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
              const file = read.result.find((entry) => entry.name === 'kitchen-sink.docx')
              db.close()
              resolve(file ? Array.from(file.bytes) : null)
            }
            read.onerror = () => {
              db.close()
              resolve(null)
            }
          }
        }),
    )
    if (!bytes) return ''
    const zip = await JSZip.loadAsync(Uint8Array.from(bytes))
    const xml = await zip.file('word/document.xml')!.async('string')
    return xml.replace(/<[^>]+>/g, '')
  }
  await frame.locator('.tiptap p').first().click()
  await page.keyboard.press('End')
  await page.keyboard.type(' recovered edit')
  await expect(page.locator('.tab.is-dirty')).toHaveCount(1)
  // A record count can see the old snapshot. Wait for the edited bytes to commit.
  await expect.poll(recoveryText, { timeout: 60_000 }).toContain('recovered edit')
  await page.reload()
  await expect(page.locator('.tab.is-dirty')).toHaveCount(1)
  await page.locator('.tab.is-dirty').click()
  const restored = await editor(page, 'docs')
  await expect(restored.locator('.tiptap').first()).toContainText('recovered edit')
  await page.locator('.tab[aria-selected="true"] .tab-close').click()
  await expect(page.getByRole('dialog').filter({ hasText: 'Save your changes?' })).toBeVisible()
})
