// SPDX-License-Identifier: Apache-2.0
// When a typed value applies (docs/spec/shell.md): real presses in the editors, since only a
// browser shows the order of a press, a selection and a blur, and which engine blurs a field
// that a closing popover removes.
import { expect, test, type FrameLocator, type Locator, type Page } from '@playwright/test'
import { PDFDocument, PDFName, PDFString } from 'pdf-lib'
import { buildDocx } from '../../packages/docx-engine/tests/helpers/build-docx'
import { createDocument, createText } from '../../packages/artboard/src/utils/factory'
import { GLAD_MIME, gladBytes } from './glad-file'
import { dropFile, editor, fallbackFileApis, featureSvg, featureSvgOff } from './helpers'
import { caretKey } from './helpers/keyboard'
import { api, gridPoint, newSheet, selection } from './sheets-nightly-helpers'

test.setTimeout(180_000)

const TEXTS = [
  { id: 'first', text: 'First', y: 200 },
  { id: 'second', text: 'Second', y: 420 },
]
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
)

/** A design or a deck with two texts of the same size, one above the other. */
async function openTexts(page: Page, kind: 'design' | 'slides') {
  await fallbackFileApis(page)
  await page.goto('/')
  const doc = createDocument({ width: 1280, height: 720 })
  if (kind === 'slides') doc.kind = 'deck'
  doc.pages[0]!.elements = TEXTS.map((text) =>
    createText({ ...text, fontSize: 40, x: 200, width: 400 }),
  )
  await dropFile(page, 'Typed.glad', gladBytes(doc), GLAD_MIME)
  const frame = await editor(page, kind)
  const text = (id: string) =>
    frame.locator(`[data-artboard-page]:not([data-page-thumb] *) [data-el-id="${id}"]`)
  await expect(text('second')).toBeVisible()
  const pick = async (id: string) => {
    await text(id).click()
    await expect(frame.locator(`.artboard-selection-frame[data-selection-id="${id}"]`)).toHaveCount(
      1,
    )
  }
  return { frame, pick }
}

for (const kind of ['design', 'slides'] as const) {
  test(`${kind}: a typed size applies to its text, not to the text pressed next`, async ({
    page,
  }) => {
    const { frame, pick } = await openTexts(page, kind)
    const size = frame.locator('[data-command="toolbar.text.Font size value"]')
    await pick('first')
    const before = await size.inputValue()
    await size.fill('48')
    await pick('second')
    await expect(size).toHaveValue(before)
    await pick('first')
    await expect(size).toHaveValue('48')
    // one undo step takes it back
    await page.keyboard.press('ControlOrMeta+z')
    await expect(size).toHaveValue(before)
  })

  test(`${kind}: a width typed in the Position popover applies when a press closes it`, async ({
    page,
  }) => {
    const { frame, pick } = await openTexts(page, kind)
    const position = frame.locator('[data-command="toolbar.context.Position"]')
    const width = frame.locator('[data-command="toolbar.context.W"]')
    await pick('first')
    await position.click()
    await expect(width).toHaveValue('400')
    // Escape drops the text and leaves the popover open
    await width.fill('250')
    await width.press('Escape')
    await expect(width).toHaveValue('400')
    await width.fill('250')
    await pick('second')
    await expect(width).toHaveCount(0)
    await position.click()
    await expect(width).toHaveValue('400')
    await pick('first')
    await position.click()
    await expect(width).toHaveValue('250')
  })
}

/** A press at the middle of a cell of the grid (rows and columns from 0). */
async function pressCell(page: Page, frame: FrameLocator, row: number, a1: string) {
  const { x, y } = await gridPoint(frame, { row, column: 0 })
  await page.mouse.click(x, y)
  await expect.poll(() => selection(frame)).toBe(a1)
}
const cellSize = (frame: FrameLocator, a1: string) =>
  api<number | null>(
    frame,
    `return api.getActiveWorkbook().getActiveSheet().getRange('${a1}').getCellStyleData()?.fs ?? null`,
  )

