// SPDX-License-Identifier: Apache-2.0
import { expect, test, type Locator, type Page } from '@playwright/test'
import { buildShapeParagraphXml, parseDocx } from '@gladoffice/docx-engine'
import { buildDocx } from '../../packages/docx-engine/tests/helpers/build-docx'
import { dropFile, editor, fallbackFileApis, saveDownload } from './helpers'

test.slow()

const mime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
async function openShape(page: Page) {
  await fallbackFileApis(page)
  await page.goto('/')
  const xml = buildShapeParagraphXml({
    prst: 'rect',
    widthEmu: 1800000,
    heightEmu: 1080000,
    id: 101,
    withTextbox: true,
  }).replaceAll('<w:t xml:space="preserve"> </w:t>', '<w:t xml:space="preserve">Shape target</w:t>')
  const bytes = await buildDocx({
    bodyXml: xml + '<w:p><w:r><w:t>Body paragraph</w:t></w:r></w:p>',
  })
  await dropFile(page, 'Shape Format.docx', Buffer.from(bytes), mime)
  const frame = await editor(page, 'docs')
  const shape = frame.locator('.editor-scroll .doc-textbox').first()
  await expect(shape).toBeVisible()
  await shape.click({ position: { x: 4, y: 4 } })
  const tab = frame.getByTestId('docs-shape-format')
  await expect(tab).toBeVisible()
  return { frame, tab, shape }
}
async function color(tab: Locator, label: string, name: string) {
  await tab.getByRole('button', { name: label, exact: true }).click()
  await tab.locator('.gcp-standard-row').getByRole('gridcell', { name, exact: true }).click()
}

for (const side of ['left', 'right'] as const) {
  test(`Docs Shape Format saves fill outline text styles and wrap with undo and reopen (${side})`, async ({
    page,
  }, testInfo) => {
    const { frame, tab } = await openShape(page)
    await color(tab, 'Shape Fill', 'Red')
    await color(tab, 'Shape Outline', 'Green')
    await tab.getByRole('button', { name: /^Bold \(/ }).click()
    await color(tab, 'Font Color', 'Blue')
    await tab.getByRole('button', { name: /^Align Right \(/ }).click()
    const wrap = tab.getByRole('combobox', { name: 'Wrap Text', exact: true })
    await wrap.click()
    await tab.locator(`[role="option"][data-value="square-${side}"]`).click()
    await frame.getByRole('button', { name: 'Undo', exact: true }).click()
    await expect(wrap).not.toHaveAttribute('data-value', `square-${side}`)
    await frame.getByRole('button', { name: 'Redo', exact: true }).click()
    await expect(wrap).toHaveAttribute('data-value', `square-${side}`)
    const saved = await saveDownload(page, testInfo, 'shape-format.docx')
    const box = (await parseDocx(saved.bytes)).blocks.flatMap((block) => block.textboxes ?? [])[0]
    expect(box).toMatchObject({
      fill: 'FF0000',
      borderColor: '00B050',
      widthPx: 189,
      heightPx: 113,
      wrapSide: side,
    })
    expect(box.paras.every((para) => para.align === 'right')).toBe(true)
    expect(
      box.paras.flatMap((para) => para.runs).every((run) => run.bold && run.color === '0070C0'),
    ).toBe(true)
    await dropFile(page, 'Reopened Shape.docx', saved.bytes, mime)
    const reopened = await editor(page, 'docs')
    const reopenedShape = reopened.locator('.editor-scroll .doc-textbox').first()
    await expect(reopenedShape).toBeVisible()
    await expect
      .poll(() =>
        reopenedShape.evaluate((shape) => {
          const rect = shape.getBoundingClientRect()
          return shape.contains(shape.ownerDocument.elementFromPoint(rect.x + 4, rect.y + 4))
        }),
      )
      .toBe(true)
    await reopenedShape.click({ position: { x: 4, y: 4 } })
    await expect(
      reopened.getByTestId('docs-shape-format').getByRole('button', { name: /^Bold \(/ }),
    ).toHaveAttribute('aria-pressed', 'true')
    const body = reopened
      .locator('.editor-scroll .doc-page > p')
      .filter({ hasText: 'Body paragraph' })
    const textPoint = await body.evaluate((paragraph) => {
      const range = paragraph.ownerDocument.createRange()
      range.selectNodeContents(paragraph)
      const text = range.getBoundingClientRect()
      const rect = paragraph.getBoundingClientRect()
      const x = text.x + text.width / 2
      const y = text.y + text.height / 2
      return {
        hitsBody: paragraph.contains(paragraph.ownerDocument.elementFromPoint(x, y)),
        x: x - rect.x,
        y: y - rect.y,
      }
    })
    expect(textPoint.hitsBody).toBe(true)
    await body.click({ position: { x: textPoint.x, y: textPoint.y } })
    await expect
      .poll(() =>
        body.evaluate((paragraph) =>
          paragraph.contains(paragraph.ownerDocument.getSelection()?.anchorNode ?? null),
        ),
      )
      .toBe(true)
    await expect(reopened.locator('[data-ribbon-tab="home"]')).toHaveAttribute(
      'aria-selected',
      'true',
    )
    await reopenedShape.click({ position: { x: 4, y: 4 } })
    await expect(
      reopened.getByTestId('docs-shape-format').getByRole('button', { name: /^Bold \(/ }),
    ).toHaveAttribute('aria-pressed', 'true')
  })
}

test('Docs Shape Format retains textbox editing and palette Escape focus', async ({
  page,
}, testInfo) => {
  const { tab, shape } = await openShape(page)
  const fill = tab.getByRole('button', { name: 'Shape Fill', exact: true })
  await fill.focus()
  await fill.press('ArrowDown')
  await expect(tab.getByRole('button', { name: 'No Fill', exact: true })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(fill).toBeFocused()
  await expect(tab.locator('.gcp-palette')).toHaveCount(0)
  await shape.dblclick()
  const text = shape.locator('.doc-textbox-editor')
  await text.press('ControlOrMeta+a')
  await tab.getByRole('button', { name: /^Italic \(/ }).click()
  await expect(tab).toBeVisible()
  const saved = await saveDownload(page, testInfo, 'shape-text-edit.docx')
  const runs = (await parseDocx(saved.bytes)).blocks
    .flatMap((block) => block.textboxes ?? [])
    .flatMap((box) => box.paras)
    .flatMap((para) => para.runs)
  expect(runs.filter((run) => run.text.includes('Shape target')).every((run) => run.italic)).toBe(
    true,
  )
  expect(runs.some((run) => run.text.includes('Shape target'))).toBe(true)
})
