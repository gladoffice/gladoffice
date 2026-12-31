// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test'
import { parseDocx } from '@gladoffice/docx-engine'
import JSZip from 'jszip'
import { DOMParser } from '@xmldom/xmldom'
import { buildDocx } from '../../packages/docx-engine/tests/helpers/build-docx'
import { openRibbonTab } from './docs-ribbon-helpers'
import { closeActive, dropFile, editor, fallbackFileApis, saveDownload } from './helpers'
import { caretKey } from './helpers/keyboard'

test.slow()

const MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

test('Docs Review comments and tracked changes persist through save and reopen', async ({
  page,
}, info) => {
  await fallbackFileApis(page)
  await page.goto('/')
  const bytes = await buildDocx({ bodyXml: '<w:p><w:r><w:t>Review anchor</w:t></w:r></w:p>' })
  await dropFile(page, 'Review.docx', Buffer.from(bytes), MIME)
  let frame = await editor(page, 'docs')
  let content = frame.locator('.editor-scroll .tiptap')
  await content.click()
  await page.keyboard.press(caretKey('ControlOrMeta+Home'))
  await page.keyboard.press(caretKey('ControlOrMeta+Shift+End'))
  await openRibbonTab(frame, 'review')
  await frame.getByRole('button', { name: 'New Comment', exact: true }).click()
  const panel = frame.locator('.comments-pane')
  await panel.locator('.comment-compose textarea').fill('Review this wording')
  await panel.locator('.comment-compose .primary').click()
  await expect(panel.locator('.comment-text')).toHaveText('Review this wording')
  await panel.getByRole('button', { name: 'Reply', exact: true }).click()
  await panel.locator('.comment-thread-actions textarea').fill('I checked the wording')
  await panel.locator('.comment-thread-actions .primary').click()
  await expect(panel.locator('.comment-reply .comment-text')).toHaveText('I checked the wording')
  await panel.locator('.comment-card-edit').first().click()
  await panel.locator('.comment-card textarea').fill('Wording reviewed')
  await panel.getByRole('button', { name: 'Save', exact: true }).click()
  await frame.getByRole('button', { name: 'Track Changes', exact: true }).click()
  await expect(frame.getByRole('button', { name: 'Track Changes', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await content.click()
  await page.keyboard.press(caretKey('ControlOrMeta+End'))
  await page.keyboard.type(' tracked addition')
  await expect
    .poll(async () => (await content.locator('.doc-ins').allTextContents()).join(''))
    .toBe(' tracked addition')
  const saved = await saveDownload(page, info, 'reviewed.docx')
  const parsed = await parseDocx(saved.bytes)
  expect(parsed.comments.map((comment) => comment.text)).toEqual([
    'Wording reviewed',
    'I checked the wording',
  ])
  expect(parsed.comments[1]?.parentId).toBe(parsed.comments[0]?.id)
  const xml = await (await JSZip.loadAsync(saved.bytes)).file('word/document.xml')!.async('string')
  expect(xml).toContain('<w:ins')
  const savedDocument = new DOMParser().parseFromString(xml, 'application/xml')
  expect(
    Array.from(
      savedDocument.getElementsByTagNameNS(
        'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
        'ins',
      ),
      (node) => node.textContent,
    ).join(''),
  ).toBe(' tracked addition')
  expect(xml).toContain('commentRangeStart')
  await closeActive(page)
  await dropFile(page, 'reviewed.docx', saved.bytes, MIME)
  frame = await editor(page, 'docs')
  content = frame.locator('.editor-scroll .tiptap')
  await openRibbonTab(frame, 'review')
  await frame.getByRole('button', { name: 'Show Comments', exact: true }).click()
  await expect(frame.locator('.comment-text')).toHaveText([
    'Wording reviewed',
    'I checked the wording',
  ])
  await frame.getByRole('button', { name: 'Accept', exact: true }).click()
  await frame.getByRole('button', { name: 'Accept All Changes', exact: true }).click()
  await expect(content.locator('.doc-ins')).toHaveCount(0)
  await expect(content).toContainText('tracked addition')
  await frame
    .locator('.comments-pane')
    .getByRole('button', { name: 'Resolve', exact: true })
    .click()
  await expect(frame.locator('.comments-resolved-toggle')).toBeVisible()
  await expect(frame.locator('.comment-thread')).toHaveCount(0)
  const accepted = await saveDownload(page, info, 'accepted.docx')
  const acceptedXml = await (
    await JSZip.loadAsync(accepted.bytes)
  )
    .file('word/document.xml')!
    .async('string')
  expect(acceptedXml).not.toContain('<w:ins')
  expect((await parseDocx(accepted.bytes)).comments.every((comment) => comment.done)).toBe(true)
})

test('an input method that types over paragraphs while tracking strikes them, and one Undo brings them back', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', "Chrome's protocol composes the text")
  await fallbackFileApis(page)
  await page.goto('/')
  const lines = ['Alpha one', 'Between', 'Beta two']
  const bodyXml = lines.map((s) => `<w:p><w:r><w:t>${s}</w:t></w:r></w:p>`).join('')
  await dropFile(page, 'Compose.docx', Buffer.from(await buildDocx({ bodyXml })), MIME)
  const frame = await editor(page, 'docs')
  const content = frame.locator('.editor-scroll .tiptap')
  const paragraphs = content.locator('p')
  await expect(paragraphs).toHaveText(lines)
  await openRibbonTab(frame, 'review')
  const tracking = frame.getByRole('button', { name: 'Track Changes', exact: true })
  await tracking.click()
  await expect(tracking).toHaveAttribute('aria-pressed', 'true')
  await content.click()
  await page.keyboard.press(caretKey('ControlOrMeta+Home'))
  for (let i = 0; i < 'Alpha '.length; i++) await page.keyboard.press('ArrowRight')
  await page.keyboard.press(caretKey('ControlOrMeta+Shift+End'))
  for (let i = 0; i < ' two'.length; i++) await page.keyboard.press('Shift+ArrowLeft')
  await expect
    .poll(() => content.evaluate((el) => el.ownerDocument.getSelection()!.toString()))
    .toMatch(/^one\s+Between\s+Beta$/)

  const cdp = await page.context().newCDPSession(page)
  for (const text of ['n', 'ni']) {
    await cdp.send('Input.imeSetComposition', {
      text,
      selectionStart: text.length,
      selectionEnd: text.length,
    })
    await expect(content).toContainText(`Alpha ${text}`)
  }
  await cdp.send('Input.insertText', { text: '你' })
  await expect(content.locator('.doc-ins')).toHaveText(['你'])
  await expect(paragraphs).toHaveText(['Alpha 你one', 'Between', 'Beta two'])
  await expect(content.locator('.doc-del').first()).toHaveText('one')
  await page.keyboard.press('ControlOrMeta+z')
  await expect(paragraphs).toHaveText(lines)
  await expect(content.locator('.doc-ins, .doc-del')).toHaveCount(0)
})

test('an input method over a selected caption leaves a line only for text', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'only the Chromium protocol drives an input method')
  await page.goto('/')
  const mark = (type: string) => `<w:r><w:fldChar w:fldCharType="${type}"/></w:r>`
  const bodyXml =
    `<w:p><w:r><w:t xml:space="preserve">Table </w:t></w:r>${mark('begin')}<w:r><w:instrText> DOCPROPERTY Table </w:instrText></w:r>` +
    `${mark('separate')}<w:r><w:t>2</w:t></w:r>${mark('end')}</w:p><w:p><w:r><w:t>After</w:t></w:r></w:p>`
  await dropFile(page, 'Caption.docx', Buffer.from(await buildDocx({ bodyXml })), MIME)
  const frame = await editor(page, 'docs')
  const content = frame.locator('.editor-scroll .tiptap')
  const caption = content.locator('.doc-field-text')
  const lines = content.locator('p')
  await expect(lines).toHaveText(['After'])
  await caption.click()
  await expect(caption).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(content.locator('.ProseMirror-selectednode')).toHaveCount(1)
  await expect(content).toBeFocused()

  const cdp = await page.context().newCDPSession(page)
  const compose = (text: string) =>
    cdp.send('Input.imeSetComposition', { text, selectionStart: 1, selectionEnd: 1 })
  await compose('n')
  await expect(lines).toHaveText(['n', 'After'])
  await compose('')
  await expect(lines).toHaveText(['After'])
  await expect(content.locator('.ProseMirror-selectednode')).toHaveCount(1)
  await page.keyboard.press('ControlOrMeta+Shift+z')
  await expect(lines).toHaveText(['After'])

  await compose('n')
  await expect(lines).toHaveText(['n', 'After'])
  await cdp.send('Input.insertText', { text: '你' })
  await expect(lines).toHaveText(['你', 'After'])
  await page.keyboard.press('ControlOrMeta+z')
  await expect(lines).toHaveText(['After'])
  await expect(caption).toHaveText('Table 2')
})

