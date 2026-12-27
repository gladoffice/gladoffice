// SPDX-License-Identifier: Apache-2.0
// Batch convert's dialog exports (docs/spec/conversions.md, 10.7): every format an editor used
// to write only through its own dialog goes through Batch convert, one source file per target,
// through the editor's headless export, with the Settings expander's values.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { unzipSync } from 'fflate'
import { fallbackFileApis, featureSvg, featureSvgOff, pickMenu, repoRoot } from './helpers'
import { gladBytes, gladDocumentJson } from './glad-file'

test.setTimeout(300_000)

/** the source files: the conversion matrix's, a one-slide deck and an animated SVG Vector file */
const SOURCES = {
  docx: 'e2e/fixtures/conversion-matrix/matrix.docx',
  pptx: 'fixtures/blank/blank.pptx',
  // a GladOffice design (.glad of the design kind), packaged from its JSON source
  glad: 'e2e/fixtures/conversion-matrix/matrix.glad.json',
  pdf: 'e2e/fixtures/conversion-matrix/matrix.pdf',
  md: 'e2e/fixtures/conversion-matrix/matrix.md',
  html: 'e2e/fixtures/conversion-matrix/matrix.html',
  // animated: the SVG editor's own file with tracks (a plain SMIL or CSS animation opens as a
  // still drawing, whose Lottie, video and GIF exports are off), 1.6 s at 400 × 400
  svg: 'apps/svg/samples/files/svg-loader-ring.svg',
} as const
type Source = keyof typeof SOURCES

/** a source as the file Add files picks: the design's JSON source zipped as a .glad */
function sourceFile(source: Source) {
  const path = resolve(repoRoot, SOURCES[source])
  const name = SOURCES[source]
    .split('/')
    .pop()!
    .replace(/\.glad\.json$/, '.glad')
  const buffer = readFileSync(path)
  return {
    name,
    mimeType: '',
    buffer: source === 'glad' ? gladBytes(JSON.parse(buffer.toString('utf8'))) : buffer,
  }
}

/** how a test title names each source */
const LABELS: Record<Source, string> = {
  docx: 'a Word document',
  pptx: 'a PowerPoint deck',
  glad: 'a design',
  pdf: 'a PDF',
  md: 'Markdown',
  html: 'HTML',
  svg: 'an SVG animation',
}

const stems: Record<Source, string> = {
  docx: 'matrix',
  pptx: 'blank',
  glad: 'matrix',
  pdf: 'matrix',
  md: 'matrix',
  html: 'matrix',
  svg: 'svg-loader-ring',
}

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

const hasVideoEncoder = (page: Page) =>
  page.evaluate(
    () => typeof (globalThis as { VideoEncoder?: unknown }).VideoEncoder !== 'undefined',
  )

/** a Settings value, by its group and key (`video.resolution`) */
const setting = (page: Page, name: string) => page.locator(`[data-convert-setting="${name}"]`)

async function openSettings(page: Page): Promise<void> {
  const settings = page.locator('[data-convert-settings]')
  await expect(settings).toBeVisible()
  if (!(await settings.evaluate((details) => (details as HTMLDetailsElement).open)))
    await settings.locator('summary').click()
}

/** Adds one source through Add files, picks `ext` in One format for all, converts it, and returns the download. */
async function convert(
  page: Page,
  source: Source,
  ext: string,
): Promise<{ name: string; bytes: Uint8Array }> {
  await page.goto('/#/convert')
  await page.locator('[data-convert-input]').setInputFiles([sourceFile(source)])
  await expect(page.locator('[data-convert-files] li')).toHaveCount(1)
  await page.locator('[data-convert-mode="all"]').check()
  await pickMenu(page.locator('[data-convert-all-target]'), ext)
  // the smallest settings keep the videos and GIFs short
  if (await page.locator('[data-convert-settings]').count()) {
    await openSettings(page)
    for (const [key, value] of [
      ['video.resolution', '720'],
      ['video.fps', '30'],
      ['video.videoQuality', 'medium'],
      ['gif.width', '360'],
      ['gif.fps', '10'],
      ['images.scale', '1'],
    ])
      if (await setting(page, key!).count()) {
        // the shared Select: open its list, click the row
        await setting(page, key!).click()
        await page.locator(`.menu-select-drop [role="option"][data-value="${value}"]`).click()
        await expect(setting(page, key!)).toHaveAttribute('value', value!)
      }
  }
  const download = page.waitForEvent('download', { timeout: 280_000 })
  await page.locator('[data-convert-run]').click()
  await expect(page.locator('[data-convert-progress]')).toContainText(/1 of 1/)
  const file = await download
  await expect(page.locator('[data-convert-skipped]')).toHaveCount(0)
  return {
    name: file.suggestedFilename(),
    bytes: new Uint8Array(readFileSync((await file.path())!)),
  }
}

