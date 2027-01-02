// SPDX-License-Identifier: Apache-2.0
// Docs File › Export PDF and Export Pages as Images in the browser
// (docs/spec/docs-pdf-export.md). The assertions read the actual bytes: page count and
// sizes with pdf-lib, text with pdf.js, embedded faces with fontkit, the page picture
// with the browser's own JPEG decoder.
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { crc32, deflateSync } from 'node:zlib'
import JSZip from 'jszip'
import * as fontkitModule from '@pdf-lib/fontkit'
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFRawStream,
  PDFString,
  decodePDFRawStream,
  type PDFPage,
} from 'pdf-lib'
import { buildDocx } from '../../packages/docx-engine/tests/helpers/build-docx'
import {
  closeActive,
  continueReplacedFonts,
  dropFile,
  editor,
  fallbackFileApis,
  repoRoot,
} from './helpers'
import { independentlyReadPdfText } from './pdf-helpers'

test.slow()

// its typings name `create`; the CommonJS build may arrive as `default`
const fontkit =
  (fontkitModule as unknown as { default?: typeof fontkitModule }).default ?? fontkitModule

const FIRST = 'Alpha opens the landscape section'
const CJK = '中文导出测试'
const GLADOFFICE = 'Lato draws this line'
const LAST = 'Omega closes the portrait section'
const LINK = 'https://example.com/gladoffice'

/** A solid-colour RGB PNG. */
function solidPng(width: number, height: number, [r, g, b]: [number, number, number]): Buffer {
  const row = Buffer.alloc(1 + width * 3)
  for (let x = 0; x < width; x++) row.set([r, g, b], 1 + x * 3)
  const raw = Buffer.concat(Array.from({ length: height }, () => row))
  const chunk = (type: string, data: Buffer) => {
    const length = Buffer.alloc(4)
    length.writeUInt32BE(data.length)
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data])
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(crc32(body))
    return Buffer.concat([length, body, crc])
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header.set([8, 2, 0, 0, 0], 8)
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

const run = (text: string, fonts = '') =>
  `<w:r><w:rPr>${fonts}</w:rPr><w:t xml:space="preserve">${text}</w:t></w:r>`
const calibri = '<w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="SimSun"/>'
const times = '<w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman"/>'
// a GladOffice font (docs/spec/fonts.md): embedded as itself
const lato = '<w:rFonts w:ascii="Lato" w:hAnsi="Lato"/>'
// a 2 × 1 inch red picture
const picture =
  '<w:p><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0">' +
  '<wp:extent cx="1828800" cy="914400"/><wp:docPr id="1" name="Red"/>' +
  '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
  '<pic:pic><pic:nvPicPr><pic:cNvPr id="1" name="red.png"/><pic:cNvPicPr/></pic:nvPicPr>' +
  '<pic:blipFill><a:blip r:embed="rIdRed"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>' +
  '<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1828800" cy="914400"/></a:xfrm>' +
  '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic>' +
  '</a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>'

/** Two sections: US Letter landscape, then A4 portrait. */
async function openSections(page: Page): Promise<FrameLocator> {
  const bytes = await buildDocx({
    bodyXml:
      `<w:p>${run(FIRST, calibri)}</w:p>` +
      `<w:p><w:hyperlink r:id="rIdLink">${run('Visit the example site', calibri)}</w:hyperlink></w:p>` +
      `<w:p>${run(CJK, calibri)}</w:p>` +
      `<w:p>${run(GLADOFFICE, lato)}</w:p>` +
      picture +
      '<w:p><w:pPr><w:sectPr><w:pgSz w:w="15840" w:h="12240" w:orient="landscape"/>' +
      '<w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/>' +
      '</w:sectPr></w:pPr></w:p>' +
      `<w:p>${run(LAST, times)}</w:p>`,
    extraRels:
      `<Relationship Id="rIdLink" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${LINK}" TargetMode="External"/>` +
      '<Relationship Id="rIdRed" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/red.png"/>',
    binaryParts: [
      {
        path: 'word/media/red.png',
        base64: solidPng(64, 32, [220, 20, 20]).toString('base64'),
        extension: 'png',
        contentType: 'image/png',
      },
    ],
  })
  await dropFile(
    page,
    'Sections.docx',
    Buffer.from(bytes),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  )
  const frame = await editor(page, 'docs')
  await expect(frame.locator('.editor-scroll .tiptap')).toContainText(LAST)
  return frame
}

