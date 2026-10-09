// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test'
import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import JSZip from 'jszip'
import { PDFDocument, PDFName, PDFArray, PDFDict, PDFString, PDFHexString } from 'pdf-lib'
import {
  closeActive,
  editor,
  fallbackFileApis,
  openFile,
  openInCompatibilityMode,
  repoRoot,
  saveDownload,
  type IslandKind,
} from './helpers'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

const fixtures: { kind: IslandKind; path: string }[] = [
  { kind: 'docs', path: 'fixtures/generated/simple.docx' },
  { kind: 'sheets', path: 'fixtures/blank/blank.xlsx' },
  { kind: 'slides', path: 'packages/pptx-engine/tests/fixtures/01_standard_business.pptx' },
]
async function renderedSlideLines(
  frame: import('@playwright/test').FrameLocator,
): Promise<string[]> {
  return frame.locator('body').evaluate(async () => {
    const api = (window as unknown as { slidesApi: { getRenderSlides(): Promise<unknown> } })
      .slidesApi
    const lines: string[] = []
    const visit = (value: unknown): void => {
      if (Array.isArray(value)) {
        value.forEach(visit)
      } else if (value && typeof value === 'object') {
        const record = value as Record<string, unknown>
        if (Array.isArray(record.runs)) {
          // Layout splits words and spaces into individual glyph runs. Read
          // the ordered rendered line, not an incidental JSON representation.
          lines.push(
            record.runs
              .map((run: unknown) => {
                if (!run || typeof run !== 'object') return ''
                const text = (run as Record<string, unknown>).text
                return typeof text === 'string' ? text : ''
              })
              .join(''),
          )
        } else {
          Object.values(record).forEach(visit)
        }
      }
    }
    visit(await api.getRenderSlides())
    return lines
  })
}

async function assertFixtureRendered(
  frame: import('@playwright/test').FrameLocator,
  kind: IslandKind,
): Promise<void> {
  if (kind === 'docs') {
    await expect(frame.locator('.tiptap').first()).toContainText('第一段。')
  } else if (kind === 'sheets') {
    await expect(frame.locator('#univer-container canvas').first()).toBeVisible()
    await expect(frame.getByText('Roundtrip Data', { exact: true }).first()).toBeVisible()
    await expect
      .poll(() =>
        frame.locator('body').evaluate(() => {
          const debug = (
            window as Window & {
              __gladofficeDebug?: {
                univerAPI?: {
                  getActiveWorkbook(): {
                    getActiveSheet(): { getRange(range: string): { getValue(): unknown } }
                  }
                }
              }
            }
          ).__gladofficeDebug
          return debug?.univerAPI?.getActiveWorkbook().getActiveSheet().getRange('A1').getValue()
        }),
      )
      .toBe('Browser workbook fixture')
  } else if (kind === 'slides') {
    await expect(frame.locator('.stage-wrap .konvajs-content canvas').first()).toBeVisible()
    await expect(frame.locator('.slide-list [role="option"]')).toHaveCount(5)
    await expect.poll(() => renderedSlideLines(frame)).toContain('Q3 Business Review')
  }
}

for (const fixture of fixtures) {
  test(`${fixture.kind}: unchanged upstream OOXML is byte-identical through browser open/save/reopen`, async ({
    page,
  }, testInfo) => {
    let inputPath = resolve(repoRoot, fixture.path)
    let original: Buffer = await readFile(inputPath)
    if (fixture.kind === 'sheets') {
      // Seed the real upstream template: a blank fallback must not satisfy a
      // parser/renderer assertion just because pristine export returns bytes.
      const workbook = await JSZip.loadAsync(original)
      const xml = await workbook.file('xl/workbook.xml')!.async('string')
      workbook.file('xl/workbook.xml', xml.replace('name="Sheet1"', 'name="Roundtrip Data"'))
      const sheet = await workbook.file('xl/worksheets/sheet1.xml')!.async('string')
      workbook.file(
        'xl/worksheets/sheet1.xml',
        sheet.replace(
          '<sheetData></sheetData>',
          '<sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Browser workbook fixture</t></is></c><c r="B1"><v>42</v></c></row></sheetData>',
        ),
      )
      original = await workbook.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
      inputPath = testInfo.outputPath('populated-upstream-template.xlsx')
      await writeFile(inputPath, original)
    }
    // compatibility mode keeps a .pptx byte for byte; the new Slides rebuilds it
    if (fixture.kind === 'slides') await openInCompatibilityMode(page, inputPath)
    else await openFile(page, inputPath)
    await assertFixtureRendered(await editor(page, fixture.kind), fixture.kind)
    const extension = fixture.path.split('.').pop()!
    const saved = await saveDownload(page, testInfo, `roundtrip.${extension}`)
    expect(saved.bytes.equals(original)).toBe(true)
    await closeActive(page)
    if (fixture.kind === 'slides') await openInCompatibilityMode(page, saved.path)
    else await openFile(page, saved.path)
    await assertFixtureRendered(await editor(page, fixture.kind), fixture.kind)
    const second = await saveDownload(page, testInfo, `reopened.${extension}`)
    expect(second.bytes.equals(original)).toBe(true)
  })
}

