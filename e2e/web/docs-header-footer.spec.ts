// SPDX-License-Identifier: Apache-2.0
import { expect, test, type Page } from '@playwright/test'
import { parseDocx, readSectionSettings } from '@gladoffice/docx-engine'
import JSZip from 'jszip'
import { TINY_PNG_BASE64, buildDocx } from '../../packages/docx-engine/tests/helpers/build-docx'
import { openRibbonTab } from './docs-ribbon-helpers'
import { dropFile, editor, fallbackFileApis, saveDownload } from './helpers'

async function openDocument(page: Page, withNote = false, body?: string) {
  await fallbackFileApis(page)
  await page.goto('/')
  const bytes = await buildDocx({
    bodyXml:
      body ??
      `<w:p><w:r><w:t>Body remains intact</w:t></w:r>${withNote ? '<w:r><w:footnoteReference w:id="1"/></w:r>' : ''}</w:p>`,
    extraRels:
      '<Relationship Id="rIdHeader" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/>' +
      (withNote
        ? '<Relationship Id="rIdNotes" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footnotes" Target="footnotes.xml"/>'
        : ''),
    // a body of its own names the header itself, so its last section takes the previous one's
    sectPrExtra: body ? '' : '<w:headerReference w:type="default" r:id="rIdHeader"/>',
    extraParts: [
      {
        path: 'word/header1.xml',
        contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml',
        xml: '<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:r><w:t>Original header</w:t></w:r></w:p></w:hdr>',
      },
      ...(withNote
        ? [
            {
              path: 'word/footnotes.xml',
              contentType:
                'application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml',
              xml: '<w:footnotes xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:footnote w:id="1"><w:p><w:r><w:footnoteRef/></w:r><w:r><w:t>Original note</w:t></w:r></w:p></w:footnote></w:footnotes>',
            },
          ]
        : []),
    ],
  })
  await dropFile(
    page,
    'Header and footer.docx',
    Buffer.from(bytes),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  )
  const frame = await editor(page, 'docs')
  const content = frame.locator('.editor-scroll .tiptap').first()
  await expect(content).toContainText('Body remains intact')
  const header = frame.locator('.page-wrap .page-hf-header').first()
  const tools = frame.locator('.hf-ribbon-body')
  return { frame, content, header, tools }
}

test('edits a header, inserts page fields and switches to the footer', async ({
  page,
}, testInfo) => {
  const { frame, content, header, tools } = await openDocument(page)
  const bodyBefore = await content.innerHTML()
  // Word draws the dashed guide line under a header only while it is being edited
  const guideLine = () => header.evaluate((element) => getComputedStyle(element).borderBottomColor)
  expect(await guideLine()).toBe('rgba(0, 0, 0, 0)')
  await header.dblclick()
  const stripEditor = header.locator('.page-hf-editor')
  await expect(stripEditor).toBeFocused()
  expect(await guideLine()).not.toBe('rgba(0, 0, 0, 0)')
  await stripEditor.press('End')
  await page.keyboard.type(' revised ')
  await tools.getByRole('button', { name: 'Page Number', exact: true }).click()
  await tools.getByRole('button', { name: 'Current Position', exact: true }).click()
  await expect(stripEditor.locator('.hf-field')).toHaveCount(1)
  await tools.getByRole('button', { name: 'Page Number', exact: true }).click()
  await tools.getByRole('button', { name: 'Number of Pages', exact: true }).click()
  await expect(stripEditor.locator('.hf-field')).toHaveCount(2)
  await tools.getByRole('button', { name: 'Go to Footer', exact: true }).click()
  const footerEditor = frame.locator('.page-wrap .page-hf-footer .page-hf-editor')
  await expect(footerEditor).toBeFocused()
  await page.keyboard.type('Saved footer')
  await tools.getByRole('button', { name: 'Close Header and Footer', exact: true }).click()
  await expect(frame.locator('.page-hf-editor')).toHaveCount(0)
  expect(await guideLine()).toBe('rgba(0, 0, 0, 0)')
  expect(await content.innerHTML()).toBe(bodyBefore)
  const saved = await saveDownload(page, testInfo, 'header-footer-fields.docx')
  const parsed = await parseDocx(saved.bytes)
  expect(parsed.headerText).toContain('Original header revised')
  expect(parsed.headerHasPageNumber).toBe(true)
  expect(parsed.footerText).toContain('Saved footer')
  const zip = await JSZip.loadAsync(saved.bytes)
  const xml = await zip.file('word/header1.xml')!.async('string')
  expect(xml).toMatch(/<w:instrText[^>]*>\s*PAGE\s*<\/w:instrText>/)
  expect(xml).toMatch(/<w:instrText[^>]*>\s*NUMPAGES\s*<\/w:instrText>/)
})