test('Reject All brings the document back after typing, a deletion and Enter, and saves it so', async ({
  page,
}, info) => {
  await fallbackFileApis(page)
  await page.goto('/')
  const lines = ['Alpha one', 'Beta two']
  const bodyXml = lines.map((s) => `<w:p><w:r><w:t>${s}</w:t></w:r></w:p>`).join('')
  await dropFile(page, 'Reject.docx', Buffer.from(await buildDocx({ bodyXml })), MIME)
  const frame = await editor(page, 'docs')
  const content = frame.locator('.editor-scroll .tiptap')
  const paragraphs = content.locator('p')
  await expect(paragraphs).toHaveText(lines)
  await openRibbonTab(frame, 'review')
  const tracking = frame.getByRole('button', { name: 'Track Changes', exact: true })
  await tracking.click()
  await expect(tracking).toHaveAttribute('aria-pressed', 'true')
  const marked = async (kind: 'ins' | 'del') =>
    (await content.locator(`.doc-${kind}`).allTextContents()).join('')
  await content.click()
  await page.keyboard.press(caretKey('ControlOrMeta+Home'))
  for (let i = 0; i < 'Alpha'.length; i++) await page.keyboard.press('Delete')
  await expect.poll(() => marked('del')).toBe('Alpha')
  await page.keyboard.press(caretKey('ControlOrMeta+End'))
  await page.keyboard.press('Enter')
  await expect(paragraphs).toHaveCount(3)
  await page.keyboard.type('Gamma')
  await expect.poll(() => marked('ins')).toBe('Gamma')

  await frame.getByRole('button', { name: 'Reject', exact: true }).click()
  await frame.getByRole('button', { name: 'Reject All Changes', exact: true }).click()
  await expect(paragraphs).toHaveText(lines)
  await expect(content.locator('.doc-ins, .doc-del')).toHaveCount(0)
  const saved = await saveDownload(page, info, 'rejected.docx')
  const xml = await (await JSZip.loadAsync(saved.bytes)).file('word/document.xml')!.async('string')
  expect(xml).not.toMatch(/<w:(ins|del|delText)[ />]/)
  const written = [...xml.matchAll(/<w:p[ >].*?<\/w:p>/gs)].map(([p]) => p.replace(/<[^>]+>/g, ''))
  expect(written).toEqual(lines)
})

