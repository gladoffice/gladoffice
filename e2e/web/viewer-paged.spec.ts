// SPDX-License-Identifier: Apache-2.0
// The DjVu & XPS viewer in the shell (docs/spec/viewers.md, Fixed-page documents).
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { strToU8, zipSync } from 'fflate'
import { expect, test } from '@playwright/test'
import { dropFile, editor, fallbackFileApis, saveDownload } from './helpers'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

const NS = 'http://schemas.microsoft.com/xps/2005/06'

/** an XPS package of `count` letter pages, each with its number as text and a box */
function xps(count: number): Uint8Array {
  const files: Record<string, Uint8Array> = {
    '_rels/.rels': strToU8(
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="R0" Type="${NS}/fixedrepresentation" Target="/FixedDocSeq.fdseq"/></Relationships>`,
    ),
    'FixedDocSeq.fdseq': strToU8(
      `<FixedDocumentSequence xmlns="${NS}"><DocumentReference Source="Documents/1/FixedDoc.fdoc"/></FixedDocumentSequence>`,
    ),
    'Documents/1/FixedDoc.fdoc': strToU8(
      `<FixedDocument xmlns="${NS}">${Array.from({ length: count }, (_, i) => `<PageContent Source="Pages/${i + 1}.fpage"/>`).join('')}</FixedDocument>`,
    ),
  }
  for (let i = 0; i < count; i++)
    files[`Documents/1/Pages/${i + 1}.fpage`] = strToU8(
      `<FixedPage xmlns="${NS}" Width="816" Height="1056"><Path Data="M 96,96 L 720,96 720,300 96,300 Z" Fill="#FF3366AA"/><Glyphs Fill="#FF000000" FontRenderingEmSize="24" OriginX="96" OriginY="400" UnicodeString="Page ${i + 1}"/></FixedPage>`,
    )
  return zipSync(files)
}

/** a small DjVu file from the decoder's own fixtures, once they exist */
function djvuFixture(): Buffer | null {
  const dir = join(__dirname, '../../packages/djvu/tests/fixtures')
  const name = existsSync(dir) ? readdirSync(dir).find((f) => /\.djvu?$/i.test(f)) : undefined
  return name ? readFileSync(join(dir, name)) : null
}

test('a DjVu file opens and shows its first page', async ({ page }) => {
  const bytes = djvuFixture()
  test.skip(!bytes, 'no DjVu fixture in packages/djvu/tests/fixtures')
  await page.goto('./')
  await dropFile(page, 'scan.djvu', bytes!, 'image/vnd.djvu')
  const root = await editor(page, 'paged')
  await expect(root.locator('.pv-page').first().locator('canvas')).toBeVisible()
  await expect(root.locator('[data-pv-page]')).toHaveValue('1')
})

test('an XPS file opens, turns pages and saves as PDF', async ({ page }, testInfo) => {
  await page.goto('./')
  await dropFile(page, 'report.xps', Buffer.from(xps(3)), 'application/vnd.ms-xpsdocument')
  const root = await editor(page, 'paged')
  await expect(root.locator('.pv-page').first().locator('svg text')).toHaveText('Page 1')
  await expect(root.locator('[data-pv-count]')).toHaveText('/ 3')
  await root.locator('[data-pv-next]').click()
  await expect(root.locator('[data-pv-page]')).toHaveValue('2')
  await root.locator('[data-pv-page]').fill('3')
  await root.locator('[data-pv-page]').press('Enter')
  await expect(root.locator('[data-pv-page]')).toHaveValue('3')
  await expect(root.locator('.pv-page').nth(2).locator('svg text')).toHaveText('Page 3')
  const { bytes, download } = await saveDownload(page, testInfo, 'report.pdf', 'pdf')
  expect(download.suggestedFilename()).toBe('report.pdf')
  expect(bytes.subarray(0, 5).toString()).toBe('%PDF-')
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('report.xps')
})