test('sheets: a typed size applies to its cell, not to the cell pressed next', async ({ page }) => {
  const frame = await newSheet(page)
  const size = frame.locator('.font-size input')
  await pressCell(page, frame, 1, 'A2')
  await expect(size).toHaveValue('11')
  await size.fill('18')
  await pressCell(page, frame, 3, 'A4')
  await expect.poll(() => cellSize(frame, 'A2')).toBe(18)
  expect(await cellSize(frame, 'A4')).toBeNull()
  await expect(size).toHaveValue('11')
})

test('sheets: a typed size applies when its list closes without a pick', async ({ page }) => {
  const frame = await newSheet(page)
  const size = frame.locator('.font-size input')
  const list = frame.locator('.menu-select-drop')
  await pressCell(page, frame, 1, 'A2')
  await expect(size).toHaveValue('11')
  await size.fill('18')
  await frame.locator('.font-size .menu-select-caret').click()
  await expect(list).toBeVisible()
  await pressCell(page, frame, 3, 'A4')
  await expect(list).toHaveCount(0)
  await expect.poll(() => cellSize(frame, 'A2')).toBe(18)
  expect(await cellSize(frame, 'A4')).toBeNull()
})

test('pdf: a typed width applies to its picture, not to the picture pressed next', async ({
  page,
}) => {
  await fallbackFileApis(page)
  await page.goto('/')
  const pdf = await PDFDocument.create()
  const paper = pdf.addPage([400, 600])
  const image = await pdf.embedPng(PNG)
  paper.drawImage(image, { x: 45, y: 480, width: 90, height: 60 })
  paper.drawImage(image, { x: 45, y: 300, width: 90, height: 60 })
  await dropFile(page, 'Pictures.pdf', Buffer.from(await pdf.save()), 'application/pdf')
  const frame = await editor(page, 'pdf')
  await expect(frame.getByTestId('page-0').locator('canvas').first()).toBeVisible()
  await frame.getByTestId('tab-edit').click()
  const pictures = frame.locator('[data-testid^="pdf-editor-image-"]')
  await expect(pictures).toHaveCount(2)
  const width = frame.getByTestId('prop-width')
  const y = frame.getByTestId('prop-y')
  // told apart by their height on the page: an edit may give a picture a new id
  const pick = async (index: number) => {
    await pictures.nth(index).click()
    await expect(width).toBeVisible()
  }
  await pick(0)
  const firstY = await y.inputValue()
  await width.fill('120')
  await pick(1)
  await expect(y).not.toHaveValue(firstY)
  await expect(width).toHaveValue('90')
  await pick(0)
  await expect(y).toHaveValue(firstY)
  await expect(width).toHaveValue('120')
})

test('pdf: typed words apply to their note, not to the note pressed next', async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
  const pdf = await PDFDocument.create()
  const paper = pdf.addPage([400, 600])
  const notes = [450, 250].map((y, i) =>
    pdf.context.register(
      pdf.context.obj({
        Type: 'Annot',
        Subtype: 'Square',
        Rect: [100, y, 200, y + 60],
        IC: [1, 1, 0],
        NM: PDFString.of(`note-${i}`),
        Contents: PDFString.of(`Words ${i}`),
        T: PDFString.of(`Author ${i}`),
        F: 4,
      }),
    ),
  )
  paper.node.set(PDFName.of('Annots'), pdf.context.obj(notes))
  await dropFile(page, 'Notes.pdf', Buffer.from(await pdf.save()), 'application/pdf')
  const frame = await editor(page, 'pdf')
  await frame.getByTestId('tab-review').click()
  const boxes = frame.locator('[data-testid^="annot-0-"]')
  await expect(boxes).toHaveCount(2)
  const contents = frame.getByTestId('prop-contents')
  const author = frame.locator('.annotation-properties input.text-input').first()
  await boxes.nth(0).click()
  await expect(contents).toHaveValue('Words 0')
  await contents.fill('Changed')
  await boxes.nth(1).click()
  await expect(contents).toHaveValue('Words 1')
  await boxes.nth(0).click()
  await expect(contents).toHaveValue('Changed')
  await author.fill('Me')
  await boxes.nth(1).click()
  await expect(author).toHaveValue('Author 1')
  await boxes.nth(0).click()
  await expect(author).toHaveValue('Me')
})

