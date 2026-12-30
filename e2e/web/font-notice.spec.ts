// SPDX-License-Identifier: Apache-2.0
// The font substitution notice below Docs, Sheets and Slides (docs/spec/fonts.md, Font
// substitution notice): shown only for a font drawn with a different look, once per file,
// and the file keeps every font name as written.
import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import JSZip from 'jszip'
import { buildDocx } from '../../packages/docx-engine/tests/helpers/build-docx'
import { closeActive, dropFile, editor, fallbackFileApis, repoRoot, saveDownload } from './helpers'

/** A family no machine has. */
const MISSING = 'GladOffice Missing Face'
/** the faces that draw substitutes: none may reach a saved file */
const FACES = /Carlito|Caladea|Liberation (?:Sans|Serif|Mono)/

interface Kind {
  label: string
  kind: 'docs' | 'sheets' | 'slides'
  ext: string
  mime: string
  /** a file whose text is in `font`, everything else in Calibri */
  file(font: string): Promise<Buffer>
  /** the font names the file stores */
  names(bytes: Buffer): Promise<Set<string>>
}

const xmlNames = async (bytes: Buffer, part: RegExp, attr: RegExp): Promise<Set<string>> => {
  const zip = await JSZip.loadAsync(bytes)
  const names = new Set<string>()
  for (const name of Object.keys(zip.files).filter((n) => part.test(n)))
    for (const m of (await zip.file(name)!.async('string')).matchAll(attr))
      if (m[1] && !m[1].startsWith('+')) names.add(m[1])
  return names
}

const calibriStyles =
  '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
  '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Calibri"/></w:rPr></w:rPrDefault></w:docDefaults>' +
  '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style></w:styles>'

/** an xlsx with A1 in `font` (sheets-fonts.spec.ts builds its workbook the same way) */
async function workbook(font: string): Promise<Buffer> {
  const zip = new JSZip()
  zip.file(
    '[Content_Types].xml',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>',
  )
  zip.file(
    '_rels/.rels',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
  )
  zip.file(
    'xl/workbook.xml',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Fonts" sheetId="1" r:id="rId1"/></sheets></workbook>',
  )
  zip.file(
    'xl/_rels/workbook.xml.rels',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>',
  )
  zip.file(
    'xl/styles.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><sz val="11"/><name val="${font}"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs></styleSheet>`,
  )
  zip.file(
    'xl/worksheets/sheet1.xml',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" s="1" t="inlineStr"><is><t>Font notice</t></is></c></row></sheetData></worksheet>',
  )
  return Buffer.from(await zip.generateAsync({ type: 'uint8array' }))
}

/** the Calibri business deck, its theme fonts set in `font` */
async function deck(font: string): Promise<Buffer> {
  const source = resolve(repoRoot, 'packages/pptx-engine/tests/fixtures/01_standard_business.pptx')
  const zip = await JSZip.loadAsync(await readFile(source))
  for (const name of Object.keys(zip.files).filter((n) => /^ppt\/theme\/theme\d+\.xml$/.test(n)))
    zip.file(
      name,
      (await zip.file(name)!.async('string')).replaceAll(
        'typeface="Calibri"',
        `typeface="${font}"`,
      ),
    )
  return Buffer.from(await zip.generateAsync({ type: 'uint8array' }))
}

const KINDS: Kind[] = [
  {
    label: 'Docs',
    kind: 'docs',
    ext: 'docx',
    mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    file: async (font) =>
      Buffer.from(
        await buildDocx({
          bodyXml: `<w:p><w:r><w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}"/></w:rPr><w:t>Font notice</w:t></w:r></w:p>`,
          stylesXml: calibriStyles,
        }),
      ),
    names: (bytes) =>
      xmlNames(bytes, /^word\/document\.xml$/, /w:(?:ascii|hAnsi|eastAsia|cs)="([^"]*)"/g),
  },
  {
    label: 'Sheets',
    kind: 'sheets',
    ext: 'xlsx',
    mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    file: workbook,
    names: (bytes) => xmlNames(bytes, /^xl\/styles\.xml$/, /<name val="([^"]*)"/g),
  },
  {
    label: 'Slides',
    kind: 'slides',
    ext: 'pptx',
    mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    file: deck,
    names: (bytes) => xmlNames(bytes, /^ppt\/.*\.xml$/, /typeface="([^"]*)"/g),
  },
]

const notice = (page: Page) => page.locator('.editor-panel:not([hidden]) [data-font-notice]')

async function open(page: Page, kind: Kind, name: string, bytes: Buffer): Promise<void> {
  await dropFile(page, name, bytes, kind.mime)
  await editor(page, kind.kind)
}

/** the notice stands under the whole editor, status bar included, inside the window, and the
    editor starts at the top of its panel as it does without a notice */
async function expectBelowEditor(page: Page): Promise<void> {
  const box = async (selector: string) =>
    (await page.locator(`.editor-panel:not([hidden])${selector}`).boundingBox())!
  const [panel, area, strip] = [
    await box(''),
    await box(' > [data-editor-kind]'),
    await box(' > [data-font-notice]'),
  ]
  expect(area.y).toBeCloseTo(panel.y, 0)
  expect(area.y + area.height).toBeLessThanOrEqual(strip.y + 0.5)
  expect(strip.y + strip.height).toBeLessThanOrEqual(page.viewportSize()!.height + 0.5)
  expect(area.height).toBeGreaterThan(panel.height / 2)
}

