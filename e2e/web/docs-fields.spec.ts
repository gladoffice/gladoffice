// SPDX-License-Identifier: Apache-2.0
import { expect, test, type Page } from '@playwright/test'
import { parseDocx } from '@gladoffice/docx-engine'
import { DOMParser } from '@xmldom/xmldom'
import { strFromU8, unzipSync } from 'fflate'
import { buildDocx } from '../../packages/docx-engine/tests/helpers/build-docx'
import { dropFile, editor, fallbackFileApis, saveDownload } from './helpers'

async function openDocument(page: Page) {
  await fallbackFileApis(page)
  await page.goto('/')
  const bytes = await buildDocx({
    bodyXml:
      '<w:p><w:r><w:t xml:space="preserve">Field result: </w:t></w:r>' +
      '<w:fldSimple w:instr="PAGE"><w:r><w:rPr><w:b/></w:rPr><w:t>3</w:t></w:r></w:fldSimple>' +
      '</w:p><w:p><w:r><w:t>Note anchor</w:t></w:r></w:p>',
  })
  await dropFile(
    page,
    'Fields.docx',
    Buffer.from(bytes),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  )
  const frame = await editor(page, 'docs')
  const content = frame.locator('.editor-scroll .tiptap').first()
  await expect(content).toContainText('Field result: 3')
  return { frame, content }
}

test('Docs field editing preserves instructions, results and undo in saved files', async ({
  page,
}, info) => {
  const { frame, content } = await openDocument(page)
  const result = content.locator('[data-instr-field]')
  async function editField() {
    await result.click({ button: 'right' })
    await frame.getByRole('menuitem', { name: 'Edit Field…', exact: true }).click()
    return frame.getByRole('dialog', { name: 'Field', exact: true })
  }
  const first = await editField()
  const code = first.getByRole('textbox', { name: 'Field code', exact: true })
  await expect(code).toHaveValue('PAGE')
  await code.fill('  ')
  await expect(first.getByRole('button', { name: 'OK', exact: true })).toBeDisabled()
  await code.fill(' FILENAME ')
  await code.press('Enter')
  await expect(first).toHaveCount(0)
  await expect(result).toHaveAttribute('data-instr-field', 'FILENAME')
  await expect(result).toHaveText('Fields.docx')
  await frame.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(result).toHaveAttribute('data-instr-field', 'PAGE')
  await expect(result).toHaveText('3')
  await frame.getByRole('button', { name: 'Redo', exact: true }).click()
  await expect(result).toHaveText('Fields.docx')
  const second = await editField()
  const instruction = 'CUSTOMFIELD "Keep  spaces" \\* MERGEFORMAT'
  await second.getByRole('textbox', { name: 'Field code', exact: true }).fill(instruction)
  await second.getByRole('button', { name: 'OK', exact: true }).click()
  await expect(result).toHaveAttribute('data-instr-field', instruction)
  await expect(result).toHaveText('Fields.docx')
  await frame.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(result).toHaveAttribute('data-instr-field', 'FILENAME')
  await expect(result).toHaveText('Fields.docx')
  await frame.getByRole('button', { name: 'Redo', exact: true }).click()
  await expect(result).toHaveAttribute('data-instr-field', instruction)
  await expect(result).toHaveText('Fields.docx')
  const saved = await saveDownload(page, info, 'edited-fields.docx')
  // Unsupported instructions remain passthrough XML rather than Run.instrField.
  const xml = strFromU8(unzipSync(saved.bytes)['word/document.xml'])
  const document = new DOMParser().parseFromString(xml, 'application/xml')
  const w = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
  const markers = Array.from(document.getElementsByTagNameNS(w, 'fldChar'))
  expect(markers.map((node) => node.getAttributeNS(w, 'fldCharType'))).toEqual([
    'begin',
    'separate',
    'end',
  ])
  const runs = Array.from(document.getElementsByTagNameNS(w, 'r'))
  const [begin, separate, end] = markers.map((node) =>
    runs.findIndex((run) => run === node.parentNode),
  )
  expect(begin).toBeGreaterThanOrEqual(0)
  expect(separate).toBeGreaterThan(begin)
  expect(end).toBeGreaterThan(separate)
  const instructions = runs
    .slice(begin + 1, separate)
    .flatMap((run) => Array.from(run.getElementsByTagNameNS(w, 'instrText')))
  expect(
    instructions
      .map((node) => node.textContent)
      .join('')
      .trim(),
  ).toBe(instruction)
  for (const node of instructions)
    expect(node.getAttributeNS('http://www.w3.org/XML/1998/namespace', 'space')).toBe('preserve')
  const resultRuns = runs
    .slice(separate + 1, end)
    .filter((run) => run.getElementsByTagNameNS(w, 't').length)
  expect(
    resultRuns
      .flatMap((run) => Array.from(run.getElementsByTagNameNS(w, 't')))
      .map((node) => node.textContent)
      .join(''),
  ).toBe('Fields.docx')
  for (const run of resultRuns)
    expect(
      Array.from(run.getElementsByTagNameNS(w, 'b')).map(
        (node) => node.getAttributeNS(w, 'val') ?? 'true',
      ),
    ).toEqual(['true'])
})

test('Docs note prompts keep multiline drafts and cancel without inserting notes', async ({
  page,
}, info) => {
  const { frame, content } = await openDocument(page)
  await content.getByText('Note anchor', { exact: true }).click()
  await frame.locator('.ribbon-tabs').getByRole('tab', { name: 'References', exact: true }).click()
  await frame.getByRole('button', { name: 'Insert Footnote', exact: true }).click()
  const prompt = frame.getByRole('dialog', { name: 'Insert Footnote', exact: true })
  await prompt.getByRole('textbox').fill('Cancelled note')
  await prompt.getByRole('textbox').press('Escape')
  await expect(content.locator('[data-note-ref]')).toHaveCount(0)
  await frame.getByRole('button', { name: 'Insert Footnote', exact: true }).click()
  const text = prompt.getByRole('textbox')
  await text.fill('First line')
  await text.press('End')
  await text.press('Enter')
  await text.pressSequentially('Second line')
  await expect(prompt).toBeVisible()
  await expect(text).toHaveValue('First line\nSecond line')
  await text.press('ControlOrMeta+Enter')
  await expect(prompt).toHaveCount(0)
  await expect(content.locator('[data-note-ref]')).toHaveCount(1)
  const saved = await saveDownload(page, info, 'notes.docx')
  expect((await parseDocx(saved.bytes)).footnotes.map((note) => note.text)).toEqual([
    'First line\nSecond line',
  ])
})