for (const item of [
  { kind: 'docs' as const, action: 'New Doc', selector: '.tiptap', extension: 'docx' },
  { kind: 'code' as const, action: 'New Text', selector: '.cm-content', extension: 'txt' },
]) {
  test(`${item.kind}: create, edit, save, and reopen real editor content`, async ({
    page,
  }, testInfo) => {
    await page.getByRole('button', { name: item.action, exact: true }).click()
    const frame = await editor(page, item.kind)
    const input = frame.locator(item.selector).first()
    await expect(input).toBeVisible()
    await input.click()
    await page.keyboard.press('ControlOrMeta+End')
    await page.keyboard.type('GladOffice browser roundtrip')
    await expect(input).toContainText('GladOffice browser roundtrip')
    const saved = await saveDownload(page, testInfo, `edited.${item.extension}`)
    expect(saved.bytes.byteLength).toBeGreaterThan(20)
    await closeActive(page)
    await openFile(page, saved.path)
    const reopened = await editor(page, item.kind)
    await expect(reopened.locator(item.selector).first()).toContainText('GladOffice browser roundtrip')
  })
}

test('sheets: edit A1, save and reopen workbook with the new value', async ({ page }, testInfo) => {
  await page.getByRole('button', { name: 'New Sheet', exact: true }).click()
  const frame = await editor(page, 'sheets')
  await expect(frame.locator('#univer-container canvas').first()).toBeVisible()
  const input = frame.locator('#univer-container [contenteditable="true"]').first()
  await input.focus()
  await page.keyboard.type('424242')
  await page.keyboard.press('Enter')
  await expect(page.locator('.tab.is-dirty')).toHaveCount(1)
  const saved = await saveDownload(page, testInfo, 'edited.xlsx')
  await closeActive(page)
  await openFile(page, saved.path)
  const reopened = await editor(page, 'sheets')
  await expect(reopened.locator('#univer-container canvas').first()).toBeVisible()
  // Inspect the workbook exported after a real browser reopen. This exercises
  // the real engine without relying on development-only renderer debug globals.
  const exported = await saveDownload(page, testInfo, 'reopened-edited.xlsx')
  const workbook = await JSZip.loadAsync(exported.bytes)
  const worksheet = await workbook.file('xl/worksheets/sheet1.xml')?.async('string')
  expect(worksheet).toMatch(/<c\b[^>]*\br="A1"[^>]*>[\s\S]*?<v>424242<\/v>/)
})

test('slides: insert text, save and reopen presentation content', async ({ page }, testInfo) => {
  // GenOffice Slides, in compatibility mode, on a blank deck
  await openInCompatibilityMode(page, resolve(repoRoot, 'fixtures/blank/blank.pptx'))
  const frame = await editor(page, 'slides')
  const canvas = frame.locator('.stage-wrap .konvajs-content').first()
  await expect(canvas).toBeVisible()
  await frame.getByRole('button', { name: 'Insert', exact: true }).click()
  await frame.getByRole('button', { name: 'Text Box', exact: true }).click()
  await canvas.click({ position: { x: 130, y: 130 } })
  const text = frame.locator('.slide-text-editor[contenteditable="true"]').first()
  await expect(text).toBeVisible()
  await text.fill('GladOffice slide roundtrip')
  await page.keyboard.press('Escape')
  const saved = await saveDownload(page, testInfo, 'edited.pptx')
  await closeActive(page)
  await openInCompatibilityMode(page, saved.path)
  const reopened = await editor(page, 'slides')
  await expect(reopened.locator('.konvajs-content canvas').first()).toBeVisible()
  await expect.poll(() => renderedSlideLines(reopened)).toContain('GladOffice slide roundtrip')
})

