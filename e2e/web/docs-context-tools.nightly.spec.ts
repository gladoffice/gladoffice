// SPDX-License-Identifier: Apache-2.0
// Long-tail context-menu and table/picture tool commands whose effect lives in the app:
// Paragraph…, Hyperlink…, Update Field, Save Image As, Edit image in a new tab, Replace
// Image and Table Layout › View Gridlines (docs/testing/coverage.md, part d).
import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { parseDocx } from '@gladoffice/docx-engine'
import { buildDocx, IMAGE_PARAGRAPH_XML } from '../../packages/docx-engine/tests/helpers/build-docx'
import { dropFile, editor, fallbackFileApis, saveDownload } from './helpers'
import { clickRibbonButton } from './docs-ribbon-helpers'

test.setTimeout(120_000)

const mime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
/** a 2×1 red PNG: the replacement picture */
const RED_PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAAD0lEQVR4nGP4z8Dwn4EBAAj+Af9IxWaQAAAAAElFTkSuQmCC'

async function open(page: Page, name: string, bodyXml: string, picture?: string) {
  await fallbackFileApis(page)
  await page.goto('/')
  const bytes = await buildDocx({
    bodyXml,
    ...(picture
      ? {
          extraRels:
            '<Relationship Id="rId10" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/picture.png"/>',
          binaryParts: [
            {
              path: 'word/media/picture.png',
              base64: picture,
              extension: 'png',
              contentType: 'image/png',
            },
          ],
        }
      : {}),
  })
  await dropFile(page, name, Buffer.from(bytes), mime)
  const frame = await editor(page, 'docs')
  const content = frame.locator('.editor-scroll .tiptap').first()
  await expect(content).toBeVisible()
  return { frame, content }
}

async function blackPicture(page: Page) {
  return page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 120
    canvas.height = 80
    canvas.getContext('2d')!.fillRect(0, 0, 120, 80)
    return canvas.toDataURL('image/png').split(',')[1]!
  })
}

async function openPicture(page: Page) {
  await page.goto('/')
  const base64 = await blackPicture(page)
  const opened = await open(
    page,
    'Context picture.docx',
    IMAGE_PARAGRAPH_XML + '<w:p><w:r><w:t>After the picture</w:t></w:r></w:p>',
    base64,
  )
  const picture = opened.frame.locator('.editor-scroll .tiptap .doc-img-wrap img').first()
  await expect(picture).toBeVisible()
  return { ...opened, picture, base64 }
}

