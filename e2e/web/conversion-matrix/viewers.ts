// SPDX-License-Identifier: Apache-2.0
// The conversion matrix, viewers section (docs/spec/conversions.md; docs/spec/viewers.md,
// audio.md, image-editor.md): one representative pair per viewer and target family,
// from a real file, through the viewer's Save As (or Open with, a frame grab, Batch
// convert), its output read again here independently (viewer-checks.ts) and, where the
// app opens that format, opened again in the app. Each case checks its own outputs, so
// `expect` is empty; the cases have the office section's shape (MatrixCase in case.ts).
//
// Fixtures: e2e/fixtures/conversion-matrix/ (shared with the CLI matrix) and its viewers/
// folder (README.md there), plus a few repository fixtures named below.
import { readFileSync } from 'node:fs'
import { basename, extname, join } from 'node:path'
import { expect, type Locator, type Page, type TestInfo } from '@playwright/test'
import { decodeTextAs } from '@gladoffice/platform/text'
import {
  dropFile,
  editor,
  featureSvg,
  fileMenuItem,
  repoRoot,
  saveDownload,
  type PageKind,
} from '../helpers'
import {
  epubInfo,
  fontInfo,
  mediaInfo,
  modelTriangles,
  ooxmlInfo,
  pdfInfo,
  pictureInfo,
  pngHasContent,
  wavBits,
} from './viewer-checks'

interface ViewerCase {
  name: string
  slow?: boolean
  skipIn?: Partial<Record<'chromium' | 'firefox' | 'webkit', string>>
  run(page: Page, info: TestInfo): Promise<string[]>
  expect: never[]
}

const matrix = (name: string) => join(repoRoot, 'e2e/fixtures/conversion-matrix', name)
const own = (name: string) => matrix(`viewers/${name}`)
const repo = (path: string) => join(repoRoot, path)
const bytesOf = (path: string) => new Uint8Array(readFileSync(path))
const TYPES: Record<string, string> = {
  '.epub': 'application/epub+zip',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.bmp': 'image/bmp',
  '.svg': 'image/svg+xml',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.flac': 'audio/flac',
  '.ogg': 'audio/ogg',
}

/** drop a file on the shell, as a user does, and wait for its tab */
async function openIn(page: Page, path: string, kind: PageKind): Promise<Locator> {
  await dropFile(page, basename(path), Buffer.from(readFileSync(path)), TYPES[extname(path)] ?? '')
  return editor(page, kind)
}

/** Save As in the open tab; the written file's path and bytes */
async function saveAs(page: Page, info: TestInfo, source: string, format: string, ext = format) {
  const name = `${basename(source)}--${format || 'save'}.${ext}`
  const { path, bytes } = await saveDownload(page, info, name, format || undefined)
  return { path, bytes: new Uint8Array(bytes) }
}

/** the output opens again in the app, showing `text` where given */
async function reopen(page: Page, path: string, kind: PageKind, text?: string) {
  await dropFile(page, basename(path), Buffer.from(readFileSync(path)), '')
  const root = await editor(page, kind)
  if (text) await expect(root).toContainText(text)
  return root
}

/** a viewer or editor: open `source` in `kind`, Save As `format`, check the bytes */
function convert(
  kind: PageKind,
  source: string,
  format: string,
  check: (bytes: Uint8Array, page: Page, path: string) => Promise<void> | void,
  options: { ext?: string; slow?: boolean; label?: string; skipIn?: ViewerCase['skipIn'] } = {},
): ViewerCase {
  return {
    name: `${options.label ?? kind}: ${basename(source)} → ${format.toUpperCase()}`,
    slow: options.slow,
    skipIn: options.skipIn,
    expect: [],
    async run(page, info) {
      await openIn(page, source, kind)
      const { path, bytes } = await saveAs(page, info, source, format, options.ext)
      await check(bytes, page, path)
      return [path]
    },
  }
}

const near = (value: number, want: number, slack = 0.25) =>
  expect(Math.abs(value - want), `${value} ≈ ${want}`).toBeLessThanOrEqual(slack)