/** the editor reports its fonts after opening; give it time before asserting an absence */
async function settled(page: Page): Promise<void> {
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(2_000)
}

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

for (const kind of KINDS) {
  test.describe(kind.label, () => {
    test('a Calibri-only file shows no font notice', async ({ page }) => {
      await open(page, kind, `calibri.${kind.ext}`, await kind.file('Calibri'))
      await settled(page)
      await expect(notice(page)).toHaveCount(0)
    })

    test('a missing font shows the notice with its details', async ({ page }) => {
      await open(page, kind, `missing.${kind.ext}`, await kind.file(MISSING))
      const strip = notice(page)
      await expect(strip).toContainText(
        'Some fonts in this document aren’t available here and are shown with similar fonts.',
      )
      await strip.getByRole('button', { name: 'Details' }).click()
      await expect(strip.locator('[data-font-notice-details]')).toContainText(
        `${MISSING} → a similar font (different look)`,
      )
    })

    test('the notice stands below the editor and moves nothing above it', async ({ page }) => {
      await open(page, kind, `below.${kind.ext}`, await kind.file(MISSING))
      const strip = notice(page)
      await expect(strip).toBeVisible()
      await expectBelowEditor(page)
      await strip.getByRole('button', { name: 'Details' }).click()
      await expect(strip.locator('[data-font-notice-details]')).toBeVisible()
      await expectBelowEditor(page)
    })

    test('a dismissed notice does not come back when the file reopens', async ({ page }) => {
      test.slow()
      const name = `dismissed.${kind.ext}`
      await open(page, kind, name, await kind.file(MISSING))
      await notice(page).getByRole('button', { name: 'Dismiss notification' }).click()
      await expect(notice(page)).toHaveCount(0)
      await closeActive(page)
      await page.locator('#recent-list').getByRole('button').filter({ hasText: name }).click()
      await editor(page, kind.kind)
      await settled(page)
      await expect(notice(page)).toHaveCount(0)
    })

    test('saving keeps the font names as written', async ({ page }, testInfo) => {
      const bytes = await kind.file(MISSING)
      await open(page, kind, `kept.${kind.ext}`, bytes)
      await expect(notice(page)).toBeVisible()
      const saved = await saveDownload(page, testInfo, `kept.${kind.ext}`)
      const before = await kind.names(bytes)
      const after = await kind.names(saved.bytes)
      expect(after).toContain(MISSING)
      for (const name of before) expect(after, name).toContain(name)
      for (const name of after) expect(name).not.toMatch(FACES)
      if (kind.kind !== 'sheets')
        await expect(
          page.getByText(`Not available here, so shown with similar fonts: ${MISSING}`),
        ).toBeVisible()
    })
  })
}

test('on a 320 px phone in German the font notice is one row and Details shows the whole sentence', async ({
  page,
}) => {
  // compact on phones (docs/spec/fonts.md, Font substitution notice): the strip leaves the
  // editor room for its panes
  await page.setViewportSize({ width: 320, height: 568 })
  await page.evaluate(() => localStorage.setItem('gladoffice.ui.language', 'de'))
  await page.reload()
  const docs = KINDS[0]!
  await open(page, docs, 'phone.docx', await docs.file(MISSING))
  const strip = notice(page)
  const text = strip.locator('.import-strip-row > p')
  await expect(text).toContainText('Einige Schriftarten')
  const row = strip.locator('.import-strip-row')
  const details = strip.getByRole('button', { name: 'Details' })
  const close = strip.locator('.import-strip-row > .icon-button')
  // one row: the text, Details and Close side by side, the text cut to three lines
  const box = (await row.boundingBox())!
  expect(box.height).toBeLessThan(76)
  expect((await text.boundingBox())!.height).toBeGreaterThan(45)
  for (const control of [details, close]) {
    const b = (await control.boundingBox())!
    expect(b.y).toBeGreaterThanOrEqual(box.y - 1)
    expect(b.y + b.height).toBeLessThanOrEqual(box.y + box.height + 1)
  }
  expect(await text.evaluate((p) => p.scrollHeight > p.clientHeight)).toBe(true)
  await expectBelowEditor(page)
  // Details shows the whole sentence, wrapped, above the list
  await details.click()
  await expect(strip.locator('[data-font-notice-details]')).toBeVisible()
  await expectBelowEditor(page)
  // the editor left above it still has room: its page area ends where the status bar starts
  const area = await editor(page, 'docs')
  const view = (await area.locator('.editor-scroll').boundingBox())!
  const status = (await area.locator('.status-bar').boundingBox())!
  expect(view.y + view.height).toBeLessThanOrEqual(status.y + 0.5)
  expect(await text.evaluate((p) => p.scrollHeight <= p.clientHeight)).toBe(true)
  expect(await text.evaluate((p) => p.scrollWidth <= p.clientWidth)).toBe(true)
})