test('pdf: typed properties apply to their form field, not to the field pressed next', async ({
  page,
}) => {
  await fallbackFileApis(page)
  await page.goto('/')
  const pdf = await PDFDocument.create()
  const paper = pdf.addPage([400, 600])
  const form = pdf.getForm()
  for (const [i, y] of [450, 250].entries()) {
    const field = form.createTextField(`field${i}`)
    field.setText(`value${i}`)
    field.addToPage(paper, { x: 100, y, width: 150, height: 30 })
  }
  await dropFile(page, 'Fields.pdf', Buffer.from(await pdf.save()), 'application/pdf')
  const frame = await editor(page, 'pdf')
  await frame.getByTestId('tab-forms').click()
  const boxes = frame.locator('[data-testid^="field-0-"]')
  await expect(boxes).toHaveCount(2)
  for (const [id, first, second, typed] of [
    ['name', 'field0', 'field1', 'renamed'],
    ['tooltip', '', '', 'Tip'],
    ['value', 'value0', 'value1', 'typed'],
    ['maxLen', '0', '0', '12'],
  ] as const) {
    const field = frame.locator(`[data-command="field-props.${id}"]`)
    await boxes.nth(0).click()
    await expect(field).toHaveValue(first)
    await field.fill(typed)
    await boxes.nth(1).click()
    await expect(field).toHaveValue(second)
    await boxes.nth(0).click()
    await expect(field).toHaveValue(typed)
  }
})

test('docs: a paragraph spacing emptied or escaped goes back to its value', async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
  const bytes = await buildDocx({
    bodyXml:
      '<w:p><w:pPr><w:spacing w:before="240"/></w:pPr><w:r><w:t>Spaced text</w:t></w:r></w:p>',
  })
  await dropFile(
    page,
    'Spacing.docx',
    Buffer.from(bytes),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  )
  const frame = await editor(page, 'docs')
  const content = frame.locator('.editor-scroll .tiptap').first()
  await expect(content).toHaveText('Spaced text')
  await content.click()
  await content.press('ControlOrMeta+Alt+m')
  const dialog = frame.getByRole('dialog', { name: 'Paragraph', exact: true })
  const before = dialog.getByRole('textbox', { name: 'Space before', exact: true })
  await expect(before).toHaveValue('12')
  await before.click()
  await before.press(caretKey('End'))
  await before.press('Backspace')
  await before.press('Backspace')
  await expect(before).toHaveValue('')
  await before.press('Tab')
  await expect(before).toHaveValue('12')
  await before.fill('48')
  await before.press('Escape')
  await expect(before).toHaveValue('12')
  await expect(dialog).toBeVisible()
})

test('image: a typed opacity applies to its layer, not to the layer pressed next', async ({
  page,
}) => {
  await page.goto('/#/new/image')
  const root = (await editor(page, 'image')) as Locator
  await root.locator('[data-pe-new-layer]').click()
  const rows = root.locator('[data-pe-layer]')
  await expect(rows).toHaveCount(2)
  const thumbs = root.locator('[data-pe-layer-thumb]')
  const opacity = root.locator('[data-pe-opacity-field]')
  await thumbs.nth(0).click()
  await expect(opacity).toHaveValue('100')
  // a value the field rounds is not followed live: it applies when the field is left
  await opacity.fill('33.4')
  await thumbs.nth(1).click()
  await expect(opacity).toHaveValue('100')
  await thumbs.nth(0).click()
  await expect(opacity).toHaveValue('33')
})

test('svg: a typed width applies to its shape, not to the shape pressed next', async ({ page }) => {
  test.skip(!featureSvg, featureSvgOff)
  await page.goto('/')
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300" width="400" height="300">' +
    '<rect x="40" y="40" width="100" height="80" fill="#c00"/>' +
    '<rect x="240" y="40" width="100" height="80" fill="#00c"/></svg>'
  await dropFile(page, 'Shapes.svg', Buffer.from(svg), 'image/svg+xml')
  const root = (await editor(page, 'svg')) as Locator
  const shapes = root.locator('[data-node-type="rect"] rect')
  await expect(shapes).toHaveCount(2)
  const width = root.getByRole('spinbutton', { name: 'W', exact: true })
  await shapes.nth(0).click()
  await expect(width).toHaveValue('100')
  await width.fill('150')
  await shapes.nth(1).click()
  await expect(width).toHaveValue('100')
  await shapes.nth(0).click()
  await expect(width).toHaveValue('150')
})