const head = (bytes: Uint8Array, length: number, from = 0) =>
  Buffer.from(bytes.subarray(from, from + length)).toString('latin1')
const hex = (bytes: Uint8Array, length: number) =>
  Buffer.from(bytes.subarray(0, length)).toString('hex').toUpperCase()

/** what each written format starts with or holds */
const CHECKS: Record<string, (bytes: Uint8Array) => void> = {
  epub: (bytes) => {
    expect(head(bytes, 4)).toBe('PK\x03\x04')
    // the EPUB's first entry, stored: its media type
    expect(head(bytes, 28, 30)).toBe('mimetypeapplication/epub+zip')
  },
  docx: (bytes) => {
    expect(head(bytes, 4)).toBe('PK\x03\x04')
    expect(Object.keys(unzipSync(bytes))).toContain('word/document.xml')
  },
  mp4: (bytes) => expect(head(bytes, 4, 4)).toBe('ftyp'),
  webm: (bytes) => expect(hex(bytes, 4)).toBe('1A45DFA3'),
  gif: (bytes) => expect(head(bytes, 6)).toBe('GIF89a'),
  html: (bytes) => expect(Buffer.from(bytes).toString('utf8')).toMatch(/<html[\s>]/i),
  json: (bytes) => {
    const lottie = JSON.parse(Buffer.from(bytes).toString('utf8')) as Record<string, unknown>
    expect(lottie).toHaveProperty('v')
    expect(Array.isArray(lottie.layers)).toBe(true)
  },
  lottie: (bytes) => {
    expect(head(bytes, 4)).toBe('PK\x03\x04')
    expect(Object.keys(unzipSync(bytes))).toContain('manifest.json')
  },
  // a .glad package (docs/spec/editors/design.md, The .glad file)
  glad: (bytes) => expect(gladDocumentJson(bytes).schema).toBe(6),
}

/** every page as a picture, all in one zip (`deck-jpg.zip`) */
function checkPages(bytes: Uint8Array, ext: 'jpg' | 'png' | 'svg'): void {
  expect(head(bytes, 4)).toBe('PK\x03\x04')
  const entries = Object.entries(unzipSync(bytes))
  expect(entries.length).toBeGreaterThan(0)
  for (const [name, entry] of entries) {
    expect(name).toMatch(new RegExp(`\\.${ext}$`))
    if (ext === 'jpg') expect(hex(entry, 3)).toBe('FFD8FF')
    else if (ext === 'png') expect(hex(entry, 4)).toBe('89504E47')
    else expect(Buffer.from(entry).toString('utf8')).toContain('<svg')
  }
}

const VIDEO = new Set(['mp4', 'webm'])
const CASES: [Source, string][] = [
  ['docx', 'epub'],
  ['pptx', 'jpg'],
  ['pptx', 'svg'],
  ['pptx', 'html'],
  ['pptx', 'mp4'],
  ['pptx', 'webm'],
  ['pptx', 'gif'],
  ['pptx', 'glad'],
  ['glad', 'jpg'],
  ['glad', 'svg'],
  ['glad', 'html'],
  ['glad', 'mp4'],
  ['glad', 'webm'],
  ['glad', 'gif'],
  ['pdf', 'jpg'],
  ['pdf', 'png'],
  ['md', 'docx'],
  ['md', 'epub'],
  ['html', 'docx'],
  ['svg', 'json'],
  ['svg', 'lottie'],
  ['svg', 'mp4'],
  ['svg', 'webm'],
  ['svg', 'gif'],
]