test('Docs context Paragraph… opens the Paragraph dialog and its OK formats the paragraph', async ({
  page,
}) => {
  const { frame, content } = await open(
    page,
    'Context paragraph.docx',
    '<w:p><w:r><w:t>Centre this paragraph</w:t></w:r></w:p>',
  )
  const paragraph = content.getByText('Centre this paragraph', { exact: true })
  await paragraph.click({ button: 'right' })
  await frame.locator('.ctx-menu').getByRole('menuitem', { name: 'Paragraph…' }).click()
  const dialog = frame.getByRole('dialog', { name: 'Paragraph', exact: true })
  await expect(dialog).toBeVisible()
  await dialog.getByRole('combobox', { name: 'Alignment', exact: true }).click()
  await dialog.locator('.gs-dd-item[data-value="center"]').click()
  await dialog.getByRole('button', { name: 'OK', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(content.locator('p').first()).toHaveCSS('text-align', 'center')
  await frame.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(content.locator('p').first()).not.toHaveCSS('text-align', 'center')
})

test('Docs context Hyperlink… links the selected text through the Hyperlink dialog', async ({
  page,
}) => {
  const { frame, content } = await open(
    page,
    'Context link.docx',
    '<w:p><w:r><w:t>Visit the site today</w:t></w:r></w:p>',
  )
  const text = content.getByText('Visit the site today', { exact: true })
  await text.dblclick()
  await text.click({ button: 'right' })
  await frame.locator('.ctx-menu').getByRole('menuitem', { name: 'Hyperlink…' }).click()
  const address = frame.locator('.modal input[placeholder="https://…"]')
  await expect(address).toBeVisible()
  await address.fill('https://example.test/coverage')
  await address.press('Enter')
  await expect(address).toHaveCount(0)
  await expect(content.locator('a[href="https://example.test/coverage"]')).toHaveCount(1)
  await expect(content).toContainText('Visit the site today')
})

test('Docs context Update Field refreshes a stale field result and undo restores it', async ({
  page,
}) => {
  const { frame, content } = await open(
    page,
    'Context field.docx',
    '<w:p><w:r><w:t xml:space="preserve">Name: </w:t></w:r>' +
      '<w:fldSimple w:instr="FILENAME"><w:r><w:t>stale.docx</w:t></w:r></w:fldSimple></w:p>',
  )
  const field = content.locator('[data-instr-field]')
  await expect(field).toHaveText('stale.docx')
  await field.click({ button: 'right' })
  await frame.locator('.ctx-menu').getByRole('menuitem', { name: 'Update Field' }).click()
  await expect(field).toHaveText('Context field.docx')
  await frame.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(field).toHaveText('stale.docx')
})

test('Docs context Save Image As saves the picture bytes', async ({ page }, testInfo) => {
  const { frame, picture, base64 } = await openPicture(page)
  await picture.click({ button: 'right' })
  const next = page.waitForEvent('download')
  await frame.locator('.ctx-menu').getByRole('menuitem', { name: 'Save Image As…' }).click()
  const download = await next
  const path = testInfo.outputPath('context-picture.png')
  await download.saveAs(path)
  expect((await readFile(path)).equals(Buffer.from(base64, 'base64'))).toBe(true)
})

test('Docs context Edit image in a new tab opens the picture in a linked Picture tab', async ({
  page,
}) => {
  const { frame, picture } = await openPicture(page)
  await picture.click()
  await picture.click({ button: 'right' })
  await frame
    .locator('.ctx-menu')
    .getByRole('menuitem', { name: 'Edit image in a new tab', exact: true })
    .click()
  const root = await editor(page, 'image')
  await expect(root.locator('[data-pe-canvas]')).toBeVisible()
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('.png')
  await expect(page.locator('.editor-panel:not([hidden]) [data-linked-chip]')).toContainText(
    'Context picture',
  )
})

test('Docs Replace Image puts the picked picture in place, saves it and undo restores it', async ({
  page,
}, testInfo) => {
  const { frame, picture } = await openPicture(page)
  const before = await picture.getAttribute('src')
  await picture.click()
  const tab = frame.getByTestId('docs-picture-format')
  const chooser = page.waitForEvent('filechooser')
  await tab.getByRole('button', { name: 'Replace Image', exact: true }).click()
  await (
    await chooser
  ).setFiles({ name: 'red.png', mimeType: 'image/png', buffer: Buffer.from(RED_PNG, 'base64') })
  await expect(picture).toHaveAttribute('src', `data:image/png;base64,${RED_PNG}`)
  const saved = await saveDownload(page, testInfo, 'replaced-picture.docx')
  const image = (await parseDocx(saved.bytes)).blocks.find((block) => block.type === 'image')!
  expect(image.imageDataUrl).toBe(`data:image/png;base64,${RED_PNG}`)
  await frame.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(picture).toHaveAttribute('src', before!)
})

test('Docs Table Layout View Gridlines draws dashed cell outlines and turns them off', async ({
  page,
}) => {
  const { frame, content } = await open(
    page,
    'Context gridlines.docx',
    '<w:tbl><w:tblPr><w:tblBorders><w:top w:val="nil"/><w:left w:val="nil"/><w:bottom w:val="nil"/>' +
      '<w:right w:val="nil"/><w:insideH w:val="nil"/><w:insideV w:val="nil"/></w:tblBorders></w:tblPr>' +
      '<w:tblGrid><w:gridCol w:w="3000"/><w:gridCol w:w="3000"/></w:tblGrid>' +
      '<w:tr><w:tc><w:p><w:r><w:t>G1</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>G2</w:t></w:r></w:p></w:tc></w:tr>' +
      '</w:tbl><w:p/>',
  )
  const cell = content.locator('table td').first()
  await content.getByText('G1', { exact: true }).click()
  await frame
    .locator('.ribbon-tabs')
    .getByRole('tab', { name: 'Table Layout', exact: true })
    .click()
  const style = () => cell.evaluate((el) => getComputedStyle(el).outlineStyle)
  const before = await style()
  await clickRibbonButton(frame, 'View Gridlines')
  await expect.poll(style).toBe('dashed')
  await clickRibbonButton(frame, 'View Gridlines')
  await expect.poll(style).toBe(before)
  expect(before).not.toBe('dashed')
})
