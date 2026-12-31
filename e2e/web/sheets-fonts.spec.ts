// SPDX-License-Identifier: Apache-2.0
// Fonts in Sheets (docs/spec/fonts.md, Sheets and Exports): GladOffice fonts load before
// the cells that name them paint, the ribbon picks them through the shared picker, the
// print frame carries them, and Export PDF embeds them or names the fonts it could not.
import { expect, test, type Frame, type FrameLocator, type Page } from '@playwright/test'
import { readFile, writeFile } from 'node:fs/promises'
import JSZip from 'jszip'
import { PDFDict, PDFDocument, PDFName } from 'pdf-lib'
import { continueReplacedFonts, editor, fallbackFileApis, openFile } from './helpers'
import { independentlyReadPdfText } from './pdf-helpers'

/** A family no machine has, so no bytes exist for it. */
const MISSING = 'GladOffice Missing Face'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.addInitScript(() => {
    // headless browsers print silently
    window.print = () => {}
  })
  await page.goto('/')
})

/** An xlsx whose A1 is in Pacifico and B1 in a font that exists nowhere. */
async function fontWorkbook(b1 = 'Elsewhere'): Promise<Buffer> {
  const zip = new JSZip()
  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`,
  )
  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`,
  )
  zip.file(
    'xl/workbook.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheets><sheet name="Fonts" sheetId="1" r:id="rId1"/></sheets>
</workbook>`,
  )
  zip.file(
    'xl/_rels/workbook.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`,
  )
  zip.file(
    'xl/styles.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><sz val="14"/><name val="Pacifico"/></font><font><sz val="11"/><name val="${MISSING}"/></font></fonts>
<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>
<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>
</styleSheet>`,
  )
  // column A fits the text: with B1 filled, a longer text is cut at the cell edge as
  // in Excel, and the PDF keeps only the characters that show (packages/pdf-text)
  zip.file(
    'xl/worksheets/sheet1.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<cols><col min="1" max="1" width="24" customWidth="1"/></cols>
<sheetData><row r="1"><c r="A1" s="1" t="inlineStr"><is><t>GladOffice</t></is></c><c r="B1" s="2" t="inlineStr"><is><t>${b1}</t></is></c></row></sheetData>
</worksheet>`,
  )
  return zip.generateAsync({ type: 'nodebuffer' })
}

async function openFontWorkbook(page: Page): Promise<{ frame: FrameLocator; sheets: Frame }> {
  const path = test.info().outputPath('fonts.xlsx')
  await writeFile(path, await fontWorkbook())
  await openFile(page, path)
  const frame = await editor(page, 'sheets')
  await expect(frame.locator('#univer-container canvas').first()).toBeVisible()
  const handle = await page.locator('iframe[data-editor-kind="sheets"]').last().elementHandle()
  return { frame, sheets: (await handle!.contentFrame())! }
}

async function fileMenu(frame: FrameLocator, item: RegExp): Promise<void> {
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: item }).click()
}

test('opening a workbook loads the GladOffice fonts its cells name', async ({ page }) => {
  const { sheets } = await openFontWorkbook(page)
  // loaded with the open (canvas text never fetches a font), from our own origin
  await expect
    .poll(() => sheets.evaluate(() => document.fonts.check('14pt Pacifico', 'GladOffice')))
    .toBe(true)
  const sources = await sheets.evaluate(() =>
    performance
      .getEntriesByType('resource')
      .map((entry) => entry.name)
      .filter((name) => name.endsWith('.woff2')),
  )
  expect(sources.length).toBeGreaterThan(0)
  // our font site (docs/spec/architecture.md, Fonts site) or our origin, which serves the
  // bundled metric faces (Carlito for Calibri) with the app
  const own = [new URL(page.url()).origin, process.env.GLADOFFICE_TEST_FONTS_URL].filter(
    (base): base is string => !!base,
  )
  for (const source of sources)
    expect(
      own.some((base) => source.startsWith(base)),
      source,
    ).toBe(true)
})

test.describe('a slow font', () => {
  // a request the service worker makes would pass the route by
  test.use({ serviceWorkers: 'block' })

  test('a Chinese workbook opens before its slow font, and redraws in it once it arrives', async ({
    page,
  }) => {
    let release!: () => void
    const held = new Promise<void>((resolve) => (release = resolve))
    let asked = 0
    await page.route('**/NotoSansCJKsc-Regular-subset*', async (route) => {
      asked++
      await held
      await route.continue()
    })
    // whether the face was there when the grid last drew the cell's text: its status, since
    // WebKit's `fonts.check` says yes to a face still loading after its 3 s block period
    await page.addInitScript(() => {
      const draw = CanvasRenderingContext2D.prototype.fillText
      CanvasRenderingContext2D.prototype.fillText = function (...args) {
        if (args[0].includes('销'))
          Object.assign(window, {
            __drawnInFace: [...document.fonts].some(
              (face) => face.family.includes('Noto Sans CJK GO') && face.status === 'loaded',
            ),
          })
        return draw.apply(this, args)
      }
    })
    // Home may hold an editor frame already, made without the script above
    await page.reload()
    const path = test.info().outputPath('chinese.xlsx')
    await writeFile(path, await fontWorkbook('销售额'))
    await openFile(page, path)
    const app = (await editor(page, 'sheets')).locator('main.app-shell')
    const drawnInFace = () =>
      app.evaluate(() => (window as unknown as { __drawnInFace?: boolean }).__drawnInFace)
    await expect(app).toHaveAttribute('aria-busy', 'false')
    await expect.poll(drawnInFace).toBe(false)
    await expect.poll(() => asked).toBeGreaterThan(0)
    release()
    await expect.poll(drawnInFace).toBe(true)
  })
})

