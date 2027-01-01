// SPDX-License-Identifier: Apache-2.0
// Text columns on the canvas stand as in print: every word on the same page, at the same place
// (docs/spec/docs-columns.md, Canvas).
import { expect, test, type Page } from '@playwright/test'
import { buildDocx } from '../../packages/docx-engine/tests/helpers/build-docx'
import { openRibbonTab } from './docs-ribbon-helpers'
import { dropFile, editor, fallbackFileApis } from './helpers'

test.slow()

let words = 0
/** words that each stand once in the document */
const text = (count: number) =>
  Array.from({ length: count }, () => `w${++words}${'abcdefg'.slice(0, words % 7)}`).join(' ')
const para = (count: number, pPr = '', rPr = '') =>
  `<w:p><w:pPr>${pPr}<w:spacing w:before="160" w:after="120"/></w:pPr>` +
  `<w:r>${rPr && `<w:rPr>${rPr}</w:rPr>`}<w:t>${text(count)}</w:t></w:r></w:p>`
const paras = (sizes: number[], pPr = '', rPr = '') =>
  sizes.map((size) => para(size, pPr, rPr)).join('')
const sectPr = (cols: string, type = '') =>
  `<w:sectPr>${type}<w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" ` +
  `w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/>${cols}</w:sectPr>`
const section = (body: string, cols: string, type = '') =>
  `${body}<w:p><w:pPr>${sectPr(cols, type)}</w:pPr></w:p>`
const CONTINUOUS = '<w:type w:val="continuous"/>'
const TWO = '<w:cols w:num="2" w:space="720"/>'
const uneven = (first: number, second: number) =>
  `<w:cols w:num="2" w:space="720" w:equalWidth="0"><w:col w:w="${first}" w:space="720"/><w:col w:w="${second}"/></w:cols>`
const LONG = [90, 130, 210, 95, 160, 240, 120, 180]
/** one page: with a cut on each of several pages, columns of two widths do not settle */
const SHORT = [70, 50, 80, 60, 50]
const row = (n: number) =>
  `<w:tr>${`<w:tc><w:tcPr><w:tcW w:w="2000" w:type="dxa"/></w:tcPr><w:p><w:r><w:t>${'x'.repeat(n)}</w:t></w:r></w:p></w:tc>`.repeat(2)}</w:tr>`
const TABLE = `<w:tbl><w:tblPr><w:tblW w:w="4000" w:type="dxa"/></w:tblPr><w:tblGrid><w:gridCol w:w="2000"/><w:gridCol w:w="2000"/></w:tblGrid>${[3, 4, 5, 6].map(row).join('')}</w:tbl>`

/** body, and how many times at least a paragraph is cut */
const CASES: Record<string, () => [body: string, cuts: number]> = {
  'two columns over two pages': () => [section(paras([...LONG, ...LONG]), TWO), 2],
  'a paragraph longer than a column': () => [
    section(paras([60, 1500, 80]), '<w:cols w:num="3" w:space="360"/>'),
    3,
  ],
  'right-to-left columns': () => [section(paras([...LONG, ...LONG]), `${TWO}<w:bidi/>`), 2],
  'a wide column before a narrow one': () => [section(paras(SHORT), uneven(5600, 2706)), 1],
  'a narrow column before a wide one': () => [section(paras(SHORT), uneven(2706, 5600)), 1],
  'right-to-left text in columns of two widths': () => [
    section(paras(SHORT, '<w:bidi/>', '<w:rtl/>'), `${uneven(5600, 2706)}<w:bidi/>`),
    1,
  ],
  'balanced columns above and below text over the whole width': () => [
    section(paras([40]), '<w:cols w:space="720"/>') +
      section(paras([150, 190, 110]), TWO, CONTINUOUS) +
      section(paras([60]), '<w:cols w:space="720"/>', CONTINUOUS),
    1,
  ],
  'kept lines, a table and a column break': () => [
    section(
      paras(LONG.slice(0, 3)) +
        TABLE +
        paras([170, 150], '<w:keepLines/>') +
        `<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>${text(8)}</w:t></w:r><w:r><w:br w:type="column"/><w:t>${text(120)}</w:t></w:r></w:p>` +
        paras(LONG),
      TWO,
    ),
    1,
  ],
}

/** the place of each word: its page, and the distance from that paper's left and top edge */
const onCanvas = (root: Element) => {
  const paper = root.getBoundingClientRect()
  const tops = [paper.top]
  for (const gap of root.querySelectorAll('.page-gap')) {
    const band = getComputedStyle(gap, '::before')
    tops.push(gap.getBoundingClientRect().bottom - parseFloat(band.bottom))
  }
  const out: Record<string, number[]> = {}
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode())
    for (const { 0: word, index } of node.nodeValue!.matchAll(/w\d+/g)) {
      const range = document.createRange()
      range.setStart(node, index)
      range.setEnd(node, index + word.length)
      const r = range.getBoundingClientRect()
      const page = tops.filter((top) => r.top >= top - 1).length - 1
      out[word] = [page, Math.round(r.left - paper.left), Math.round(r.top - tops[page]!)]
    }
  return out
}
const inPrint = (body: Element) => {
  const out: Record<string, number[]> = {}
  body.querySelectorAll('.pagination-preview .pv-page').forEach((sheet, page) => {
    const paper = sheet.getBoundingClientRect()
    const scale = paper.width / (sheet as HTMLElement).offsetWidth
    for (const clip of sheet.querySelectorAll('.pv-clip')) {
      const seen = clip.getBoundingClientRect()
      const walker = document.createTreeWalker(clip, NodeFilter.SHOW_TEXT)
      for (let node = walker.nextNode(); node; node = walker.nextNode())
        for (const { 0: word, index } of node.nodeValue!.matchAll(/w\d+/g)) {
          const range = document.createRange()
          range.setStart(node, index)
          range.setEnd(node, index + word.length)
          const r = range.getBoundingClientRect()
          const middle = (r.top + r.bottom) / 2
          if (middle < seen.top || middle > seen.bottom) continue
          out[word] = [
            page,
            Math.round((r.left - paper.left) / scale),
            Math.round((r.top - paper.top) / scale),
          ]
        }
    }
  })
  return out
}

