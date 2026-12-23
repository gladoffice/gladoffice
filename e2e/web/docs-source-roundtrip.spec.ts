// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test'
import { buildBlankDocx, parseDocx } from '@gladoffice/docx-engine'
import JSZip from 'jszip'
import { buildKitchenSinkDocx } from '../../packages/docx-engine/tests/helpers/build-docx'
import { closeActive, dropFile, editor, fallbackFileApis, saveDownload } from './helpers'

test.slow()

const mime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

async function documentText(bytes: Uint8Array): Promise<string> {
  return (await parseDocx(bytes)).blocks
    .map((block) => block.runs?.map((run) => run.text ?? '').join('') ?? '')
    .join('\n')
}

async function zipEntries(bytes: Uint8Array): Promise<Record<string, Buffer>> {
  const zip = await JSZip.loadAsync(bytes)
  return Object.fromEntries(
    await Promise.all(
      Object.entries(zip.files)
        .filter(([, entry]) => !entry.dir)
        .map(async ([name, entry]) => [name, await entry.async('nodebuffer')]),
    ),
  )
}

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

test('DOCX clean bytes are exact and edited output reopens in the actual word processor', async ({
  page,
}, info) => {
  const source = Buffer.from(await buildBlankDocx())
  await dropFile(page, 'Source roundtrip.docx', source, mime)
  const frame = await editor(page, 'docs')
  await expect(frame.locator('[data-docs-root="svelte"]')).toBeVisible()
  const content = frame.locator('.editor-scroll .tiptap').first()
  await expect(content).toBeVisible()
  const untouched = await saveDownload(page, info, 'source-roundtrip-untouched.docx')
  expect(untouched.bytes).toEqual(source)

  await content.click()
  await content.press('ControlOrMeta+Home')
  await content.pressSequentially('Browser DOCX roundtrip')
  await expect(content).toContainText('Browser DOCX roundtrip')
  const saved = await saveDownload(page, info, 'source-roundtrip-edited.docx')
  expect(await documentText(saved.bytes)).toContain('Browser DOCX roundtrip')

  await closeActive(page)
  await dropFile(page, 'Source roundtrip reopened.docx', saved.bytes, mime)
  const reopened = await editor(page, 'docs')
  await expect(reopened.locator('.editor-scroll .tiptap').first()).toContainText(
    'Browser DOCX roundtrip',
  )
})

test('upstream kitchen-sink DOCX fixture retains untouched ZIP parts after a browser edit', async ({
  page,
}, info) => {
  const source = Buffer.from(await buildKitchenSinkDocx())
  await dropFile(page, 'Kitchen sink source.docx', source, mime)
  const frame = await editor(page, 'docs')
  await expect(frame.locator('[data-docs-root="svelte"]')).toBeVisible()
  const content = frame.locator('.editor-scroll .tiptap').first()
  const tail = (await documentText(source)).split('\n').filter(Boolean).at(-1) ?? ''
  expect(tail).not.toBe('')
  await expect(content).toContainText(tail)
  const untouched = await saveDownload(page, info, 'kitchen-sink-untouched.docx')
  expect(untouched.bytes).toEqual(source)

  const paragraph = content.locator('p').first()
  await paragraph.click()
  await page.keyboard.press('Home')
  await page.keyboard.type('Browser fixture edit. ')
  await expect(content).toContainText('Browser fixture edit.')
  const saved = await saveDownload(page, info, 'kitchen-sink-edited.docx')
  const before = await zipEntries(source)
  const after = await zipEntries(saved.bytes)
  expect(Object.keys(after).sort()).toEqual(Object.keys(before).sort())
  for (const [name, bytes] of Object.entries(before)) {
    if (name !== 'word/document.xml') expect(after[name], name).toEqual(bytes)
  }
  expect(after['word/document.xml']).not.toEqual(before['word/document.xml'])
  expect(await documentText(saved.bytes)).toContain('Browser fixture edit.')
})
