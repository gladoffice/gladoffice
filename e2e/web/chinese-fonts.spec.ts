// SPDX-License-Identifier: Apache-2.0
import { expect, test, type Page, type TestInfo } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { unzipSync, strFromU8 } from 'fflate'
import { PDFDict, PDFDocument, PDFName, PDFRawStream, decodePDFRawStream } from 'pdf-lib'
import fontkit from '@pdf-lib/fontkit'
import { createDocument, createText } from '../../packages/artboard/src/utils/factory'
import { dropFile, editor, fallbackFileApis, saveDownload } from './helpers'
import { independentlyReadPdfText } from './pdf-helpers'

async function exportFile(page: Page, kind: 'design' | 'slides', format: string, info: TestInfo) {
  const frame = await editor(page, kind)
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: /^Export / }).click()
  const dialog = frame.getByRole('dialog', { name: 'Export', exact: true })
  await dialog.getByTitle(`Export as ${format}`, { exact: true }).click()
  const next = page.waitForEvent('download')
  await dialog.getByRole('button', { name: 'Export', exact: true }).click()
  const download = await next
  const path = info.outputPath(download.suggestedFilename())
  await download.saveAs(path)
  await expect(dialog).toBeHidden()
  return new Uint8Array(await readFile(path))
}

test('Simplified Chinese fonts apply from the picker and export subset PDF text and PPTX names', async ({
  page,
}, info) => {
  await fallbackFileApis(page)
  await page.goto('/')
  const samples = [
    '春日山水 ABC かな 한글 體國',
    '春日山水 ABC かな',
    '春日山水 ABC かな',
    '春日山水 ABC かな 體國',
  ]
  const families = [
    'GladOffice WenKai GB',
    'GladOffice Joy Sans',
    'Zhuque Fangsong',
    'Resource Han Rounded CN',
  ]
  const postscriptNames = [
    'GladOfficeWenKaiGB-Regular',
    'GladOfficeJoySans-Oblique',
    'ZhuqueFangsong-Regular',
    'Resource-Han-Rounded-CN-Regular',
  ]
  const doc = createDocument({ width: 1080, height: 900 })
  doc.pages[0]!.elements = samples.map((text, i) =>
    createText({ text, fontFamily: 'Inter', fontSize: 42, x: 70, y: 90 + i * 180, width: 940 }),
  )
  await dropFile(
    page,
    'Chinese fonts.glad',
    Buffer.from(JSON.stringify(doc)),
    'application/vnd.gladoffice+json',
  )
  const frame = await editor(page, 'design')
  for (const [i, family] of families.entries()) {
    const text = frame.locator(`[data-el-id="${doc.pages[0]!.elements[i]!.id}"]`).last()
    await text.click()
    await frame.getByTitle('Font family', { exact: true }).click()
    await frame.getByRole('combobox', { name: 'Font family' }).fill(family)
    const option = frame.locator(`[data-font-family="${family}"]`)
    await expect(option).toHaveAttribute('data-group', 'gladoffice')
    await option.click()
    await expect(frame.getByTitle('Font family', { exact: true })).toHaveText(family)
    await expect
      .poll(() =>
        text.evaluate(async (element, name) => {
          await document.fonts.ready
          const rendered = element.querySelector('[style*="font-family"]') ?? element
          return {
            family: getComputedStyle(rendered).fontFamily,
            loaded: [...document.fonts].some(
              (font) => font.family.replace(/["']/g, '') === name && font.status === 'loaded',
            ),
          }
        }, family),
      )
      .toMatchObject({ family: expect.stringContaining(family), loaded: true })
  }
  await page.screenshot({ path: info.outputPath('chinese-fonts-design.png'), fullPage: true })
  const saved = await saveDownload(page, info, 'chinese-fonts.glad')
  const stored = JSON.parse(saved.bytes.toString('utf8'))
  expect(stored.pages[0].elements.map((el: { fontFamily: string }) => el.fontFamily)).toEqual(
    families,
  )

  const bytes = await exportFile(page, 'design', 'PDF', info)
  const text = (await independentlyReadPdfText(bytes)).replace(/\s/g, '')
  for (const sample of samples) expect(text).toContain(sample.replace(/\s/g, ''))
  const pdf = await PDFDocument.load(bytes)
  const programs = pdf.context.enumerateIndirectObjects().flatMap(([, object]) => {
    if (
      !(object instanceof PDFDict) ||
      object.get(PDFName.of('Type')) !== PDFName.of('FontDescriptor')
    )
      return []
    const program = object.lookup(PDFName.of('FontFile2'))
    return program instanceof PDFRawStream
      ? [fontkit.create(decodePDFRawStream(program).decode())]
      : []
  })
  expect(programs.length).toBeGreaterThan(1)
  for (const name of postscriptNames)
    expect(
      programs.some((font) => font.postscriptName === name),
      name,
    ).toBe(true)
  for (const font of programs) {
    expect(postscriptNames).toContain(font.postscriptName)
    expect(font.numGlyphs).toBeLessThan(80)
    for (const cp of font.characterSet.filter((cp) => cp !== 32 && cp !== 0xffff))
      expect(
        font.glyphForCodePoint(cp).path.toSVG().length,
        String.fromCodePoint(cp),
      ).toBeGreaterThan(0)
  }

  // PPTX export is available for decks: reopen the saved sample as a deck.
  stored.kind = 'deck'
  await dropFile(
    page,
    'Chinese fonts deck.glad',
    Buffer.from(JSON.stringify(stored)),
    'application/vnd.gladoffice+json',
  )
  const pptx = unzipSync(await exportFile(page, 'slides', 'PowerPoint', info))
  const slide = strFromU8(pptx['ppt/slides/slide1.xml']!)
  for (const family of families) expect(slide).toContain(`typeface="${family}"`)
  for (const sample of samples) expect(slide).toContain(sample)
})
