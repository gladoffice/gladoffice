// SPDX-License-Identifier: Apache-2.0
// Adapted from the imported PDF editor browser suite (cb677b18).
import { expect, test } from '@playwright/test'
import { readFileSync, writeFileSync } from 'node:fs'
import {
  extractPageText,
  pageTextObjectFonts,
  readLetters,
} from '../../apps/pdf/src/engine/pdfium/text'
import { buildClassicPdf, streamBody } from '../../apps/pdf/tests/engine/text/pdfFixtures'
import { fallbackFileApis } from './helpers'
import { caretKey } from './helpers/keyboard'
import { renderedOverGreen } from './pdf-acceptance-helpers'
import {
  dragPdf,
  inspectPdf,
  openPdf,
  pageCoordinates,
  saveAndReopenPdf,
  subsetPdf,
  chromiumPdf,
  paragraphsPdf,
  independentlyReadPdfText,
} from './pdf-helpers'

// The ribbon shows every group at this width; narrower, groups fold into menus.
test.use({ viewport: { width: 1920, height: 1080 } })

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

test('pdf edits existing text in place and saves', async ({ page }, info) => {
  const frame = await openPdf(page, subsetPdf)
  await frame.getByTestId('tab-edit').click()
  const run = frame.locator('[data-testid^="pdf-editor-run-"]').first()
  await expect(run).toContainText('quick brown fox')
  await run.click()
  await page.keyboard.press(caretKey('End'))
  await page.keyboard.type(' the fox')
  await page.keyboard.press('Escape')
  await expect(page.locator('.tab[aria-selected="true"]')).toHaveClass(/dirty/)
  const saved = await saveAndReopenPdf(page, info, 'edited-subset.pdf')
  expect(saved.bytes.length).toBeLessThan(readFileSync(subsetPdf).length * 1.3)
  await inspectPdf(saved.bytes, (doc) => {
    expect(extractPageText(doc, 0)).toContain('the fox')
    const fonts = pageTextObjectFonts(doc, 0)
    expect(fonts.length).toBeGreaterThan(0)
    for (const font of fonts) {
      expect(font.baseFont).toMatch(/DejaVuSans|LiberationSerif/)
      expect(font.embedded).toBe(true)
    }
  })
  await saved.frame.getByTestId('tab-edit').click()
  await expect(saved.frame.locator('[data-testid^="pdf-editor-run-"]').first()).toContainText(
    'the fox',
  )
})