test('the ribbon font box picks a GladOffice font through the shared picker', async ({ page }) => {
  const { frame, sheets } = await openFontWorkbook(page)
  await frame
    .locator('canvas[id^="univer-sheet-main-canvas"]')
    .click({ position: { x: 200, y: 120 } })
  const box = frame.locator('button.select-like.font-name')
  await box.click()
  const search = frame.getByRole('combobox', { name: 'Font family' })
  await search.fill('Lobster Two')
  await frame.locator('[data-font-family="Lobster Two"]').click()
  await expect(box).toContainText('Lobster Two')
  // the font loaded before the format applied
  expect(await sheets.evaluate(() => document.fonts.check('11pt "Lobster Two"', 'A'))).toBe(true)
})

test('a cell pasted in a GladOffice font draws in that font', async ({ page, browserName }) => {
  const { frame, sheets } = await openFontWorkbook(page)
  const html = `<table><tr><td style="font-family:'Lobster Two'">Pasted</td></tr></table>`
  if (browserName !== 'webkit') {
    const source = await page.context().newPage()
    await source.setContent('<p contenteditable="true">Pasted</p>')
    await source.evaluate((html) => {
      document.addEventListener('copy', (event) => {
        event.preventDefault()
        event.clipboardData!.setData('text/html', html)
        event.clipboardData!.setData('text/plain', 'Pasted')
      })
    }, html)
    await source.locator('p').click()
    await source.keyboard.press('ControlOrMeta+a')
    await source.keyboard.press('ControlOrMeta+c')
    await source.close()
    await page.bringToFront()
  }
  await frame
    .locator('canvas[id^="univer-sheet-main-canvas"]')
    .click({ position: { x: 200, y: 120 } })
  // Univer takes a paste from its hidden editor, the focus a grid click leaves; Firefox
  // may keep the focus on the grid canvas, where the paste still reaches the sheet
  await expect
    .poll(() => sheets.evaluate(() => (document.activeElement as HTMLElement).dataset.uComp))
    .toMatch(/^(editor|render-canvas)$/)
  // Linux WebKit drops clipboard HTML, so pass the same payload to its paste handler.
  if (browserName === 'webkit') {
    await sheets.evaluate((html) => {
      const data = new DataTransfer()
      data.setData('text/html', html)
      data.setData('text/plain', 'Pasted')
      document.activeElement!.dispatchEvent(
        new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
      )
    }, html)
  } else await page.keyboard.press('ControlOrMeta+v')
  await expect
    .poll(() =>
      sheets.evaluate(() =>
        [...document.fonts].some(
          (face) =>
            face.family.replace(/^["']|["']$/g, '') === 'Lobster Two' && face.status === 'loaded',
        ),
      ),
    )
    .toBe(true)
  expect(await sheets.evaluate(() => document.fonts.check('11pt "Lobster Two"', 'Pasted'))).toBe(
    true,
  )
})

test('a workbook naming a GladOffice font prints in that font', async ({ page }) => {
  const { frame } = await openFontWorkbook(page)
  await fileMenu(frame, /^Print/)
  const handle = await frame.locator('iframe.sheets-print').elementHandle()
  const printed = (await handle!.contentFrame())!
  await expect.poll(() => printed.locator('.sheet-page').count()).toBeGreaterThan(0)
  const cell = printed.locator('.sheet-page td', { hasText: 'GladOffice' }).first()
  expect(await cell.evaluate((td) => getComputedStyle(td).fontFamily)).toMatch(/^"?Pacifico/)
  // the frame loads its fonts after its pages are in
  await expect
    .poll(() => printed.evaluate(() => document.fonts.check('16px Pacifico', 'GladOffice')))
    .toBe(true)
  // the face that drew it is our own file, declared in the frame
  await expect
    .poll(() =>
      printed.evaluate(() =>
        [...document.fonts].some(
          (face) =>
            face.family.replace(/^["']|["']$/g, '') === 'Pacifico' && face.status === 'loaded',
        ),
      ),
    )
    .toBe(true)
})

/** The base names of the fonts a PDF embeds. */
async function pdfFontNames(bytes: Uint8Array): Promise<string[]> {
  const pdf = await PDFDocument.load(bytes)
  const names: string[] = []
  for (const [, object] of pdf.context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFDict)) continue
    if (object.get(PDFName.of('Type'))?.toString() !== '/Font') continue
    const base = object.get(PDFName.of('BaseFont'))
    if (base) names.push(base.toString())
  }
  return names
}

test('a PDF export writes GladOffice-font text as real text in that font', async ({
  page,
}, testInfo) => {
  const { frame } = await openFontWorkbook(page)
  const next = page.waitForEvent('download')
  await fileMenu(frame, /^Export PDF/)
  await continueReplacedFonts(page, MISSING)
  const path = testInfo.outputPath('fonts.pdf')
  await (await next).saveAs(path)
  const bytes = new Uint8Array(await readFile(path))
  expect(await pdfFontNames(bytes)).toContainEqual(expect.stringMatching(/Pacifico/))
  expect(await independentlyReadPdfText(bytes)).toContain('GladOffice')
})

test("an export without a font's bytes names the font in its notice", async ({ page }) => {
  const { frame } = await openFontWorkbook(page)
  const next = page.waitForEvent('download')
  await fileMenu(frame, /^Export PDF/)
  await continueReplacedFonts(page, MISSING)
  await next
  const status = frame.locator('.status-msg')
  await expect(status).toContainText('fonts.pdf')
  await expect(status).toContainText(MISSING)
  // a GladOffice font always has its bytes
  await expect(status).not.toContainText('Pacifico')
})