const ebook: ViewerCase[] = [
  convert('ebook', matrix('matrix.epub'), 'azw3', async (bytes, page, path) => {
    expect(String.fromCharCode(...bytes.subarray(60, 68))).toBe('BOOKMOBI')
    const root = await reopen(page, path, 'ebook')
    await root.getByRole('button', { name: 'Contents, bookmarks and notes' }).click()
    await expect(root.locator('.eb-panel')).toContainText('Chapter Two')
  }),
  convert('ebook', matrix('matrix.epub'), 'pdf', async (bytes) => {
    const pdf = await pdfInfo(bytes)
    expect(pdf.text).toContain('The first chapter text.')
    expect(pdf.text).toContain('Chapter Two')
  }),
  convert('ebook', own('tale.fbz'), 'epub', async (bytes) => {
    const book = epubInfo(bytes)
    expect(book.title).toBe('A Matrix Tale')
    expect(book.text).toContain('The second chapter ends the tale.')
  }),
  convert('ebook', own('book.azw3'), 'docx', async (bytes) => {
    const doc = await ooxmlInfo(bytes)
    expect(doc.problems ?? []).toEqual([])
    expect(doc.text).toContain('Chapter Two')
  }),
  convert('ebook', own('comic.cbz'), 'pdf', async (bytes) => {
    expect((await pdfInfo(bytes)).pages).toBe(3)
  }),
  convert('ebook', own('comic.cbz'), 'epub', (bytes) => {
    const book = epubInfo(bytes)
    expect(book.title).toBe('comic')
    expect(book.spine).toBe(3)
    expect(book.pictures).toBeGreaterThanOrEqual(3)
  }),
]

const archive: ViewerCase[] = [
  convert('archive', matrix('matrix.tgz'), 'zip', async (bytes, page, path) => {
    const { unzipSync } = await import('fflate')
    expect(
      Object.keys(unzipSync(bytes))
        .filter((n) => !n.endsWith('/'))
        .sort(),
    ).toEqual(['docs/a.txt', 'docs/pic.png', 'readme.txt'])
    await reopen(page, path, 'archive', 'readme.txt')
  }),
  convert(
    'archive',
    repo('packages/viewer-archive/tests/fixtures/copy.7z'),
    'zip',
    async (bytes) => {
      const { unzipSync } = await import('fflate')
      const files = unzipSync(bytes)
      expect(
        Object.keys(files)
          .filter((n) => !n.endsWith('/'))
          .sort(),
      ).toEqual(['docs/code.bin', 'docs/empty.txt', 'docs/notes/long.txt', 'docs/readme.txt'])
      expect([files['docs/notes/long.txt']?.length, files['docs/code.bin']?.length]).toEqual([
        31390, 10240,
      ])
    },
  ),
]

const caladea = repo('packages/ui/src/fonts/Caladea-Regular.ttf')
const font: ViewerCase[] = [
  convert('font', caladea, 'woff2', async (bytes, page, path) => {
    expect(fontInfo(bytes).flavor).toBe('woff2')
    await reopen(page, path, 'font', 'Caladea')
  }),
  convert('font', repo('packages/ui/src/fonts/Caladea-Regular.woff2'), 'ttf', (bytes) => {
    const out = fontInfo(bytes)
    expect(out.flavor).toBe('ttf')
    expect(out.glyphs).toBe(fontInfo(bytesOf(caladea)).glyphs)
    expect(out.tables).toEqual(expect.arrayContaining(['cmap', 'glyf', 'head', 'name']))
  }),
  convert('font', own('matrix.otf'), 'woff2', async (bytes, page, path) => {
    expect(fontInfo(bytes).flavor).toBe('woff2')
    await reopen(page, path, 'font', 'Matrix Sans')
  }),
]

const email: ViewerCase[] = [
  convert('email', matrix('matrix.msg'), 'eml', async (bytes, page, path) => {
    const text = new TextDecoder().decode(bytes)
    expect(text).toMatch(/^From: .*Ann Lee/m)
    expect(text).toContain('numbers.csv')
    await reopen(page, path, 'email', 'Matrix mail subject')
  }),
  convert('email', own('mail.eml'), 'pdf', async (bytes) => {
    const pdf = await pdfInfo(bytes)
    expect(pdf.text).toContain('Quarterly café report')
    expect(pdf.text).toContain('revenue rose 12 percent')
  }),
]

