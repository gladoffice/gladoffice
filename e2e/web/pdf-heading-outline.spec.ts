// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test'
import { writeFile } from 'node:fs/promises'
import { headingFixture } from '../../apps/pdf/tests/engine/helpers/headingFixture'
import { readBookmarks } from '../../apps/pdf/src/engine/pdfium/bookmarks'
import { fallbackFileApis, saveDownload } from './helpers'
import { inspectPdf, openPdf } from './pdf-helpers'

test('PDF generated heading navigation is nested, rejects running headers and leaves saved bookmarks and bytes intact', async ({
  page,
}, info) => {
  const source = await headingFixture()
  const path = info.outputPath('headings-source.pdf')
  await writeFile(path, source)
  await fallbackFileApis(page)
  await page.goto('/')
  const frame = await openPdf(page, path)
  await frame.getByTestId('panel-bookmarks').click()
  const outline = frame.getByTestId('heading-outline')
  await expect(outline).toBeVisible()
  await expect(outline.getByRole('button', { name: 'Section 2', exact: true })).toBeVisible()
  await expect(outline.getByText('Repeated publication')).toHaveCount(0)
  await outline.getByRole('button', { name: 'Section 2', exact: true }).click()
  await expect(frame.getByTestId('page-input')).toHaveValue('2')
  const stage = frame.getByTestId('page-stage')
  expect(await stage.evaluate((element) => element.scrollTop)).toBeGreaterThan(0)
  await expect(page.locator('.tab.is-dirty')).toHaveCount(0)
  const saved = await saveDownload(page, info, 'headings-saved.pdf')
  expect(saved.bytes).toEqual(Buffer.from(source))
  expect(await inspectPdf(saved.bytes, (doc) => readBookmarks(doc))).toEqual([])
})