async function open(page: Page, bodyXml: string) {
  await fallbackFileApis(page)
  await page.goto('/')
  const bytes = await buildDocx({ bodyXml })
  await dropFile(
    page,
    'Columns.docx',
    Buffer.from(bytes),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  )
  const docs = await editor(page, 'docs')
  return { docs, canvas: docs.locator('.editor-scroll .tiptap').first() }
}

for (const order of ['left-to-right', 'right-to-left'])
  test(`caret, typing, selection and tracked changes work across the cut of ${order} columns`, async ({
    page,
  }) => {
    words = 0
    const cols = order === 'left-to-right' ? TWO : `${TWO}<w:bidi/>`
    const { docs, canvas } = await open(page, section(paras([330, 330, 60]), cols))
    const tail = canvas.locator('.page-gap-tail').first()
    await expect(tail).toBeVisible()
    /** the caret: in which part of the paragraph, and how far from that part's left edge */
    const caret = () =>
      canvas.evaluate((el) => {
        const { focusNode, focusOffset } = el.ownerDocument.getSelection()!
        const range = document.createRange()
        range.setStart(focusNode!, focusOffset)
        const r = range.getClientRects()[0]!
        const rest = el.querySelector('.page-gap-tail')!
        const line = document.createRange()
        const p = rest.closest('p')!
        line.selectNodeContents(
          focusNode!.parentElement!.closest('.page-gap-tail') ?? p.firstChild!,
        )
        const box = line.getBoundingClientRect()
        const first = Math.round((r.top - box.top) / r.height)
        const last = Math.round((box.bottom - r.bottom) / r.height)
        const part = rest.contains(focusNode) ? 'rest' : 'begin'
        return { part, x: Math.round(r.left - box.left), line: part === 'rest' ? first : last }
      })
    await tail.click({ position: { x: 90, y: 8 } })
    const start = await caret()
    expect(start).toMatchObject({ part: 'rest', line: 0 })
    await page.keyboard.press('ArrowUp')
    const above = await caret()
    expect(above).toMatchObject({ part: 'begin', line: 0 })
    expect(Math.abs(above.x - start.x)).toBeLessThan(12)
    await page.keyboard.press('ArrowDown')
    const again = await caret()
    expect(again).toMatchObject({ part: 'rest', line: 0 })
    expect(Math.abs(again.x - start.x)).toBeLessThan(12)

    // selected from one part into the other, as one piece of text
    await page.keyboard.press('Shift+ArrowUp')
    const chosen = await canvas.evaluate((el) => el.ownerDocument.getSelection()!.toString())
    expect(chosen.length).toBeGreaterThan(20)
    expect(await tail.evaluate((el, s) => el.textContent!.includes(s), chosen)).toBe(false)

    await openRibbonTab(docs, 'review')
    await docs.getByRole('button', { name: 'Track Changes', exact: true }).click()
    await tail.click({ position: { x: 90, y: 8 } })
    await page.keyboard.insertText(' TYPED ')
    await expect(canvas.locator('.doc-ins .page-gap-tail')).toContainText('TYPED')
    await expect(canvas.locator('p', { hasText: 'TYPED' })).toHaveCount(1)
    await page.keyboard.press('ControlOrMeta+z')
    await expect(canvas).not.toContainText('TYPED')

    // the words found stand marked where they are drawn
    const word = (await tail.textContent())!.match(/w\d+/)![0]
    await page.keyboard.press('ControlOrMeta+f')
    await docs.locator('.find-panel').getByRole('textbox', { name: 'Find', exact: true }).fill(word)
    await expect(docs.locator('.find-count')).toHaveText('1/1')
    await expect(canvas.locator('.search-hit.page-gap-tail')).toHaveText(word)
  })

for (const [name, make] of Object.entries(CASES))
  test(`the canvas has every word where print has it: ${name}`, async ({ page }) => {
    words = 0
    const [body, cuts] = make()
    const { docs, canvas } = await open(page, body)
    await expect.poll(() => canvas.locator('.page-gap-tail').count()).toBeGreaterThanOrEqual(cuts)
    let shown = await canvas.evaluate(onCanvas)
    await expect
      .poll(async () => {
        const before = JSON.stringify(shown)
        const pending = await docs.locator('.editor-scroll[data-layout-pending]').count()
        shown = await canvas.evaluate(onCanvas)
        return !pending && before === JSON.stringify(shown)
      })
      .toBe(true)
    expect(Object.keys(shown)).toHaveLength(words)
    await canvas.press('ControlOrMeta+p')
    await expect(docs.locator('.pv-page').first()).toBeAttached()
    const off = async () => {
      const printed = await docs.locator('body').first().evaluate(inPrint)
      return Object.entries(shown).flatMap(([word, [page, x, y]]) => {
        const at = printed[word]
        const same =
          at && at[0] === page && Math.abs(at[1]! - x!) <= 2 && Math.abs(at[2]! - y!) <= 2
        return same ? [] : [`${word}: canvas ${[page, x, y]}, print ${at}`]
      })
    }
    await expect.poll(off).toEqual([])
  })