const calendar: ViewerCase[] = [
  convert('calendar', matrix('matrix.ics'), 'csv', (bytes) => {
    expect([...bytes.subarray(0, 3)], 'a UTF-8 BOM').toEqual([0xef, 0xbb, 0xbf])
    const rows = new TextDecoder().decode(bytes).trim().split(/\r?\n/)
    expect(rows).toHaveLength(3)
    expect(rows[1]).toContain('Matrix Review')
    expect(rows[2]).toContain('All-day Planning, part 2')
  }),
  convert('calendar', matrix('matrix.vcf'), 'xlsx', async (bytes, page, path) => {
    const sheet = await ooxmlInfo(bytes)
    expect(sheet.problems ?? []).toEqual([])
    expect(sheet.rows).toBe(3)
    expect(sheet.text).toContain('Bo Zhang')
    await dropFile(page, basename(path), Buffer.from(readFileSync(path)), '')
    await editor(page, 'sheets')
  }),
]

const notebook: ViewerCase[] = [
  convert('notebook', matrix('matrix.ipynb'), 'html', (bytes) => {
    const html = new TextDecoder().decode(bytes)
    expect(html).toContain('Matrix Notebook')
    expect(html).toContain('42')
    expect(html).not.toMatch(/<script/i)
    expect(html).not.toMatch(/(src|href)="https?:/i)
  }),
  convert('notebook', matrix('matrix.ipynb'), 'py', async (bytes, page, path) => {
    const py = new TextDecoder().decode(bytes)
    expect(py).toContain('# %%')
    expect(py).toMatch(/^# .*Matrix Notebook/m)
    expect(py).toContain('x = 6 * 7')
    await reopen(page, path, 'code', 'x = 6 * 7')
  }),
  convert('notebook', matrix('matrix.ipynb'), 'pdf', async (bytes) => {
    expect((await pdfInfo(bytes)).text).toContain('Matrix Notebook')
  }),
]

const clip = own('clip.mp4')
/**
 * Playwright's Linux WebKit draws a video into a canvas as transparent pixels (drawImage,
 * createImageBitmap and new VideoFrame alike, playing or not), so the frames the GIF and
 * the frame grab take are empty there; Safari draws them
 */
const BLANK_VIDEO_CANVAS = {
  webkit: 'WebKit in Playwright draws a video into a canvas as blank pixels',
}
const video: ViewerCase[] = [
  convert(
    'video',
    clip,
    'webm',
    async (bytes, page) => {
      expect([...bytes.subarray(0, 4)]).toEqual([0x1a, 0x45, 0xdf, 0xa3])
      const media = await mediaInfo(page, bytes, 'video/webm')
      near(media.duration, 1)
      expect([media.width, media.height]).toEqual([160, 120])
      expect(media.sound, 'WebM keeps the sound (Opus)').toBe(true)
    },
    { slow: true },
  ),
  convert(
    'video',
    own('clip.webm'),
    'mp4',
    async (bytes, page) => {
      expect(String.fromCharCode(...bytes.subarray(4, 8))).toBe('ftyp')
      const media = await mediaInfo(page, bytes, 'video/mp4')
      near(media.duration, 1)
      expect([media.width, media.height]).toEqual([160, 120])
      // a browser without an AAC encoder drops the sound and says so (viewers.md, Video)
    },
    { slow: true },
  ),
  convert(
    'video',
    clip,
    'gif',
    (bytes) => {
      const gif = pictureInfo(bytes)
      expect([gif.format, gif.width, gif.height]).toEqual(['gif', 160, 120])
      expect(gif.frames).toBeGreaterThanOrEqual(10)
    },
    { slow: true, skipIn: BLANK_VIDEO_CANVAS },
  ),
  {
    name: 'video: clip.mp4 → a frame as PNG',
    skipIn: BLANK_VIDEO_CANVAS,
    expect: [],
    async run(page, info) {
      const root = await openIn(page, clip, 'video')
      await root.locator('video').evaluate(async (v: HTMLVideoElement) => {
        v.currentTime = 0.5
        await new Promise((resolve) => (v.onseeked = resolve))
      })
      const next = page.waitForEvent('download')
      await root.getByRole('button', { name: 'Save frame as PNG' }).click()
      const path = info.outputPath('clip-frame.png')
      await (await next).saveAs(path)
      const png = pictureInfo(bytesOf(path))
      expect([png.format, png.width, png.height]).toEqual(['png', 160, 120])
      expect(pngHasContent(bytesOf(path)), 'the frame is not blank').toBe(true)
      return [path]
    },
  },
  {
    name: 'video: clip.mp4 → its sound in Audio (Open with) → WAV',
    expect: [],
    async run(page, info) {
      const root = await openIn(page, clip, 'video')
      await root.locator('.gladoffice-file-menu-trigger').click()
      await root.getByRole('menuitem', { name: 'Open with' }).click()
      await root.getByRole('menuitemcheckbox', { name: 'Audio' }).click()
      const audio = await editor(page, 'audio')
      await expect(audio.locator('canvas.au-wave').first()).toBeVisible()
      const { path, bytes } = await saveAs(page, info, clip, 'wav')
      near((await mediaInfo(page, bytes, 'audio/wav')).duration, 1)
      return [path]
    },
  },
]

const model: ViewerCase[] = [
  convert('model', own('cube.gltf'), 'stl', (bytes) => {
    expect(modelTriangles(bytes, 'stl')).toBe(12)
  }),
  convert('model', own('cube.obj'), 'glb', async (bytes, page, path) => {
    expect(modelTriangles(bytes, 'glb')).toBe(12)
    await reopen(page, path, 'model')
    await expect(page.locator('.editor-panel:not([hidden]) [data-mv-triangles]')).toContainText(
      '12',
    )
  }),
  convert('model', own('cube.glb'), 'obj', (bytes) => {
    expect(modelTriangles(bytes, 'obj')).toBe(12)
  }),
]

const tone = own('tone.wav')
const audio: ViewerCase[] = [
  convert('audio', tone, 'mp3', async (bytes, page) => {
    near((await mediaInfo(page, bytes, 'audio/mpeg')).duration, 1, 0.1)
  }),
  convert('audio', own('tone.mp3'), 'flac', async (bytes, page) => {
    expect(String.fromCharCode(...bytes.subarray(0, 4))).toBe('fLaC')
    near((await mediaInfo(page, bytes, 'audio/flac')).duration, 1, 0.1)
  }),
  convert(
    'audio',
    own('tone.flac'),
    'wav24',
    async (bytes, page) => {
      expect(wavBits(bytes)).toBe(24)
      near((await mediaInfo(page, bytes, 'audio/wav')).duration, 1, 0.05)
    },
    { ext: 'wav' },
  ),
  convert('audio', own('tone.ogg'), 'wav', async (bytes, page) => {
    expect(wavBits(bytes)).toBe(16)
    near((await mediaInfo(page, bytes, 'audio/wav')).duration, 1, 0.1)
  }),
  convert('audio', tone, 'ogg', async (bytes, page, path) => {
    expect(String.fromCharCode(...bytes.subarray(0, 4))).toBe('OggS')
    near((await mediaInfo(page, bytes, 'audio/ogg')).duration, 1, 0.1)
    await reopen(page, path, 'audio')
  }),
]

/** a picture saved as `format` keeps the source's size */
const picture = (
  source: string,
  format: string,
  ext: string,
  size: [number, number],
  reopenIt = false,
) =>
  convert(
    'image',
    source,
    format,
    async (bytes, page, path) => {
      const out = pictureInfo(bytes)
      expect(out.format).toBe(format)
      expect([out.width, out.height]).toEqual(size)
      if (reopenIt) await reopen(page, path, 'image', `${size[0]} × ${size[1]} px`)
    },
    { ext, label: 'image' },
  )
const tif = repo('packages/image-editor/tests/fixtures/tiny-lzw.tif')
const psd = repo('packages/image-editor/tests/fixtures/layers.psd')
const sizeOf = (path: string): [number, number] => {
  const p = pictureInfo(bytesOf(path))
  return [p.width, p.height]
}
const pictures: ViewerCase[] = [
  picture(own('photo.png'), 'avif', 'avif', [16, 12], true),
  picture(own('photo.jpg'), 'png', 'png', [16, 12]),
  picture(own('photo.bmp'), 'jpeg', 'jpg', [16, 12]),
  picture(own('photo.webp'), 'tiff', 'tif', [16, 12], true),
  picture(tif, 'png', 'png', sizeOf(tif)),
  picture(psd, 'bmp', 'bmp', sizeOf(psd)),
  picture(own('photo.png'), 'psd', 'psd', [16, 12], true),
  picture(own('photo.png'), 'tga', 'tga', [16, 12]),
  convert(
    'image',
    own('anim.gif'),
    'gif',
    (bytes) => {
      expect(pictureInfo(bytes).frames, 'each layer a frame').toBe(2)
    },
    { label: 'image' },
  ),
  convert(
    'image',
    own('photo.jpg'),
    'ico',
    (bytes) => {
      expect(pictureInfo(bytes).sizes).toEqual([16, 32, 48, 256])
    },
    { label: 'image' },
  ),
  {
    name: 'image: drawing.svg (Open with Image) → PNG',
    expect: [],
    async run(page, info) {
      const svg = own('drawing.svg')
      // an .svg opens in the SVG editor when SVG is on, else in Code & Text (file-kind.ts)
      const first = await openIn(page, svg, featureSvg ? 'svg' : 'code')
      await first.locator('.gladoffice-file-menu-trigger').click()
      await first.getByRole('menuitem', { name: 'Open with' }).click()
      await first.getByRole('menuitemcheckbox', { name: 'Image', exact: true }).click()
      await editor(page, 'image')
      const { path, bytes } = await saveAs(page, info, svg, 'png')
      const png = pictureInfo(bytes)
      expect([png.format, png.width, png.height]).toEqual(['png', 80, 60])
      return [path]
    },
  },
  {
    name: 'image: Batch convert of PNG, JPEG, BMP and GIF → a ZIP of WebP',
    expect: [],
    async run(page, info) {
      await page.goto('/#/new/image')
      const root = await editor(page, 'image')
      await fileMenuItem(page, /^Batch convert…/)
      const dialog = root.locator('[data-pe-dialog] [data-pe-batch]')
      const inputs = ['photo.png', 'photo.jpg', 'photo.bmp', 'anim.gif']
      await dialog.locator('[data-pe-batch-input]').setInputFiles(inputs.map(own))
      await expect(dialog.locator('[data-pe-batch-files] li')).toHaveCount(inputs.length)
      // WebP where this browser writes it, else PNG (image-editor.md, Never a wrong label)
      // the shared Select: its trigger opens the list, a row picks
      await dialog.locator('[data-pe-batch-format]').click()
      const webp = (await dialog.locator('[role="option"][data-value="webp"]').count()) > 0
      const format = webp ? 'webp' : 'png'
      await dialog.locator(`[role="option"][data-value="${format}"]`).click()
      const next = page.waitForEvent('download')
      await dialog.locator('[data-pe-batch-run]').click()
      const path = info.outputPath('images.zip')
      await (await next).saveAs(path)
      const { unzipSync } = await import('fflate')
      const files = unzipSync(bytesOf(path))
      expect(Object.keys(files)).toHaveLength(inputs.length)
      for (const [name, bytes] of Object.entries(files)) {
        const out = pictureInfo(bytes)
        expect([name, out.format, out.width, out.height]).toEqual([name, format, 16, 12])
      }
      return [path]
    },
  },
]

/** a legacy-encoded text opens readable in Code & Text and saves as UTF-8, or in its own encoding on request */
function encoding(file: string, sample: string, back?: string): ViewerCase {
  return {
    name: `text: ${file} → ${back ? back.toUpperCase() : 'UTF-8'}`,
    expect: [],
    async run(page, info) {
      const code = await openIn(page, own(file), 'code')
      const content = code.locator('.cm-content')
      await expect(content).toContainText(sample)
      if (back) {
        await code.locator('.code-encoding-picker').click()
        await code.locator(`.code-status-menu [data-group="save"] [data-value="${back}"]`).click()
      }
      await content.click()
      await page.keyboard.press('Control+End')
      await page.keyboard.type('!')
      const { path, bytes } = await saveAs(page, info, file, '', 'txt')
      const text = decodeTextAs(bytes, (back ?? 'utf-8') as never).text
      expect(text).toContain(sample)
      expect(text).toContain('!')
      if (!back) expect(new TextDecoder('utf-8', { fatal: true }).decode(bytes)).toContain(sample)
      return [path]
    },
  }
}
const text: ViewerCase[] = [
  encoding('sjis.txt', '東京の人口は'),
  encoding('euckr.txt', '서울의 인구는'),
  encoding('gbk.txt', '东京有三千七百万人', 'gb18030'),
  encoding('utf16.txt', 'Grüße, 你好', 'utf-8'),
]

export const viewers: ViewerCase[] = [
  ...ebook,
  ...archive,
  ...font,
  ...email,
  ...calendar,
  ...notebook,
  ...video,
  ...model,
  ...audio,
  ...pictures,
  ...text,
]