for (const [source, ext] of CASES) {
  test(`Batch convert writes ${LABELS[source]} to ${ext}`, async ({ page }) => {
    if (source === 'svg') test.skip(!featureSvg, featureSvgOff)
    if (VIDEO.has(ext)) {
      await page.goto('/#/convert')
      test.skip(!(await hasVideoEncoder(page)), 'This browser has no VideoEncoder')
    }
    const { name, bytes } = await convert(page, source, ext)
    const stem = stems[source]
    if (ext === 'jpg' || ext === 'png' || ext === 'svg') {
      // several pages as pictures: one zip named after the target
      expect(name).toBe(`${stem}-${ext}.zip`)
      checkPages(bytes, ext)
    } else if (ext === 'html' && name.endsWith('.zip')) {
      // an HTML export the dialog writes as a folder: that folder as a zip
      expect(name).toBe(`${stem}-html.zip`)
      expect(Object.keys(unzipSync(bytes)).some((entry) => entry.endsWith('.html'))).toBe(true)
    } else {
      expect(name).toBe(`${stem}.${ext}`)
      CHECKS[ext]!(bytes)
    }
  })
}

test("Batch convert's Settings shows the defaults of the chosen targets", async ({ page }) => {
  await page.goto('/#/convert')
  const files = (
    ['docx', 'pptx', 'pdf', ...(featureSvg ? (['svg'] as const) : [])] as Source[]
  ).map(sourceFile)
  await page.locator('[data-convert-input]').setInputFiles(files)
  await expect(page.locator('[data-convert-files] li')).toHaveCount(files.length)
  await expect(page.locator('[data-convert-mode="per-type"]')).toBeChecked()
  // no target with options yet: no Settings (a document's PDF has bookmarks, so Markdown here)
  await pickMenu(page.locator('[data-convert-target="docs"]'), 'md')
  await pickMenu(page.locator('[data-convert-target="slides"]'), 'pdf')
  await pickMenu(page.locator('[data-convert-target="pdf"]'), 'docx')
  if (featureSvg) await pickMenu(page.locator('[data-convert-target="images"]'), 'png')
  await expect(page.locator('[data-convert-settings]')).toHaveCount(0)

  await pickMenu(page.locator('[data-convert-target="docs"]'), 'epub')
  await pickMenu(page.locator('[data-convert-target="slides"]'), 'mp4')
  await pickMenu(page.locator('[data-convert-target="pdf"]'), 'jpg')
  if (featureSvg) await pickMenu(page.locator('[data-convert-target="images"]'), 'gif')
  // collapsed until opened
  const settings = page.locator('[data-convert-settings]')
  await expect(settings).not.toHaveAttribute('open')
  await expect(setting(page, 'video.resolution')).toBeHidden()
  await settings.locator('summary').click()
  await expect(page.locator('[data-convert-group]')).toHaveCount(featureSvg ? 4 : 3)
  // every option at its start value (EXPORT_OPTIONS)
  await expect(setting(page, 'video.resolution')).toHaveAttribute('value', '1080')
  await expect(setting(page, 'video.fps')).toHaveAttribute('value', '30')
  await expect(setting(page, 'video.videoQuality')).toHaveAttribute('value', 'high')
  await expect(setting(page, 'images.quality')).toHaveValue('92')
  await expect(setting(page, 'images.scale')).toHaveAttribute('value', '2')
  await expect(setting(page, 'epub.toc')).toBeChecked()
  if (featureSvg) {
    await expect(setting(page, 'gif.width')).toHaveAttribute('value', '720')
    await expect(setting(page, 'gif.fps')).toHaveAttribute('value', '15')
  }
  // a document's PDF: bookmarks from the headings, on at the start (docs-pdf-export.md, Bookmarks)
  await pickMenu(page.locator('[data-convert-target="docs"]'), 'pdf')
  await expect(setting(page, 'pdf.bookmarks')).toBeChecked()
  // every control you click shows a pointer (the number field keeps its text cursor)
  for (const control of await page
    .locator(
      '[data-convert-settings] summary, [role="combobox"][data-convert-setting], input[type="checkbox"][data-convert-setting]',
    )
    .all())
    expect(await control.evaluate((element) => getComputedStyle(element).cursor)).toBe('pointer')
})