async function samplePdf(testInfo: import('@playwright/test').TestInfo, name: string) {
  const document = await PDFDocument.create()
  const page = document.addPage([500, 650])
  page.drawText('GladOffice PDF browser test', { x: 50, y: 580, size: 20 })
  page.drawText('A second line of body text for the converter.', { x: 50, y: 540, size: 12 })
  const path = testInfo.outputPath(name)
  await writeFile(path, await document.save())
  return path
}

test('pdf: annotate, save and reopen a valid PDF', async ({ page }, testInfo) => {
  await openFile(page, await samplePdf(testInfo, 'original.pdf'))
  const frame = await editor(page, 'pdf')
  const sheet = frame.getByTestId('page-0')
  await expect(sheet.locator('canvas').first()).toBeVisible()
  await frame.getByTestId('tab-review').click()
  await frame.getByTestId('tool-note').click()
  await sheet.click({ position: { x: 120, y: 120 } })
  const contents = frame.getByTestId('prop-contents')
  await contents.fill('Browser saved annotation')
  await contents.blur()
  await expect(page.locator('.tab[aria-selected="true"]')).toHaveClass(/dirty/)
  const saved = await saveDownload(page, testInfo, 'annotated.pdf')
  const parsed = await PDFDocument.load(saved.bytes)
  const annotations = parsed.getPages()[0].node.lookup(PDFName.of('Annots'), PDFArray)
  const texts = annotations.asArray().map((ref) => {
    const annotation = parsed.context.lookup(ref, PDFDict)
    const value = annotation.lookup(PDFName.of('Contents'))
    return value instanceof PDFString || value instanceof PDFHexString ? value.decodeText() : ''
  })
  expect(texts).toContain('Browser saved annotation')
  await closeActive(page)
  await openFile(page, saved.path)
  const reopened = await editor(page, 'pdf')
  await expect(reopened.getByTestId('page-0').locator('canvas').first()).toBeVisible()
})

test('pdf converts to docx, pptx and xlsx in the browser', async ({ page }, testInfo) => {
  const requests: string[] = []
  page.on('request', (request) => requests.push(request.url()))
  await openFile(page, await samplePdf(testInfo, 'convert.pdf'))
  const frame = await editor(page, 'pdf')
  await expect(frame.getByTestId('page-0').locator('canvas').first()).toBeVisible()
  await frame.getByTestId('tab-convert').click()
  const download = page.waitForEvent('download')
  await frame.getByTestId('convert-to-word').click()
  const file = await download
  expect(file.suggestedFilename()).toBe('convert.docx')
  const path = testInfo.outputPath('convert.docx')
  await file.saveAs(path)
  const docx = await JSZip.loadAsync(await readFile(path))
  const body = await docx.file('word/document.xml')!.async('string')
  expect(body).toContain('GladOffice PDF browser test')
  expect(body).toContain('second line of body text')
  const convert = async (testId: string, name: string) => {
    const next = page.waitForEvent('download')
    await frame.getByTestId(testId).click()
    const result = await next
    expect(result.suggestedFilename()).toBe(name)
    const target = testInfo.outputPath(name)
    await result.saveAs(target)
    return JSZip.loadAsync(await readFile(target))
  }
  const pptx = await convert('convert-to-powerpoint', 'convert.pptx')
  expect(await pptx.file('ppt/slides/slide1.xml')!.async('string')).toContain(
    'GladOffice PDF browser test',
  )
  const xlsx = await convert('convert-to-excel', 'convert.xlsx')
  const cells = await Promise.all(
    Object.keys(xlsx.files)
      .filter((path) => /^xl\/(?:sharedStrings|worksheets\/sheet\d+)\.xml$/.test(path))
      .map((path) => xlsx.file(path)!.async('string')),
  )
  expect(cells.join('\n')).toContain('GladOffice PDF browser test')
  const origin = new URL(page.url()).origin
  expect(
    requests.filter(
      (url) => !url.startsWith(origin) && !url.startsWith('blob:') && !url.startsWith('data:'),
    ),
  ).toEqual([])
})