// docs/spec/editors/pdf.md, What an edit keeps of its page
test('pdf keeps two spot colours of a page apart after a text edit and a save', async ({
  page,
}, info) => {
  const ink = (name: string, cmyk: string) =>
    `[/Separation /${name} /DeviceCMYK << /FunctionType 2 /Domain [0 1] /C0 [0 0 0 0] /C1 [${cmyk}] /N 1 >>]`
  const original = buildClassicPdf(
    [
      { num: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' },
      { num: 2, body: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>' },
      {
        num: 3,
        body: `<< /Type /Page /Parent 2 0 R /Contents 4 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> /ColorSpace << /Red ${ink('InkRed', '0 1 1 0')} /Green ${ink('InkGreen', '1 0 1 0')} >> >> >>`,
      },
      {
        num: 4,
        body: streamBody(
          '',
          '/Red cs 1 scn 72 400 100 100 re f /Green cs 1 scn 272 400 100 100 re f 0 g BT /F1 24 Tf 72 700 Td (Hello) Tj ET',
        ),
      },
      { num: 5, body: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>' },
    ],
    1,
  )
  const colours = async (bytes: Uint8Array) => {
    const at = await renderedOverGreen(bytes)
    return { red: at(122, 450), green: at(322, 450) }
  }
  const before = await colours(original)
  expect(before.red).not.toEqual(before.green)
  const path = info.outputPath('spot-colours.pdf')
  writeFileSync(path, original)
  const frame = await openPdf(page, path)
  await frame.getByTestId('tab-edit').click()
  const run = frame.getByTestId('edit-overlay-0').locator('[data-testid^="pdf-editor-run-"]')
  await expect(run).toHaveText('Hello')
  await run.click()
  await page.keyboard.press(caretKey('End'))
  await page.keyboard.type(' world')
  await expect(run).toHaveText('Hello world')
  await page.keyboard.press('Escape')
  await expect(page.locator('.tab[aria-selected="true"]')).toHaveClass(/dirty/)
  const saved = await saveAndReopenPdf(page, info, 'spot-colours-edited.pdf')
  await inspectPdf(saved.bytes, (doc) => expect(extractPageText(doc, 0)).toContain('Hello world'))
  expect(await colours(saved.bytes)).toEqual(before)
})

/** A PDF of `count` pages, each with the word Hello. */
function helloPages(path: string, count: number): string {
  const pages = Array.from({ length: count }, (_, i) => i + 10)
  writeFileSync(
    path,
    buildClassicPdf(
      [
        { num: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' },
        {
          num: 2,
          body: `<< /Type /Pages /Kids [${pages.map((n) => `${n} 0 R`).join(' ')}] /Count ${count} /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> >>`,
        },
        { num: 3, body: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>' },
        { num: 4, body: streamBody('', 'BT /F1 24 Tf 72 700 Td (Hello) Tj ET') },
        ...pages.map((num) => ({ num, body: '<< /Type /Page /Parent 2 0 R /Contents 4 0 R >>' })),
      ],
      1,
    ),
  )
  return path
}

// docs/spec/pdf-reading-ui.md: the page being typed on keeps its frame
test('typing far down a long PDF goes on after Ctrl and the wheel change the zoom', async ({
  page,
}, info) => {
  const frame = await openPdf(page, helloPages(info.outputPath('long.pdf'), 40))
  await frame.getByTestId('tab-edit').click()
  await frame.getByTestId('page-input').fill('30')
  await frame.getByTestId('page-input').press('Enter')
  const run = frame.getByTestId('edit-overlay-29').locator('[data-testid^="pdf-editor-run-"]')
  await run.click()
  await page.keyboard.press(caretKey('End'))
  await page.keyboard.type(' one')
  await expect(run).toHaveText('Hello one')
  const width = async () => (await frame.getByTestId('page-29').boundingBox())!.width
  const before = await width()
  await page.keyboard.down('Control')
  for (let i = 0; i < 4; i++) await page.mouse.wheel(0, 100)
  await page.keyboard.up('Control')
  await expect.poll(width).toBeLessThan(before * 0.8)
  await expect(run).toBeFocused()
  await page.keyboard.type(' two')
  await expect(run).toHaveText('Hello one two')
})

// docs/spec/pdf-reading-ui.md, Edit-mode keys and text commands
test('a word an input method still composes is kept when its page scrolls away', async ({
  page,
  browserName,
}, info) => {
  test.skip(browserName !== 'chromium', "Chrome's protocol composes the word")
  const frame = await openPdf(page, helloPages(info.outputPath('pages.pdf'), 6))
  await frame.getByTestId('tab-edit').click()
  const run = frame.getByTestId('edit-overlay-0').locator('[data-testid^="pdf-editor-run-"]')
  await run.click()
  await page.keyboard.press(caretKey('End'))
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Input.imeSetComposition', { text: 'xyz', selectionStart: 3, selectionEnd: 3 })
  await expect(run).toHaveText('Helloxyz')
  const stage = frame.getByTestId('page-stage')
  await stage.evaluate((el) => el.scrollTo(0, el.scrollHeight))
  await expect(frame.getByTestId('edit-overlay-1')).toHaveCount(0)
  const saved = await saveAndReopenPdf(page, info, 'composed.pdf')
  await inspectPdf(saved.bytes, (doc) => expect(extractPageText(doc, 0)).toContain('Helloxyz'))
})

// docs/spec/fonts.md, PDF editor: the shared picker, and a subset of the GladOffice face.
test('pdf font picker sets a GladOffice font and embeds a subset of it', async ({ page }, info) => {
  const frame = await openPdf(page, subsetPdf)
  await frame.getByTestId('tab-edit').click()
  const run = frame.locator('[data-testid^="pdf-editor-run-"]').first()
  await expect(run).toContainText('quick brown fox')
  await run.click()
  if ((await frame.getByTestId('tab-edit').getAttribute('aria-selected')) !== 'true')
    await frame.getByTestId('tab-edit').click()
  await frame.getByTestId('font-family').click()
  const picker = frame.getByTestId('font-picker')
  // checked after a search: without one the device's fonts come first and, where many are
  // installed (Windows), push the GladOffice group below the rows the list renders
  await picker.getByRole('combobox', { name: 'Font family' }).fill('Inter')
  await expect(picker.locator('[data-font-group="gladoffice"]')).toBeVisible()
  await picker.locator('[data-font-family="Inter"]').click()
  await expect(picker).toHaveCount(0)
  await expect(frame.getByTestId('busy')).toHaveCount(0)
  await expect(frame.getByTestId('font-family')).toContainText('Inter')
  const saved = await saveAndReopenPdf(page, info, 'gladoffice-font.pdf')
  await inspectPdf(saved.bytes, (doc) => {
    expect(extractPageText(doc, 0)).toContain('quick brown fox')
    const fonts = pageTextObjectFonts(doc, 0).filter((font) => /Inter/.test(font.baseFont))
    expect(fonts.length).toBeGreaterThan(0)
    for (const font of fonts) expect(font.embedded).toBe(true)
  })
})

test('redaction removes content', async ({ page }, info) => {
  const frame = await openPdf(page)
  const at = await pageCoordinates(frame)
  await frame.getByTestId('tab-protect').click()
  await frame.getByTestId('protect-redact-text').click()
  await dragPdf(page, at, [70, 747], [170, 747])
  await expect(frame.locator('[data-testid^="annot-0-"][data-subtype="28"]')).toHaveCount(1)
  await frame.getByTestId('protect-redact-area').click()
  await dragPdf(page, at, [300, 650], [500, 600])
  await expect(frame.locator('[data-testid^="annot-0-"][data-subtype="28"]')).toHaveCount(2)
  await frame.getByTestId('protect-apply-redactions').click()
  await frame.getByTestId('apply-redactions-submit').click()
  await expect(frame.locator('[data-testid^="annot-0-"][data-subtype="28"]')).toHaveCount(0)
  const saved = await saveAndReopenPdf(page, info, 'redacted.pdf')
  await inspectPdf(saved.bytes, (doc) => {
    expect(extractPageText(doc, 0)).not.toContain('Sample')
    expect(extractPageText(doc, 1)).toContain('Sample page 2')
  })
  await saved.frame.getByTestId('home-find').click()
  await saved.frame.getByTestId('find-input').fill('Sample')
  await expect(saved.frame.getByTestId('find-count')).toContainText('1 of 1')
})

// docs/spec/pdf-reading-ui.md: Wrap is off, and the joined lines are broken again all the same.
test('pdf words replaced across a line end stay in the paragraph', async ({ page }, info) => {
  const frame = await openPdf(page, paragraphsPdf)
  await frame.getByTestId('tab-edit').click()
  const run = frame.locator('[data-testid^="pdf-editor-run-"]', { hasText: 'The board' }).first()
  await run.click({ position: { x: 4, y: 4 } })
  const lines = run.locator('[data-pdf-editor-line]')
  await expect(lines).toHaveCount(3)
  await run.evaluate((el) => {
    const place = (text: string, end: boolean): [Node, number] => {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const at = node.textContent!.indexOf(text)
        if (at >= 0) return [node, end ? at + text.length : at]
      }
      throw new Error(`"${text}" not found`)
    }
    getSelection()!.setBaseAndExtent(...place('members', false), ...place('agreed', true))
  })
  await page.keyboard.type('chair and all others agreed')
  // the words with no room run on into the last line, which has room for them
  await expect(lines).toHaveCount(3)
  await page.keyboard.type(' again')
  await page.keyboard.press('Escape')
  const saved = await saveAndReopenPdf(page, info, 'joined-lines.pdf')
  expect((await independentlyReadPdfText(saved.bytes)).replace(/\s+/g, ' ')).toContain(
    'the chair and all others agreed again to increase spending',
  )
  await inspectPdf(saved.bytes, (doc) => {
    const right = Math.max(...readLetters(doc, 0).map((letter) => letter.box?.right ?? 0))
    expect(right).toBeLessThan(doc.pageInfo(0).width)
  })
})

test('pdf selection replaces a word without substituting its font', async ({ page }, info) => {
  const frame = await openPdf(page, chromiumPdf)
  await frame.getByTestId('tab-edit').click()
  const run = frame.locator('[data-testid^="pdf-editor-run-"]', { hasText: 'We propose' }).first()
  await run.click({ position: { x: 4, y: 4 } })
  const word = await run.evaluate((el) => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const at = node.textContent!.indexOf('complete')
      if (at < 0) continue
      const range = document.createRange()
      range.setStart(node, at + 2)
      range.setEnd(node, at + 3)
      const box = range.getBoundingClientRect()
      const parent = el.getBoundingClientRect()
      return { x: box.left + box.width / 2 - parent.left, y: box.top + box.height / 2 - parent.top }
    }
    throw new Error('Fixture word not found')
  })
  await run.dblclick({ position: word })
  // Chromium on Windows double-click also selects the space after the word, as Windows text
  // fields do; the replacement then brings its own
  const selected = () => run.evaluate(() => getSelection()!.toString())
  await expect.poll(async () => (await selected()).trimEnd()).toBe('complete')
  const replacement = (await selected()).endsWith(' ') ? 'whole ' : 'whole'
  const selectionBackground = await run.evaluate(
    (el) =>
      getComputedStyle(el.querySelector('[data-pdf-editor-token]') ?? el, '::selection')
        .backgroundColor,
  )
  expect(selectionBackground).not.toMatch(/^(rgba\(0, 0, 0, 0\)|transparent)$/)
  await page.keyboard.type(replacement, { delay: 30 })
  await page.keyboard.press('Escape')
  const saved = await saveAndReopenPdf(page, info, 'replaced-word.pdf')
  // Use the portable independent reader in place of the original Poppler CLI.
  expect(await independentlyReadPdfText(saved.bytes)).toContain(
    'We propose a whole identity refresh',
  )
  await inspectPdf(saved.bytes, (doc) => {
    for (const font of pageTextObjectFonts(doc, 0))
      expect(font.baseFont).not.toMatch(/Times|Helvetica/)
  })
})