async function fileMenu(frame: FrameLocator, name: string): Promise<void> {
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name, exact: true }).click()
}

const round1 = (value: number) => Math.round(value * 10) / 10
const sizeOf = (page: PDFPage) => [round1(page.getWidth()), round1(page.getHeight())]

/** The embedded font programs (FontFile2) of a PDF. */
function embeddedFonts(pdf: PDFDocument): Uint8Array[] {
  const fonts: Uint8Array[] = []
  for (const [, object] of pdf.context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFDict)) continue
    if (object.get(PDFName.of('Type')) !== PDFName.of('FontDescriptor')) continue
    const stream = pdf.context.lookup(object.get(PDFName.of('FontFile2')))
    if (stream instanceof PDFRawStream) fonts.push(decodePDFRawStream(stream).decode())
  }
  return fonts
}

/** Every character of `text` has an outline in some embedded face (no blank glyphs). */
function expectOutlines(fonts: Uint8Array[], text: string): void {
  const faces = fonts.map((bytes) => fontkit.create(bytes))
  for (const char of text.replace(/\s/g, '')) {
    const codePoint = char.codePointAt(0)!
    const face = faces.find((f) => f.hasGlyphForCodePoint(codePoint))
    expect(face, `an embedded face draws ${char}`).toBeTruthy()
    const { minX, maxX } = face!.glyphForCodePoint(codePoint).bbox
    expect(maxX - minX, `${char} has an outline`).toBeGreaterThan(0)
  }
}

/** The page's picture: its one JPEG image XObject. */
function pagePicture(pdf: PDFDocument, page: PDFPage): Uint8Array {
  const xobjects = page.node.Resources()?.lookup(PDFName.of('XObject'), PDFDict)
  for (const [, ref] of xobjects?.entries() ?? []) {
    const stream = pdf.context.lookup(ref)
    if (
      stream instanceof PDFRawStream &&
      stream.dict.get(PDFName.of('Filter')) === PDFName.of('DCTDecode')
    )
      return stream.contents
  }
  throw new Error('the page has no picture')
}

/** Pixels of a JPEG close to the picture's red and to white, decoded by the browser. */
async function pictureColours(
  page: Page,
  jpeg: Uint8Array,
): Promise<{ red: number; white: number; total: number }> {
  return page.evaluate(async (base64) => {
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
    const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }))
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
    const context = canvas.getContext('2d')!
    context.drawImage(bitmap, 0, 0)
    const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height)
    let red = 0
    let white = 0
    for (let i = 0; i < data.length; i += 4) {
      if (data[i]! > 170 && data[i + 1]! < 90 && data[i + 2]! < 90) red += 1
      if (data[i]! > 245 && data[i + 1]! > 245 && data[i + 2]! > 245) white += 1
    }
    return { red, white, total: data.length / 4 }
  }, Buffer.from(jpeg).toString('base64'))
}

/** The link annotations' URIs of a page. */
function linkUris(page: PDFPage): string[] {
  const annots = page.node.lookupMaybe(PDFName.of('Annots'), PDFArray)
  const uris: string[] = []
  for (let i = 0; i < (annots?.size() ?? 0); i++) {
    const annot = annots!.lookup(i, PDFDict)
    const action = annot.lookupMaybe(PDFName.of('A'), PDFDict)
    const uri = action?.get(PDFName.of('URI'))
    if (uri instanceof PDFHexString || uri instanceof PDFString) uris.push(uri.decodeText())
  }
  return uris
}