test('keeps the header editor open while recovery waits for the edit to end', async ({
  page,
}, testInfo) => {
  const { frame, header, tools } = await openDocument(page)
  await header.dblclick()
  const stripEditor = header.locator('.page-hf-editor')
  await expect(stripEditor).toBeFocused()
  await stripEditor.press('End')
  await page.keyboard.type(' paused')
  // The shell captures a recovery copy once input has rested 3 s, in idle time.
  await page.waitForTimeout(4500)
  await expect(stripEditor).toBeFocused()
  await page.keyboard.type(' resumed')
  await tools.getByRole('button', { name: 'Close Header and Footer', exact: true }).click()
  await expect(frame.locator('.page-hf-editor')).toHaveCount(0)
  const saved = await saveDownload(page, testInfo, 'header-recovery.docx')
  expect((await parseDocx(saved.bytes)).headerText).toContain('Original header paused resumed')
})

test('retains header variants, distances and first-section link restrictions', async ({
  page,
}, testInfo) => {
  const { header, tools, content } = await openDocument(page)
  await header.dblclick()
  await expect(tools.getByRole('button', { name: 'Link to Previous', exact: true })).toBeDisabled()
  const distance = tools.getByRole('textbox', { name: 'Header from Top', exact: true })
  await distance.fill('0.75 in')
  await distance.press('Enter')
  await tools.getByRole('button', { name: 'Different First Page', exact: true }).click()
  await header.dblclick()
  await expect(
    tools.getByRole('button', { name: 'Different First Page', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true')
  await header.locator('.page-hf-editor').fill('First-page header')
  await tools.getByRole('button', { name: 'Close Header and Footer', exact: true }).click()
  await expect(content).toHaveText('Body remains intact')
  const saved = await saveDownload(page, testInfo, 'first-header.docx')
  const parsed = await parseDocx(saved.bytes)
  expect(readSectionSettings(parsed).headerDist).toBe(1080)
  expect(parsed.titlePg).toBe(true)
  expect(parsed.headerFirst?.text).toContain('First-page header')
  expect(parsed.headerText).toContain('Original header')
})

test('distance boxes hand focus on: Tab reaches the next box and a body click leaves the header', async ({
  page,
}, testInfo) => {
  const { frame, header, tools, content } = await openDocument(page)
  await header.dblclick()
  await expect(header.locator('.page-hf-editor')).toBeFocused()
  const top = tools.getByRole('textbox', { name: 'Header from Top', exact: true })
  const bottom = tools.getByRole('textbox', { name: 'Footer from Bottom', exact: true })
  await top.fill('0.75 in')
  await top.press('Tab')
  // a few frames later the footer box still has focus
  await page.waitForTimeout(250)
  await expect(bottom).toBeFocused()
  await bottom.fill('0.25 in')
  // the 0.75" header now covers the first body line: click the page below it
  await frame
    .locator('.page-wrap')
    .first()
    .click({ position: { x: 200, y: 400 } })
  await expect(frame.locator('.page-hf-editor')).toHaveCount(0)
  await expect(content).toBeFocused()
  const saved = await saveDownload(page, testInfo, 'header-distances.docx')
  const settings = readSectionSettings(await parseDocx(saved.bytes))
  expect(settings.headerDist).toBe(1080)
  expect(settings.footerDist).toBe(360)
})

// Page 2's header stands in a gap between pages, which the page layout draws again after each switch
test('a header between pages stays open for typing when a switch gives it another text', async ({
  page,
}, testInfo) => {
  const pages =
    '<w:p><w:r><w:t>Body remains intact</w:t></w:r></w:p>' +
    '<w:p><w:pPr><w:sectPr><w:headerReference w:type="default" r:id="rIdHeader"/><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:pPr></w:p>' +
    '<w:p><w:r><w:t>Page two</w:t></w:r></w:p>' +
    '<w:p><w:pPr><w:pageBreakBefore/></w:pPr><w:r><w:t>Page three</w:t></w:r></w:p>'
  const { frame, tools } = await openDocument(page, false, pages)
  const strip = frame.locator('.page-gap-hf.page-hf-header[data-hf-page-idx="1"]')
  const stripEditor = strip.locator('.page-hf-editor')
  await expect(strip).toHaveText('Original header')
  await strip.dblclick()
  await expect(stripEditor).toBeFocused()
  const press = (name: string) => tools.getByRole('button', { name, exact: true }).click()

  await press('Link to Previous')
  await expect(
    tools.getByRole('button', { name: 'Link to Previous', exact: true }),
  ).toHaveAttribute('aria-pressed', 'false')
  await expect(stripEditor).toBeFocused()
  await page.keyboard.type(' own')
  await press('Different Odd & Even Pages')
  await expect(stripEditor).toBeFocused()
  await expect(stripEditor).toHaveText('')
  await page.keyboard.type('Even')
  await press('Different First Page')
  await expect(stripEditor).toBeFocused()
  await expect(stripEditor).toHaveText('')
  await page.keyboard.type('First')
  await press('Different First Page')
  await expect(stripEditor).toBeFocused()
  await expect(stripEditor).toHaveText('Even')
  await page.keyboard.type(' again')
  await press('Close Header and Footer')
  await expect(strip).toHaveText('Even again')

  const saved = await saveDownload(page, testInfo, 'header-between-pages.docx')
  const zip = await JSZip.loadAsync(saved.bytes)
  const headers = await Promise.all(
    zip.file(/^word\/header\d+\.xml$/).map(async (file) => file.async('string')),
  )
  const texts = headers.map((xml) => xml.replace(/<[^>]*>/g, '').trim())
  for (const text of ['Original header', 'Original header own', 'Even again', 'First'])
    expect(texts).toContain(text)
})

test('editing goes on at the first page when an empty header has no strip on its own page any more', async ({
  page,
}) => {
  const pages =
    '<w:p><w:r><w:t>Body remains intact</w:t></w:r></w:p>' +
    '<w:p><w:pPr><w:pageBreakBefore/></w:pPr><w:r><w:t>Page two</w:t></w:r></w:p>'
  const { frame, tools } = await openDocument(page, false, pages)
  // the first page's own strip, there while it is edited or holds something
  const header = frame.locator('.page-wrap .page-hf-header:not(.page-gap-hf)')
  const switchOddEven = tools.getByRole('button', {
    name: 'Different Odd & Even Pages',
    exact: true,
  })
  await openRibbonTab(frame, 'insert')
  await frame.locator('.docs-ribbon').getByRole('button', { name: 'Header', exact: true }).click()
  await frame.locator('[data-command="insert.header-footer-edit"][data-value="header"]').click()
  await expect(header.locator('.page-hf-editor')).toBeFocused()
  await switchOddEven.click()
  const strip = frame.locator('.page-gap-hf.page-hf-header[data-hf-page-idx="1"]')
  await strip.dblclick()
  await expect(strip.locator('.page-hf-editor')).toBeFocused()
  await page.keyboard.type('Even pages')
  await switchOddEven.click()
  await expect(header.locator('.page-hf-editor')).toBeFocused()
  await page.keyboard.type('All pages')
  await tools.getByRole('button', { name: 'Close Header and Footer', exact: true }).click()
  await expect(header).toHaveText('All pages')
  await expect(strip).toHaveText('All pages')
})

test('edits and deletes footnotes through the Svelte note list', async ({ page }, testInfo) => {
  const { frame, content } = await openDocument(page, true)
  const notes = frame.locator('.page-wrap .page-notes:not(.page-endnotes)')
  // the last page's notes draw each entry in its note style, its reference mark included
  await expect(notes.locator('.page-note-text')).toHaveText('1Original note')
  const row = notes.locator('.page-note')
  await expect(row).toHaveCount(1)
  await row.hover()
  const edit = row.getByRole('button', { name: 'Edit footnote', exact: true })
  await expect(edit).toBeVisible()
  await edit.click()
  const dialog = frame.getByRole('dialog', { name: 'Edit footnote', exact: true })
  await dialog.getByRole('textbox').fill('Revised note')
  await dialog.getByRole('button', { name: 'OK', exact: true }).click()
  await expect(notes.locator('.page-note-text')).toHaveText('1Revised note')
  let saved = await saveDownload(page, testInfo, 'edited-note.docx')
  let parsed = await parseDocx(saved.bytes)
  expect(parsed.footnotes?.find((note) => note.id === '1')?.text).toBe('Revised note')
  let runs = parsed.blocks.flatMap((block) => block.runs ?? [])
  expect(runs.filter((run) => run.noteRef).map((run) => run.noteRef)).toEqual([
    { kind: 'footnote', id: '1' },
  ])
  expect(
    runs
      .filter((run) => !run.noteRef)
      .map((run) => run.text)
      .join(''),
  ).toBe('Body remains intact')
  await row.hover()
  const remove = row.getByRole('button', { name: 'Delete footnote', exact: true })
  await expect(remove).toBeVisible()
  await remove.click()
  await expect(notes).toHaveCount(0)
  await expect(content).toHaveText('Body remains intact')
  saved = await saveDownload(page, testInfo, 'deleted-note.docx')
  parsed = await parseDocx(saved.bytes)
  expect(parsed.footnotes?.some((note) => note.id === '1')).toBe(false)
  runs = parsed.blocks.flatMap((block) => block.runs ?? [])
  expect(runs.some((run) => run.noteRef)).toBe(false)
  expect(runs.map((run) => run.text).join('')).toBe('Body remains intact')
})

test('inserts a picture into the open header, edits its text, undoes and keeps it after a reopen', async ({
  page,
}, testInfo) => {
  test.slow()
  const { frame, header } = await openDocument(page)
  await header.dblclick()
  const stripEditor = header.locator('.page-hf-editor')
  await stripEditor.press('End')
  await openRibbonTab(frame, 'insert')
  await frame.locator('[data-command="insert.Picture"]').click()
  const chooser = page.waitForEvent('filechooser')
  await frame.locator('[data-command="insert.Picture.upload"]').click()
  await (
    await chooser
  ).setFiles({
    name: 'logo.png',
    mimeType: 'image/png',
    buffer: Buffer.from(TINY_PNG_BASE64, 'base64'),
  })
  // inline at the strip's caret, after the header text
  await expect(stripEditor.locator('img.doc-inline-img')).toHaveCount(1)
  await stripEditor.press('End')
  await page.keyboard.type(' Ltd')
  await expect(stripEditor).toContainText('Original header Ltd')
  await page.keyboard.press('ControlOrMeta+z')
  await expect(stripEditor).not.toContainText('Ltd')
  await expect(stripEditor.locator('img.doc-inline-img')).toHaveCount(1)
  await frame
    .locator('.ribbon-tabs')
    .getByRole('tab', { name: 'Header & Footer', exact: true })
    .click()
  await frame
    .locator('.hf-ribbon-body')
    .getByRole('button', { name: 'Close Header and Footer', exact: true })
    .click()
  // the preview draws it in its line
  await expect(header.locator('.page-hf-para img')).toHaveCount(1)
  const saved = await saveDownload(page, testInfo, 'header-picture.docx')
  const parsed = await parseDocx(saved.bytes)
  expect(parsed.headerText).toContain('Original header')
  expect(parsed.headerText).not.toContain('Ltd')
  const part = Object.values(parsed.hfParts!).find((p) => p.text.includes('Original header'))!
  // on its line, after the text
  const line = part.paras.find((p) => p.runs.some((run) => run.image))!
  expect(line.runs.map((run) => run.image?.dataUrl.slice(0, 15) ?? run.text)).toEqual([
    'Original header',
    'data:image/png;',
  ])
  // reopened, the header still shows it
  await dropFile(
    page,
    'Header picture.docx',
    saved.bytes,
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  )
  const reopened = await editor(page, 'docs')
  const strip = reopened.locator('.page-wrap .page-hf-header').first()
  await expect(strip.locator('.page-hf-para img')).toBeVisible()
  await expect(strip.locator('img')).toHaveCount(1)
})

test('inserts Date and Time into the active header and saves without changing the body', async ({
  page,
}, testInfo) => {
  const { header, tools, content } = await openDocument(page)
  const before = await content.innerHTML()
  await header.dblclick()
  const stripEditor = header.locator('.page-hf-editor')
  await stripEditor.press('End')
  for (const field of ['Date', 'Time']) {
    await tools.getByRole('button', { name: 'Date & Time', exact: true }).click()
    await tools.getByRole('button', { name: field, exact: true }).click()
  }
  await tools.getByRole('button', { name: 'Close Header and Footer', exact: true }).click()
  expect(await content.innerHTML()).toBe(before)
  const saved = await saveDownload(page, testInfo, 'header-date-time.docx')
  const zip = await JSZip.loadAsync(saved.bytes)
  const xml = await zip.file('word/header1.xml')!.async('string')
  expect(xml).toMatch(/<w:instrText[^>]*>\s*DATE\s*<\/w:instrText>/)
  expect(xml).toMatch(/<w:instrText[^>]*>\s*TIME\s*<\/w:instrText>/)
  const parsed = await parseDocx(saved.bytes)
  expect(parsed.headerText).toContain('Original header')
  expect(parsed.blocks[0].runs?.map((run) => run.text).join('')).toBe('Body remains intact')
})
