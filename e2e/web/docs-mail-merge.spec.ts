// SPDX-License-Identifier: Apache-2.0
// Docs › File › Mail merge… (docs/spec/cli-merge.md, In Docs). Chromium.
import { expect, test } from '@playwright/test'
import { strToU8, zipSync } from 'fflate'
import { dropFile, editor, fallbackFileApis } from './helpers'

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
const OFFICE = 'http://schemas.openxmlformats.org'

const letter = () =>
  Buffer.from(
    zipSync({
      '[Content_Types].xml': strToU8(
        `<Types xmlns="${OFFICE}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="${DOCX}.main+xml"/></Types>`,
      ),
      '_rels/.rels': strToU8(
        `<Relationships xmlns="${OFFICE}/package/2006/relationships"><Relationship Id="rId1" Type="${OFFICE}/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`,
      ),
      'word/document.xml': strToU8(
        `<w:document xmlns:w="${OFFICE}/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t xml:space="preserve">Dear </w:t></w:r><w:fldSimple w:instr=" MERGEFIELD Name \\* Upper "><w:r><w:t>«Name»</w:t></w:r></w:fldSimple><w:r><w:t xml:space="preserve"> of {{Town}}</w:t></w:r></w:p><w:sectPr><w:pgSz w:w="11906" w:h="16838"/></w:sectPr></w:body></w:document>`,
      ),
    }),
  )

test('a pasted table fills a letter, and One document opens the copies in a tab', async ({
  page,
}) => {
  await fallbackFileApis(page)
  await page.goto('/')
  await dropFile(page, 'Letter.docx', letter(), DOCX)
  const frame = await editor(page, 'docs')
  const dialog = frame.locator('dialog.docs-mail-merge')
  await expect(async () => {
    // a slow click can open the dialog and still time out; its backdrop then covers the menu
    if (await dialog.isVisible()) return
    await frame.locator('.gladoffice-file-menu-trigger').click({ timeout: 5000 })
    await frame.getByRole('menuitem', { name: /^Mail merge…/ }).click({ timeout: 5000 })
  }).toPass({ timeout: 60_000 })

  const table = dialog.locator('[data-mail-merge-table]')
  // the document has been read once its fields are the example
  await expect(table).toHaveAttribute('placeholder', 'Name\tTown', { timeout: 30_000 })
  await table.fill('Name\tTown\nAda\tRome\nBo\tOslo')
  const letterOf = dialog.frameLocator('iframe').locator('body')
  await expect(letterOf).toContainText('Dear ADA of Rome')
  await dialog.getByRole('button', { name: 'Next record' }).click()
  await expect(letterOf).toContainText('Dear BO of Oslo')

  await dialog.locator('[data-mail-merge-one]').click()
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('Letter-merged', {
    timeout: 60_000,
  })
  const merged = (await editor(page, 'docs')).locator('.ProseMirror').first()
  await expect(merged).toContainText('Dear ADA of Rome')
  await expect(merged).toContainText('Dear BO of Oslo')
})
