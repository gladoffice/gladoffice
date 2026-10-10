// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test'
import { hashProtectionPassword, parseDocx, saveDocx } from '@gladoffice/docx-engine'
import JSZip from 'jszip'
import type { DesktopApi } from '@gladoffice/docs-core/shared/ipc'
import { buildDocx } from '../../packages/docx-engine/tests/helpers/build-docx'
import { closeActive, dropFile, editor, fallbackFileApis, saveDownload } from './helpers'

const MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

test('Docs protection host failure keeps the dialog open without partial settings', async ({
  page,
}, info) => {
  await fallbackFileApis(page)
  await page.goto('/')
  const bytes = await buildDocx({ bodyXml: '<w:p><w:r><w:t>Atomic protection</w:t></w:r></w:p>' })
  await dropFile(page, 'Atomic-protection.docx', Buffer.from(bytes), MIME)
  const frame = await editor(page, 'docs')
  await frame.locator('body').evaluate(() => {
    const host = (window as unknown as { desktop: DesktopApi }).desktop
    host.setDocPassword = async () => ({ ok: false })
  })
  await frame.locator('.ribbon-tabs').getByRole('tab', { name: 'Review', exact: true }).click()
  await frame.getByRole('button', { name: 'Protect Document', exact: true }).click()
  const dialog = frame.locator('.protect-dialog')
  await dialog.locator('input[type="password"]').nth(0).fill('open-password')
  await dialog.locator('input[type="password"]').nth(1).fill('open-password')
  await dialog
    .getByRole('checkbox', { name: 'Restrict editing', exact: true })
    .locator('..')
    .click()
  await dialog.getByRole('radio', { name: 'Read only', exact: true }).locator('..').click()
  await dialog
    .getByRole('checkbox', {
      name: 'Remove author and organization metadata from this file on save',
      exact: true,
    })
    .locator('..')
    .click()
  await dialog.getByRole('button', { name: 'OK', exact: true }).click()
  await expect(dialog.getByRole('alert')).toContainText('Password encryption is unavailable')
  await expect(frame.locator('.editor-scroll .tiptap')).toHaveAttribute('contenteditable', 'true')
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
  const saved = await saveDownload(page, info, 'atomic-protection.docx')
  const parsed = await parseDocx(saved.bytes)
  expect(parsed.protection).toBeNull()
  expect(parsed.removePersonalInfo).not.toBe(true)
})

test('Docs protection restrictions and privacy persist through save and reopen', async ({
  page,
}, info) => {
  await fallbackFileApis(page)
  await page.goto('/')
  const bytes = await buildDocx({
    bodyXml: '<w:p><w:r><w:t>Protected document</w:t></w:r></w:p>',
    extraParts: [
      {
        path: 'docProps/core.xml',
        contentType: 'application/vnd.openxmlformats-package.core-properties+xml',
        xml: '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:creator>Alice Example</dc:creator><cp:lastModifiedBy>Bob Example</cp:lastModifiedBy></cp:coreProperties>',
      },
    ],
  })
  await dropFile(page, 'Protection.docx', Buffer.from(bytes), MIME)
  let frame = await editor(page, 'docs')
  await frame.locator('.ribbon-tabs').getByRole('tab', { name: 'Review', exact: true }).click()
  await frame.getByRole('button', { name: 'Protect Document', exact: true }).click()
  let dialog = frame.getByRole('dialog', { name: 'Protect Document', exact: true })
  await dialog
    .getByRole('checkbox', { name: 'Restrict editing', exact: true })
    .locator('..')
    .click()
  await dialog.getByRole('radio', { name: 'Read only', exact: true }).locator('..').click()
  await dialog
    .getByRole('checkbox', {
      name: 'Remove author and organization metadata from this file on save',
      exact: true,
    })
    .locator('..')
    .click()
  await dialog.getByRole('button', { name: 'OK', exact: true }).click()
  await expect(frame.locator('.editor-scroll .tiptap')).toHaveAttribute('contenteditable', 'false')
  const saved = await saveDownload(page, info, 'protected.docx')
  const parsed = await parseDocx(saved.bytes)
  expect(parsed.protection).toMatchObject({ edit: 'readOnly', enforced: true })
  expect(parsed.removePersonalInfo).toBe(true)
  const core = await (await JSZip.loadAsync(saved.bytes)).file('docProps/core.xml')!.async('string')
  expect(core).not.toContain('Alice Example')
  expect(core).not.toContain('Bob Example')
  await closeActive(page)
  await dropFile(page, 'protected.docx', saved.bytes, MIME)
  frame = await editor(page, 'docs')
  await expect(frame.locator('.editor-scroll .tiptap')).toHaveAttribute('contenteditable', 'false')
  await frame.locator('.ribbon-tabs').getByRole('tab', { name: 'Review', exact: true }).click()
  await frame.getByRole('button', { name: 'Protect Document', exact: true }).click()
  dialog = frame.getByRole('dialog', { name: 'Protect Document', exact: true })
  await expect(dialog.getByRole('radio', { name: 'Read only', exact: true })).toBeChecked()
  await dialog
    .getByRole('checkbox', { name: 'Restrict editing', exact: true })
    .locator('..')
    .click()
  await dialog.getByRole('button', { name: 'OK', exact: true }).click()
  await expect(frame.locator('.editor-scroll .tiptap')).toHaveAttribute('contenteditable', 'true')
  const unlocked = await saveDownload(page, info, 'unprotected.docx')
  expect((await parseDocx(unlocked.bytes)).protection).toBeNull()
})

test('Docs modify-password cancellation opens read-only and retry unlocks editing', async ({
  page,
}) => {
  await fallbackFileApis(page)
  await page.goto('/')
  const parsed = await parseDocx(
    await buildDocx({ bodyXml: '<w:p><w:r><w:t>Modify password document</w:t></w:r></w:p>' }),
  )
  const bytes = await saveDocx(
    parsed,
    parsed.blocks
      .filter((block) => !block.hidden && block.docxIndex !== null)
      .map((block) => ({ kind: 'original' as const, docxIndex: block.docxIndex! })),
    { writeProtection: await hashProtectionPassword('correct-password', 1000) },
  )
  await dropFile(page, 'Write-protected.docx', Buffer.from(bytes), MIME)
  let frame = await editor(page, 'docs')
  let dialog = frame.getByRole('dialog', { name: 'Write-Protected', exact: true })
  await dialog.getByRole('button', { name: 'Open Read-Only', exact: true }).click()
  await expect(frame.locator('.editor-scroll .tiptap')).toHaveAttribute('contenteditable', 'false')
  await closeActive(page)
  await dropFile(page, 'Write-protected.docx', Buffer.from(bytes), MIME)
  frame = await editor(page, 'docs')
  dialog = frame.getByRole('dialog', { name: 'Write-Protected', exact: true })
  await dialog.locator('input').fill('wrong-password')
  await dialog.getByRole('button', { name: 'OK', exact: true }).click()
  await expect(dialog.getByRole('alert')).toContainText('The password is incorrect')
  await dialog.locator('input').fill('correct-password')
  await dialog.getByRole('button', { name: 'OK', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(frame.locator('.editor-scroll .tiptap')).toHaveAttribute('contenteditable', 'true')
  await frame.locator('.editor-scroll .tiptap').click()
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.type(' unlocked')
  await expect(frame.locator('.editor-scroll .tiptap')).toContainText('unlocked')
})
