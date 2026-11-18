// SPDX-License-Identifier: Apache-2.0
// The Docs PDF's bookmarks (docs/spec/docs-pdf-export.md, Bookmarks).
import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { PDFDict, PDFDocument, PDFHexString, PDFName, type PDFRef } from 'pdf-lib'
import { dropFile, editor, fallbackFileApis } from './helpers'

test('Export PDF writes bookmarks from the headings', async ({ page }) => {
  test.setTimeout(180_000)
  await fallbackFileApis(page)
  await page.goto('/')
  const md =
    '# Report\n\nIntro text.\n\n## Method\n\nHow.\n\n### Detail\n\nMore.\n\n# Results\n\nDone.\n'
  await dropFile(page, 'Report.md', Buffer.from(md), 'text/markdown')
  const frame = await editor(page, 'docs')
  await expect(frame.locator('.tiptap h1').first()).toHaveText('Report')
  const next = page.waitForEvent('download', { timeout: 150_000 })
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: 'Export PDF', exact: true }).click()
  const pdf = await PDFDocument.load(await readFile((await (await next).path())!))
  const titles = (first: PDFRef | undefined, depth = 0): string[] => {
    const out: string[] = []
    for (let ref = first; ref;) {
      const item = pdf.context.lookup(ref, PDFDict)
      const title = (item.lookup(PDFName.of('Title')) as PDFHexString).decodeText()
      out.push(`${'  '.repeat(depth)}${title}`)
      out.push(...titles(item.get(PDFName.of('First')) as PDFRef | undefined, depth + 1))
      ref = item.get(PDFName.of('Next')) as PDFRef | undefined
    }
    return out
  }
  const outlines = pdf.catalog.lookup(PDFName.of('Outlines'), PDFDict)
  expect(titles(outlines.get(PDFName.of('First')) as PDFRef)).toEqual([
    'Report',
    '  Method',
    '    Detail',
    'Results',
  ])
})
