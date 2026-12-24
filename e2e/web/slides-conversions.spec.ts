// SPDX-License-Identifier: Apache-2.0
// Slides and Design conversions in the Export dialog (docs/spec/conversions.md, 7. Slides
// and Design): handouts as Word, all pages as one ZIP, a design as PowerPoint.
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { strFromU8, unzipSync } from 'fflate'
import {
  createDocument,
  createPage,
  createShape,
  createText,
} from '../../packages/artboard/src/utils/factory'
import { dropFile, editor, fallbackFileApis } from './helpers'
import { GLAD_MIME, gladBytes } from './glad-file'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

function deck() {
  const doc = createDocument({ width: 1920, height: 1080, name: 'Review' })
  doc.kind = 'deck'
  doc.pages = [createPage(), createPage(), createPage()]
  doc.pages.forEach((page, i) => {
    page.elements.push(createText({ text: `Slide title ${i + 1}`, x: 160, y: 160, width: 1200 }))
  })
  doc.pages[0]!.notes = 'Open with the numbers.'
  doc.pages[2]!.notes = 'Thank the team.'
  return doc
}

async function open(page: Page, name: string, doc: object, kind: 'slides' | 'design') {
  await dropFile(page, name, gladBytes(doc), GLAD_MIME)
  return editor(page, kind)
}

/** File › Export…, pick a format, Export; the downloaded file's bytes */
async function exportAs(
  page: Page,
  frame: FrameLocator,
  format: string,
  testInfo: import('@playwright/test').TestInfo,
  allPages = false,
) {
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: /^Export / }).click()
  const dialog = frame.getByRole('dialog', { name: 'Export', exact: true })
  await dialog.getByTitle(`Export as ${format}`, { exact: true }).click()
  if (allPages) await dialog.getByRole('button', { name: /^All \(\d+\)$/ }).click()
  const next = page.waitForEvent('download', { timeout: 60_000 })
  await dialog.getByRole('button', { name: 'Export', exact: true }).click()
  const download = await next
  const path = testInfo.outputPath(download.suggestedFilename())
  await download.saveAs(path)
  return { name: download.suggestedFilename(), bytes: new Uint8Array(await readFile(path)) }
}

test('a deck exports handouts as a Word file', async ({ page }, testInfo) => {
  const frame = await open(page, 'Review.glad', deck(), 'slides')
  const file = await exportAs(page, frame, 'Handouts (Word)', testInfo)
  expect(file.name).toBe('Review-handouts.docx')
  const files = unzipSync(file.bytes)
  const xml = strFromU8(files['word/document.xml']!)
  expect(xml.match(/<w:tr[ >]/g)).toHaveLength(3)
  expect(xml.match(/<w:drawing>/g)).toHaveLength(3)
  for (const text of ['Slide 1', 'Slide 3', 'Open with the numbers.', 'Thank the team.'])
    expect(xml).toContain(text)
  // the thumbnails are real PNG pictures, 960 px wide
  const pictures = Object.entries(files).filter(([name]) => /^word\/media\/.+\.png$/.test(name))
  expect(pictures.length).toBeGreaterThanOrEqual(1)
  const png = pictures[0]![1]
  expect([...png.subarray(1, 4)]).toEqual([0x50, 0x4e, 0x47])
  expect(new DataView(png.buffer, png.byteOffset).getUint32(16)).toBe(960)
})

test('hidden slides stay out of a deck’s handouts and pictures until asked for', async ({
  page,
}, testInfo) => {
  const doc = deck()
  doc.pages[1]!.hidden = true
  doc.pages[1]!.notes = 'Do not show this.'
  const frame = await open(page, 'Review.glad', doc, 'slides')
  const handouts = async () =>
    strFromU8(
      unzipSync((await exportAs(page, frame, 'Handouts (Word)', testInfo)).bytes)[
        'word/document.xml'
      ]!,
    )
  const xml = await handouts()
  expect(xml).toContain('Slide 3')
  expect(xml).not.toMatch(/Slide 2|Do not show this/)
  const file = await exportAs(page, frame, 'PNG', testInfo, true)
  expect(Object.keys(unzipSync(file.bytes))).toHaveLength(2)
  // the switch is Print's, for this export only
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: /^Export / }).click()
  const dialog = frame.getByRole('dialog', { name: 'Export', exact: true })
  await dialog.getByTitle('Export as Handouts (Word)', { exact: true }).click()
  await dialog.locator('label', { hasText: 'Include hidden slides' }).click()
  const next = page.waitForEvent('download', { timeout: 60_000 })
  await dialog.getByRole('button', { name: 'Export', exact: true }).click()
  const all = unzipSync(await readFile((await (await next).path())!))
  expect(strFromU8(all['word/document.xml']!)).toContain('Do not show this')
  expect(await handouts()).not.toContain('Do not show this')
})

test('a deck exports all pages as a ZIP of PNG files', async ({ page }, testInfo) => {
  const frame = await open(page, 'Review.glad', deck(), 'slides')
  const file = await exportAs(page, frame, 'PNG', testInfo, true)
  expect(file.name).toBe('Review-png.zip')
  const files = unzipSync(file.bytes)
  expect(Object.keys(files)).toEqual(['Review-01.png', 'Review-02.png', 'Review-03.png'])
  for (const png of Object.values(files))
    expect([...png.subarray(1, 4)]).toEqual([0x50, 0x4e, 0x47])
})

test('a design exports as PowerPoint', async ({ page }, testInfo) => {
  const doc = createDocument({ width: 1080, height: 1350, name: 'Poster' })
  doc.kind = 'design'
  doc.pages = [createPage(), createPage()]
  // a longer second page fits the first page's size
  doc.pages[1]!.height = 2700
  doc.pages[1]!.elements.push(createShape({ x: 40, y: 2500, width: 1000, height: 160 }))
  const frame = await open(page, 'Poster.glad', doc, 'design')
  const file = await exportAs(page, frame, 'PowerPoint', testInfo)
  expect(file.name).toBe('Poster.pptx')
  const files = unzipSync(file.bytes)
  expect(Object.keys(files).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))).toHaveLength(2)
  const size = /<p:sldSz cx="(\d+)" cy="(\d+)"/.exec(strFromU8(files['ppt/presentation.xml']!))
  // a design px is a CSS px, 9525 EMU (docs/spec/editors/design.md, PDF and print page size)
  expect(size?.slice(1).map(Number)).toEqual([1080 * 9525, 1350 * 9525])
})
