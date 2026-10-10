// SPDX-License-Identifier: Apache-2.0
import { expect, test, type Page } from '@playwright/test'
import { parseDocx } from '@gladoffice/docx-engine'
import { buildDocx } from '../../packages/docx-engine/tests/helpers/build-docx'
import { dropFile, editor, fallbackFileApis, saveDownload } from './helpers'

async function openListDocument(page: Page) {
  await fallbackFileApis(page)
  await page.goto('/')
  const bytes = await buildDocx({ bodyXml: '<w:p><w:r><w:t>List dialog target</w:t></w:r></w:p>' })
  await dropFile(
    page,
    'List dialogs.docx',
    Buffer.from(bytes),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  )
  const frame = await editor(page, 'docs')
  const content = frame.locator('.editor-scroll .tiptap').first()
  await expect(content).toHaveText('List dialog target')
  await content.click()
  return { frame, content }
}

test('Docs list definition dialogs preserve saved numbering and undo', async ({
  page,
}, testInfo) => {
  const { frame, content } = await openListDocument(page)
  await frame.locator('.rb-caret[aria-label="Numbering"]').click()
  await frame.getByRole('button', { name: 'Define New Number Format…', exact: true }).click()
  const dialog = frame.getByRole('dialog', { name: 'Define New Number Format', exact: true })
  await dialog.getByRole('combobox', { name: 'Number style', exact: true }).click()
  await dialog.locator('[role="option"][data-value="upperRoman"]').click()
  await dialog.getByRole('textbox', { name: 'Number format', exact: true }).fill('Item %1)')
  await dialog.getByRole('spinbutton', { name: 'Start at', exact: true }).fill('4')
  await expect(dialog.locator('.list-dialog-preview-marker').first()).toHaveText('Item IV)')
  await dialog.getByRole('button', { name: 'OK', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(content.locator('[data-num]')).toHaveCount(1)
  await frame.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(content.locator('[data-num]')).toHaveCount(0)
  await frame.getByRole('button', { name: 'Redo', exact: true }).click()
  await expect(content.locator('[data-num]')).toHaveCount(1)
  const saved = await saveDownload(page, testInfo, 'defined-numbering.docx')
  const parsed = await parseDocx(saved.bytes)
  expect(
    [...parsed.numbering.values()].some(
      (def) =>
        def.levels[0]?.numFmt === 'upperRoman' &&
        def.levels[0]?.lvlText === 'Item %1)' &&
        def.levels[0]?.start === 4,
    ),
  ).toBe(true)
})

test('Docs picture bullets persist and cancelled pictures create no assets', async ({
  page,
}, testInfo) => {
  const { frame } = await openListDocument(page)
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
    'base64',
  )
  async function choosePicture() {
    await frame.locator('.rb-caret[aria-label="Bullets"]').click()
    await frame.getByRole('button', { name: 'Define New Bullet…', exact: true }).click()
    const dialog = frame.getByRole('dialog', { name: 'Define New Bullet', exact: true })
    await dialog.getByRole('tab', { name: 'Picture', exact: true }).click()
    await dialog
      .locator('input[type="file"]')
      .setInputFiles({ name: 'bullet.png', mimeType: 'image/png', buffer: png })
    await expect(dialog.locator('.list-dialog-preview-pic')).toHaveCount(3)
    return dialog
  }
  const cancelled = await choosePicture()
  await cancelled.getByRole('button', { name: 'Cancel', exact: true }).click()
  const untouched = await saveDownload(page, testInfo, 'cancelled-picture.docx')
  const before = await parseDocx(untouched.bytes)
  expect(
    [...before.numbering.values()].some((def) =>
      Object.values(def.levels).some((level) => level.picBulletId !== undefined),
    ),
  ).toBe(false)
  const accepted = await choosePicture()
  await accepted.getByRole('button', { name: 'OK', exact: true }).click()
  const saved = await saveDownload(page, testInfo, 'picture-bullet.docx')
  const parsed = await parseDocx(saved.bytes)
  const picture = [...parsed.numbering.values()]
    .flatMap((def) => Object.values(def.levels))
    .find((level) => level.picBulletSrc)
  expect(picture?.picBulletSrc).toBe(`data:image/png;base64,${png.toString('base64')}`)
})