test('a deleted comment comes back with Undo, and stays through save and reopen', async ({
  page,
}, info) => {
  await fallbackFileApis(page)
  await page.goto('/')
  const bytes = await buildDocx({ bodyXml: '<w:p><w:r><w:t>Comment anchor</w:t></w:r></w:p>' })
  await dropFile(page, 'Commented.docx', Buffer.from(bytes), MIME)
  let frame = await editor(page, 'docs')
  let content = frame.locator('.editor-scroll .tiptap')
  await content.click()
  await page.keyboard.press(caretKey('ControlOrMeta+Home'))
  await page.keyboard.press(caretKey('ControlOrMeta+Shift+End'))
  await openRibbonTab(frame, 'review')
  await frame.getByRole('button', { name: 'New Comment', exact: true }).click()
  let panel = frame.locator('.comments-pane')
  await panel.locator('.comment-compose textarea').fill('KEEP COMMENT')
  await panel.locator('.comment-compose .primary').click()
  const first = await saveDownload(page, info, 'commented.docx')
  expect((await parseDocx(first.bytes)).comments.map((c) => c.text)).toEqual(['KEEP COMMENT'])
  await closeActive(page)

  // the saved file, reopened: delete its comment, then undo
  await dropFile(page, 'commented.docx', first.bytes, MIME)
  frame = await editor(page, 'docs')
  content = frame.locator('.editor-scroll .tiptap')
  await openRibbonTab(frame, 'review')
  await frame.getByRole('button', { name: 'Show Comments', exact: true }).click()
  panel = frame.locator('.comments-pane')
  await expect(panel.locator('.comment-text')).toHaveText('KEEP COMMENT')
  await panel.getByRole('button', { name: 'Delete comment', exact: true }).click()
  await expect(panel.locator('.comment-text')).toHaveCount(0)
  await content.click()
  await page.keyboard.press('ControlOrMeta+z')
  await expect(panel.locator('.comment-text')).toHaveText('KEEP COMMENT')
  const restored = await saveDownload(page, info, 'restored.docx')
  expect((await parseDocx(restored.bytes)).comments.map((c) => c.text)).toEqual(['KEEP COMMENT'])

  // redo deletes it again, and the save agrees
  await content.click()
  await page.keyboard.press('ControlOrMeta+y')
  await expect(panel.locator('.comment-text')).toHaveCount(0)
  const deleted = await saveDownload(page, info, 'deleted.docx')
  expect((await parseDocx(deleted.bytes)).comments).toEqual([])
})

