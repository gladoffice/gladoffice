// SPDX-License-Identifier: Apache-2.0
// docs/spec/fonts.md, The math font: Docs declares STIX Two Math, from our own font
// origin (the font site with GLADOFFICE_TEST_FONTS_URL, else the main site's fonts/), only
// for a document with an equation, and a piecewise brace grows to its rows in it.
import { expect, test, type FrameLocator } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { buildDocx } from '../../packages/docx-engine/tests/helpers/build-docx'
import { dropFile, editor, fallbackFileApis, repoRoot } from './helpers'

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
const fontSite = process.env.GLADOFFICE_TEST_FONTS_URL

/** The src URLs of the STIX Two Math faces the editor's document declares. */
const mathFaces = (frame: FrameLocator) =>
  frame.locator('body').evaluate(() =>
    Array.from(document.styleSheets).flatMap((sheet) =>
      Array.from(sheet.cssRules)
        .filter(
          (rule): rule is CSSFontFaceRule =>
            rule instanceof CSSFontFaceRule &&
            rule.style.getPropertyValue('font-family').replace(/["']/g, '') === 'STIX Two Math',
        )
        .map(
          (rule) =>
            new URL(
              /url\("?([^")]+)/.exec(rule.style.getPropertyValue('src'))![1]!,
              document.baseURI,
            ).href,
        ),
    ),
  )

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

test('a piecewise brace grows to its rows in the math font', async ({ page, baseURL }) => {
  const name = '16-equations.docx'
  await dropFile(page, name, await readFile(resolve(repoRoot, 'fixtures/docs', name)), DOCX)
  const frame = await editor(page, 'docs')
  const doc = frame.locator('.editor-scroll .tiptap')
  await expect(doc).toContainText('Quadratic formula')

  // declared once, from our own font origin
  await expect.poll(() => mathFaces(frame)).toHaveLength(1)
  const [src] = await mathFaces(frame)
  const origin = fontSite ? new URL(fontSite, baseURL).href : new URL('fonts/', baseURL).href
  expect(src).toBe(`${origin}stixtwomath/094191335def3f04.woff2`)

  // f(x) = { x, x ≥ 0 / −x, x < 0: the brace spans both rows (at text size it is one line)
  await frame.locator('body').evaluate(() => document.fonts.load('16px "STIX Two Math"', '{'))
  const brace = await doc.evaluate((root) => {
    const mo = Array.from(root.querySelectorAll('mo')).find(
      (element) => element.textContent?.trim() === '{' && element.nextElementSibling,
    )
    const rows = mo?.parentElement?.querySelector('mtable')
    if (!mo || !rows) return null
    return {
      brace: mo.getBoundingClientRect().height,
      rows: rows.getBoundingClientRect().height,
      size: parseFloat(getComputedStyle(mo).fontSize),
    }
  })
  expect(brace).not.toBeNull()
  expect(brace!.brace).toBeGreaterThan(1.6 * brace!.size)
  expect(brace!.brace).toBeGreaterThanOrEqual(0.85 * brace!.rows)
})

test('a document without an equation never declares the math font', async ({ page }) => {
  const requested: string[] = []
  page.on('request', (request) => {
    if (request.url().includes('/stixtwomath/')) requested.push(request.url())
  })
  const bytes = await buildDocx({ bodyXml: '<w:p><w:r><w:t>Plain words only</w:t></w:r></w:p>' })
  await dropFile(page, 'Plain.docx', Buffer.from(bytes), DOCX)
  const frame = await editor(page, 'docs')
  await expect(frame.locator('.editor-scroll .tiptap')).toContainText('Plain words only')
  await page.waitForTimeout(500)
  expect(await mathFaces(frame)).toEqual([])
  expect(requested).toEqual([])
})