test.describe('with downloads', () => {
  test.beforeEach(async ({ page }) => {
    await fallbackFileApis(page)
    await page.goto('/')
  })

  test('Docs File › Export PDF writes mixed-paper pages with real text, fonts, images and links', async ({
    page,
  }, testInfo) => {
    const frame = await openSections(page)
    // document content, not chrome: the dark theme exports the same white paper
    await page.getByRole('button', { name: 'Theme: light', exact: true }).click()
    await expect(page.locator('#theme-button')).toHaveAccessibleName('Theme: dark')
    const next = page.waitForEvent('download', { timeout: 150_000 })
    await fileMenu(frame, 'Export PDF')
    await continueReplacedFonts(page, 'SimSun')
    const download = await next
    expect(download.suggestedFilename()).toBe('Sections.pdf')
    const path = testInfo.outputPath('Sections.pdf')
    await download.saveAs(path)
    const bytes = await readFile(path)
    expect(bytes.subarray(0, 5).toString('latin1')).toBe('%PDF-')

    const pdf = await PDFDocument.load(bytes)
    // one PDF page per document page, each with its own section's paper
    expect(pdf.getPageCount()).toBe(2)
    expect(sizeOf(pdf.getPage(0))).toEqual([792, 612])
    expect(sizeOf(pdf.getPage(1))).toEqual([595.3, 841.9])

    // the text is real PDF text, not part of the picture
    const text = await independentlyReadPdfText(bytes)
    expect(text).toContain(FIRST)
    expect(text).toContain(CJK)
    expect(text).toContain(GLADOFFICE)
    expect(text).toContain(LAST)
    expect(text.indexOf(FIRST)).toBeLessThan(text.indexOf(LAST))

    // fonts embedded (subset), every drawn character with an outline
    const fonts = embeddedFonts(pdf)
    expect(fonts.length).toBeGreaterThanOrEqual(2)
    expectOutlines(fonts, FIRST + CJK + GLADOFFICE + LAST)
    // the GladOffice font is embedded as itself, the CJK text in the GladOffice Noto Sans SC
    const names = fonts.map((font) => fontkit.create(font).familyName)
    expect(names).toContain('Lato')
    expect(names.some((name) => name?.startsWith('Noto Sans SC'))).toBe(true)
    // a subset of the 10 MB CJK face, not all of it
    expect(bytes.length).toBeLessThan(3_000_000)

    // the picture shows the embedded image: 2 × 1 inch at 192 dpi is 73,728 pixels
    const picture = pagePicture(pdf, pdf.getPage(0))
    const pixels = await pictureColours(page, picture)
    expect(pixels.red).toBeGreaterThan(60_000)
    // on white paper (2112 × 1632 pixels), with no editor guide lines or chrome
    expect(pixels.white / pixels.total).toBeGreaterThan(0.95)
    // the hyperlink is a link annotation
    expect(linkUris(pdf.getPage(0))).toEqual([LINK])

    await expect(frame.locator('.status-msg')).toContainText('Sections.pdf')
    // the fonts drawn in a similar face for want of their bytes are named (no Local Font
    // Access); Calibri, drawn in its metric-compatible Carlito, is not
    await expect(frame.locator('.status-msg')).toContainText('SimSun')
    await expect(frame.locator('.status-msg')).not.toContainText('Calibri')
    await expect(frame.locator('.status-msg')).not.toContainText('Lato')
    await expect(page.locator('.tab.is-dirty')).toHaveCount(0)
  })

  test('Docs Export PDF draws equations as the preview does, without the Edit button', async ({
    page,
  }, testInfo) => {
    // Word draws these correctly (fixtures/docs/README.md); radicals and fraction bars
    // moved away from their content and every display equation printed "Edit"
    const name = '16-equations.docx'
    await dropFile(
      page,
      name,
      await readFile(resolve(repoRoot, 'fixtures/docs', name)),
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    )
    const frame = await editor(page, 'docs')
    await expect(frame.locator('.editor-scroll .tiptap')).toContainText('Quadratic formula')
    const next = page.waitForEvent('download', { timeout: 150_000 })
    await fileMenu(frame, 'Export PDF')
    const path = testInfo.outputPath('16-equations.pdf')
    await (await next).saveAs(path)
    const bytes = await readFile(path)
    const text = await independentlyReadPdfText(bytes)
    expect(text).toContain('Quadratic formula')
    expect(text).not.toContain('Edit')

    // where each fraction bar and radical overbar belongs on the first sheet, as a share
    // of the sheet: between numerator and denominator, above the radicand. The export
    // closed the preview it opened (docs/spec/docs-pdf-export.md, Progress: "close it
    // again when the export ends", 2026-11-19), so open it to measure
    await expect(frame.locator('.pagination-preview')).toHaveCount(0)
    await frame.locator('.ribbon-tabs').getByRole('tab', { name: 'View', exact: true }).click()
    await frame
      .locator('.ribbon-body')
      .getByRole('button', { name: 'Page Preview', exact: true })
      .click()
    const sheet = frame.locator('.pagination-preview .pv-page').first()
    await expect(sheet).toBeVisible()
    const rules = await sheet.evaluate((element) => {
      const box = element.getBoundingClientRect()
      const share = (r: DOMRect) => ({
        left: (r.left - box.left) / box.width,
        right: (r.right - box.left) / box.width,
        top: (r.top - box.top) / box.height,
        bottom: (r.bottom - box.top) / box.height,
      })
      const union = (parts: Element[]) => {
        const rects = parts.map((part) => part.getBoundingClientRect())
        return new DOMRect(
          Math.min(...rects.map((r) => r.left)),
          Math.min(...rects.map((r) => r.top)),
          Math.max(...rects.map((r) => r.right)) - Math.min(...rects.map((r) => r.left)),
          Math.max(...rects.map((r) => r.bottom)) - Math.min(...rects.map((r) => r.top)),
        )
      }
      // the sheet holds more of the document than shows through its page window
      const windows = Array.from(element.querySelectorAll('.pv-clip'), (clip) =>
        clip.getBoundingClientRect(),
      )
      const shows = (e: Element) => {
        const r = e.getBoundingClientRect()
        return windows.some(
          (w) => r.top >= w.top && r.bottom <= w.bottom && r.left >= w.left && r.right <= w.right,
        )
      }
      const out: { kind: string; left: number; right: number; from: number; to: number }[] = []
      for (const frac of element.querySelectorAll('mfrac')) {
        const [num, den] = Array.from(frac.children)
        if (!num || !den || !shows(frac)) continue
        const n = share(num.getBoundingClientRect())
        const d = share(den.getBoundingClientRect())
        const f = share(frac.getBoundingClientRect())
        out.push({ kind: 'fraction', left: f.left, right: f.right, from: n.bottom, to: d.top })
      }
      for (const root of element.querySelectorAll('msqrt')) {
        if (!shows(root)) continue
        const content = share(union(Array.from(root.children)))
        const r = share(root.getBoundingClientRect())
        out.push({
          kind: 'radical',
          left: content.left,
          right: content.right,
          from: r.top,
          to: content.top,
        })
      }
      return out
    })
    expect(rules.filter((rule) => rule.kind === 'fraction').length).toBeGreaterThanOrEqual(2)
    expect(rules.filter((rule) => rule.kind === 'radical').length).toBeGreaterThanOrEqual(2)

    // each one is drawn there in the page picture: a dark row across most of its width,
    // within 2 picture pixels (about 1 CSS px) of where the preview has it
    const pdf = await PDFDocument.load(bytes)
    const picture = pagePicture(pdf, pdf.getPage(0))
    const missing = await page.evaluate(
      async ({ base64, rules }) => {
        const data = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
        const bitmap = await createImageBitmap(new Blob([data], { type: 'image/jpeg' }))
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
        const context = canvas.getContext('2d')!
        context.drawImage(bitmap, 0, 0)
        const { width, height } = bitmap
        const pixels = context.getImageData(0, 0, width, height).data
        const dark = (x: number, y: number) => pixels[(y * width + x) * 4]! < 128
        const drawn = (rule: (typeof rules)[number]) => {
          const left = Math.round(rule.left * width)
          const right = Math.round(rule.right * width)
          const span = right - left
          for (
            let y = Math.floor(rule.from * height) - 2;
            y <= Math.ceil(rule.to * height) + 2;
            y++
          ) {
            let count = 0
            for (let x = left; x < right; x++) if (dark(x, y)) count += 1
            if (count >= span * 0.7) return true
          }
          return false
        }
        return rules.filter((rule) => !drawn(rule))
      },
      { base64: Buffer.from(picture).toString('base64'), rules },
    )
    expect(missing).toEqual([])
  })

  test('Docs File › Export Pages as Images writes one 192 dpi PNG per page', async ({
    page,
  }, testInfo) => {
    const frame = await openSections(page)
    const next = page.waitForEvent('download', { timeout: 150_000 })
    await fileMenu(frame, 'Export Pages as Images…')
    // Windows has SimSun and a picture draws it as installed, so nothing is asked there; a PDF
    // needs the font's file, which the browser does not give, and asks on every system
    if (process.platform !== 'win32') await continueReplacedFonts(page, 'SimSun')
    // a failed export reports itself in the status bar and writes nothing: stop
    // waiting for the download then, with the reason
    const failed = frame.locator('.status-msg', { hasText: 'Image export failed' })
    const failure = failed.waitFor({ timeout: 150_000 }).then(
      async () => {
        throw new Error((await failed.textContent()) ?? 'Image export failed')
      },
      () => new Promise<never>(() => {}),
    )
    next.catch(() => undefined)
    const download = await Promise.race([next, failure])
    expect(download.suggestedFilename()).toBe('Sections-pages.zip')
    const path = testInfo.outputPath('Sections-pages.zip')
    await download.saveAs(path)
    const zip = await JSZip.loadAsync(await readFile(path))
    expect(Object.keys(zip.files)).toEqual(['Sections-01.png', 'Sections-02.png'])
    const dimensions = []
    for (const name of Object.keys(zip.files)) {
      const png = Buffer.from(await zip.file(name)!.async('uint8array'))
      expect(png.subarray(1, 4).toString('latin1')).toBe('PNG')
      dimensions.push([png.readUInt32BE(16), png.readUInt32BE(20)])
    }
    // Letter landscape 11 × 8.5 in, A4 portrait 595.3 × 841.9 pt, at 192 dpi
    expect(dimensions).toEqual([
      [2112, 1632],
      [1587, 2245],
    ])
    await expect(frame.locator('.status-msg')).toContainText(
      'Exported 2 images to Sections-pages.zip',
    )
    await expect(page.locator('.tab.is-dirty')).toHaveCount(0)
  })

  test.describe('without the service worker', () => {
    // the production service worker precaches the subsetter, and page.route never sees
    // a request the worker answers
    test.use({ serviceWorkers: 'block' })

    test('Docs closing the document during PDF export writes nothing', async ({ page }) => {
      const frame = await openSections(page)
      // hold the export at its last step (the font subsetter loads after every page is drawn)
      let release!: () => void
      const gate = new Promise<void>((resolve) => (release = resolve))
      let held = false
      await page.route('**/harfbuzz-subset*.wasm', async (route) => {
        held = true
        await gate
        await route.continue().catch(() => undefined)
      })
      let downloads = 0
      page.on('download', () => (downloads += 1))
      await fileMenu(frame, 'Export PDF')
      await continueReplacedFonts(page, 'SimSun')
      await expect.poll(() => held, { timeout: 150_000 }).toBe(true)
      await closeActive(page)
      // closing would stop the export, so the shell asks first (shell.md, Long actions)
      const ask = page.getByRole('dialog', { name: /^Close Sections/ })
      await ask.getByRole('button', { name: 'Close anyway' }).click()
      await expect(page.locator('.tab')).toHaveCount(0)
      release()
      // give a late result every chance to arrive
      await page.waitForTimeout(3000)
      expect(downloads).toBe(0)
      await expect(page.locator('#save-dialog')).not.toBeVisible()
    })
  })
})

