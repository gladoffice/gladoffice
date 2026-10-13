// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test'
import { parseDocx } from '@gladoffice/docx-engine'
import JSZip from 'jszip'
import { DOMParser } from '@xmldom/xmldom'
import { buildDocx } from '../../packages/docx-engine/tests/helpers/build-docx'
import { closeActive, dropFile, editor, fallbackFileApis, saveDownload } from './helpers'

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
  await page.keyboard.press('ControlOrMeta+Home')
  await page.keyboard.press('ControlOrMeta+Shift+End')
  await frame.locator('.ribbon-tabs').getByRole('tab', { name: 'Review', exact: true }).click()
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
  await page.keyboard.press('ControlOrMeta+End')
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
  await frame.locator('.ribbon-tabs').getByRole('tab', { name: 'Review', exact: true }).click()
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
  await page.keyboard.press('ControlOrMeta+Home')
  await page.keyboard.press('ControlOrMeta+Shift+End')
  await frame.locator('.ribbon-tabs').getByRole('tab', { name: 'Review', exact: true }).click()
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
  await frame.locator('.ribbon-tabs').getByRole('tab', { name: 'Review', exact: true }).click()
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