test('an undone comment and footnote are not in the saved file', async ({ page }, info) => {
  await fallbackFileApis(page)
  await page.goto('/')
  const bytes = await buildDocx({ bodyXml: '<w:p><w:r><w:t>Undo anchor</w:t></w:r></w:p>' })
  await dropFile(page, 'Undone.docx', Buffer.from(bytes), MIME)
  const frame = await editor(page, 'docs')
  const content = frame.locator('.editor-scroll .tiptap')
  await content.click()
  await page.keyboard.press(caretKey('ControlOrMeta+Home'))
  await page.keyboard.press(caretKey('ControlOrMeta+Shift+End'))
  await openRibbonTab(frame, 'review')
  await frame.getByRole('button', { name: 'New Comment', exact: true }).click()
  const panel = frame.locator('.comments-pane')
  await panel.locator('.comment-compose textarea').fill('SECRET comment')
  await panel.locator('.comment-compose .primary').click()
  await expect(panel.locator('.comment-text')).toHaveText('SECRET comment')
  await content.click()
  await page.keyboard.press('ControlOrMeta+z')
  await expect(panel.locator('.comment-text')).toHaveCount(0)

  await openRibbonTab(frame, 'references')
  await frame.getByRole('button', { name: 'Insert Footnote', exact: true }).click()
  const prompt = frame.locator('.modal')
  await prompt.locator('textarea').fill('SECRET footnote')
  await prompt.getByRole('button', { name: 'OK', exact: true }).click()
  await expect(content.locator('.doc-note-ref')).toHaveCount(1)
  await content.click()
  await page.keyboard.press('ControlOrMeta+z')
  await expect(content.locator('.doc-note-ref')).toHaveCount(0)

  const saved = await JSZip.loadAsync((await saveDownload(page, info, 'undone.docx')).bytes)
  for (const file of Object.values(saved.files))
    if (!file.dir) expect(await file.async('string'), file.name).not.toContain('SECRET')
})

test('typing in a cell of a nested table is tracked, saved, and rejected again', async ({
  page,
}, info) => {
  await fallbackFileApis(page)
  await page.goto('/')
  const p = (s: string) => `<w:p><w:r><w:t>${s}</w:t></w:r></w:p>`
  const table = (cell: string) =>
    `<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="6000"/></w:tblGrid><w:tr><w:tc><w:tcPr><w:tcW w:w="6000" w:type="dxa"/></w:tcPr>${cell}</w:tc></w:tr></w:tbl>`
  const bodyXml = table(table(p('Inner text')) + p('Outer')) + p('After')
  await dropFile(page, 'Nested.docx', Buffer.from(await buildDocx({ bodyXml })), MIME)
  const frame = await editor(page, 'docs')
  const content = frame.locator('.editor-scroll .tiptap')
  const cell = content.locator('.doc-nested-table td')
  await expect(cell).toHaveText('Inner text')
  await openRibbonTab(frame, 'review')
  const tracking = frame.getByRole('button', { name: 'Track Changes', exact: true })
  await tracking.click()
  await expect(tracking).toHaveAttribute('aria-pressed', 'true')
  await cell.click()
  await expect(cell).toBeFocused()
  await page.keyboard.press(caretKey('End'))
  await page.keyboard.type(' typed')
  await expect(cell).toHaveText('Inner text typed')
  await content.locator('p', { hasText: 'After' }).click()
  await expect(cell.locator('.doc-ins')).toHaveText(' typed')

  const saved = await saveDownload(page, info, 'nested-tracked.docx')
  const xml = await (await JSZip.loadAsync(saved.bytes)).file('word/document.xml')!.async('string')
  expect(xml.match(/<w:ins\b/g)).toHaveLength(1)
  expect(xml).toMatch(/Inner text<\/w:t><\/w:r><w:ins [^>]*><w:r>.* typed<\/w:t><\/w:r><\/w:ins>/)

  await frame.getByRole('button', { name: 'Reject', exact: true }).click()
  await frame.getByRole('button', { name: 'Reject All Changes', exact: true }).click()
  await expect(cell).toHaveText('Inner text')
  await expect(cell.locator('.doc-ins')).toHaveCount(0)
})