test('Docs File › Export PDF cancelled at the destination writes nothing', async ({ page }) => {
  // a save picker the user closes: after it showed (an abort within 500 ms is a broken
  // picker and downloads instead; docs/spec/shell.md, Saving)
  await page.addInitScript(() => {
    const target = window as Window & { __gladofficeDebugHooks?: boolean; __pickers?: number }
    target.__gladofficeDebugHooks = true
    Object.defineProperty(window, 'showOpenFilePicker', { value: undefined, configurable: true })
    Object.defineProperty(window, 'showSaveFilePicker', {
      configurable: true,
      value: async () => {
        target.__pickers = (target.__pickers ?? 0) + 1
        await new Promise((resolve) => setTimeout(resolve, 800))
        throw new DOMException('The user aborted a request.', 'AbortError')
      },
    })
  })
  await page.goto('/')
  const frame = await openSections(page)
  let downloads = 0
  page.on('download', () => (downloads += 1))
  const pickers = () =>
    page.evaluate(() => (window as Window & { __pickers?: number }).__pickers ?? 0)
  await fileMenu(frame, 'Export PDF')
  await continueReplacedFonts(page, 'SimSun')
  // the shell asks for a fresh click when rendering outlasted the user's gesture
  const continueSave = page.locator('#continue-save')
  await expect
    .poll(async () => (await continueSave.isVisible()) || (await pickers()) > 0, {
      timeout: 150_000,
    })
    .toBe(true)
  if (await continueSave.isVisible()) await continueSave.click()
  await expect(frame.locator('.status-msg')).toContainText('PDF export canceled')
  expect(await pickers()).toBe(1)
  expect(downloads).toBe(0)
  await expect(page.locator('.tab.is-dirty')).toHaveCount(0)
})
