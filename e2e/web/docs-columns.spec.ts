// SPDX-License-Identifier: Apache-2.0
// Text columns on the canvas stand as in print: every word on the same page, at the same place
// (docs/spec/docs-columns.md, Canvas).
import { expect, test, type Locator, type Page } from '@playwright/test'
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
const ONE = '<w:cols w:space="720"/>'
/** with 24 pt before each paragraph and 9 after it */
const spaced = (body: string) =>
  body.replaceAll('w:before="160" w:after="120"', 'w:before="480" w:after="180"')
const TWO = '<w:cols w:num="2" w:space="720"/>'
const uneven = (first: number, second: number) =>
  `<w:cols w:num="2" w:space="720" w:equalWidth="0"><w:col w:w="${first}" w:space="720"/><w:col w:w="${second}"/></w:cols>`
const LONG = [90, 130, 210, 95, 160, 240, 120, 180]
/** one page: with a cut on each of several pages, columns of two widths do not settle */
const SHORT = [70, 50, 80, 60, 50]
const row = (n: number) =>
  `<w:tr>${`<w:tc><w:tcPr><w:tcW w:w="2000" w:type="dxa"/></w:tcPr><w:p><w:r><w:t>${'x'.repeat(n)}</w:t></w:r></w:p></w:tc>`.repeat(2)}</w:tr>`
const TABLE = `<w:tbl><w:tblPr><w:tblW w:w="4000" w:type="dxa"/></w:tblPr><w:tblGrid><w:gridCol w:w="2000"/><w:gridCol w:w="2000"/></w:tblGrid>${[3, 4, 5, 6].map(row).join('')}</w:tbl>`

const DOT =
  '<wp:docPr id="1" name="Dot"/><a:graphic>' +
  '<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr>' +
  '<pic:cNvPr id="1" name="dot.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rId10"/>' +
  '<a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/>' +
  '<a:ext cx="952500" cy="114300"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>' +
  '</pic:pic></a:graphicData></a:graphic>'
const PICTURE =
  '<w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="952500" cy="114300"/>' +
  `${DOT}</wp:inline></w:drawing>`
/** 200 by 200 px at the left margin, the text beside it */
const BESIDE =
  '<w:drawing><wp:anchor distT="0" distB="0" distL="114300" distR="114300" simplePos="0" ' +
  'relativeHeight="1" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/>' +
  '<wp:positionH relativeFrom="column"><wp:align>left</wp:align></wp:positionH>' +
  '<wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV>' +
  '<wp:extent cx="1905000" cy="1905000"/><wp:effectExtent l="0" t="0" r="0" b="0"/>' +
  `<wp:wrapSquare wrapText="bothSides"/>${DOT}</wp:anchor></w:drawing>`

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
  'right-to-left text in left-to-right columns, the first narrow': () => [
    section(paras(SHORT, '<w:bidi/>', '<w:rtl/>'), uneven(2706, 5600)),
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
        `<w:p><w:r><w:t>${text(8)}</w:t><w:br w:type="column"/><w:t>${text(120)}</w:t></w:r></w:p>` +
        paras(LONG),
      TWO,
    ),
    1,
  ],
  'kept paragraphs with space before and after, in one column': () => [
    spaced(section(paras(Array<number>(16).fill(60), '<w:keepLines/>'), ONE)),
    0,
  ],
  'spaced paragraphs in sections that begin a page': () => [
    spaced(
      section(paras([60, 40]), ONE) + section(paras([50, 70]), ONE) + section(paras([30, 50]), ONE),
    ),
    0,
  ],
  'a paragraph that begins a page behind a picture that hangs below its text': () => [
    section(
      `<w:p><w:r>${BESIDE}<w:t>${text(20)}</w:t></w:r></w:p>` +
        para(90, '<w:pageBreakBefore/>') +
        para(40),
      ONE,
    ),
    0,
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
      const at = [r.left - paper.left, r.top - tops[page]!, r.width].map(Math.round)
      out[word] = [page, ...at]
    }
  return out
}
/** how much higher than A4 each page with one after it is */
const tooHigh = (root: Element) => {
  let top = root.getBoundingClientRect().top
  return [...root.querySelectorAll('.page-gap')].map((gap) => {
    const box = gap.getBoundingClientRect()
    const band = getComputedStyle(gap, '::before')
    const height = box.top + parseFloat(band.top) - top
    top = box.bottom - parseFloat(band.bottom)
    return Math.round(height - (16838 / 1440) * 96)
  })
}
/** the words outside the margins or over another word */
const misplaced = (shown: Record<string, number[]>) => {
  const all = Object.entries(shown)
  return all.filter(
    ([word, [page, x, y, w]]) =>
      x! < 94 ||
      x! + w! > 700 ||
      all.some(
        ([other, [p, left, top, width]]) =>
          other !== word &&
          p === page &&
          Math.abs(top! - y!) < 6 &&
          left! < x! + w! - 1 &&
          x! < left! + width! - 1,
      ),
  )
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

/** How far right of column two the first line in it begins, and the last character of the cut
 *  paragraph. What stays behind a cut stands below column one, and leaves a hole in that line. */
const inColumnTwo = (canvas: Locator) =>
  canvas.evaluate((root: HTMLElement) => {
    const paper = root.getBoundingClientRect()
    const left = 96 + (4153 + 720) / 15
    const scale = paper.width / root.offsetWidth
    const boxes: DOMRect[] = []
    const range = document.createRange()
    const walker = document.createTreeWalker(root.querySelector('p')!)
    for (let node = walker.nextNode(); node; node = walker.nextNode())
      if (node instanceof HTMLImageElement && node.className !== 'ProseMirror-separator')
        boxes.push(node.getBoundingClientRect())
      else if (node instanceof Text)
        for (let i = 0; i < node.length; i++) {
          range.setStart(node, i)
          range.setEnd(node, i + 1)
          const box = range.getBoundingClientRect()
          if (box.width) boxes.push(box)
        }
    const from = (box: DOMRect) => Math.round((box.left - paper.left) / scale - left)
    const there = boxes.filter((box) => from(box) > -20)
    const top = there.reduce((a, b) => (b.bottom < a.bottom ? b : a))
    const line = there.filter((box) => box.top < top.bottom && box.bottom > top.top)
    return { first: Math.min(...line.map(from)), lastIsThere: from(boxes.at(-1)!) >= 0 }
  })
const WHOLE = { first: 0, lastIsThere: true }

test('what is typed in a paragraph cut by a column stands in the columns', async ({ page }) => {
  words = 0
  const cjk = `<w:p><w:r><w:t>${'永'.repeat(1000)}</w:t></w:r></w:p>`
  const { docs, canvas } = await open(page, section(cjk, TWO))
  await expect(canvas.locator('.page-gap-tail').first()).toBeVisible()
  await expect.poll(() => inColumnTwo(canvas)).toEqual(WHOLE)
  const settled = async () => {
    await expect(docs.locator('.editor-scroll[data-layout-pending]')).toHaveCount(0)
    return inColumnTwo(canvas)
  }
  const cut = canvas.locator('p').first()
  await cut.click()
  await page.keyboard.press('ControlOrMeta+Home')
  // one more character, and as many lines as before
  await page.keyboard.insertText('一')
  await expect(cut).toContainText('一永')
  await expect.poll(settled).toEqual(WHOLE)
  await cut.evaluate((p) => getSelection()!.collapse(p, p.childNodes.length))
  await page.keyboard.press('End')
  await page.keyboard.insertText('中')
  await expect(cut).toContainText('永中')
  await expect.poll(settled).toEqual(WHOLE)
})

test('a picture that begins the first line of a later column goes with it', async ({ page }) => {
  // 100 px wide, so a line of 277 px holds two with their letters, and the next begins with one
  const body = `<w:p>${`<w:r>${PICTURE}<w:t>x</w:t></w:r>`.repeat(119)}</w:p>`
  const { canvas } = await open(page, section(body, TWO))
  await expect(canvas.locator('.page-gap-tail').first()).toBeAttached()
  await expect.poll(() => inColumnTwo(canvas)).toEqual(WHOLE)
})

test('a column break alone in its paragraph, or behind a picture, moves only what follows it', async ({
  page,
}) => {
  words = 0
  const BREAK = '<w:br w:type="column"/>'
  for (const [body, left, right] of [
    [`${para(9)}<w:p><w:r>${BREAK}</w:r></w:p>${para(9)}`, 'w9', 'w10'],
    [`<w:p><w:r>${PICTURE}${BREAK}<w:t>w1</w:t></w:r></w:p>`, 'img', 'w1'],
  ] as const) {
    const { canvas } = await open(page, section(body, TWO))
    await expect(canvas).toContainText(right)
    /** in which column it stands */
    const column = (what: string) =>
      canvas.evaluate((root, what) => {
        const range = document.createRange()
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
        const picture = root.querySelector('img:not(.ProseMirror-separator)')
        if (what === 'img') range.selectNode(picture!)
        else
          while (walker.nextNode()) {
            const at = walker.currentNode.nodeValue!.search(new RegExp(`${what}(?!\\d)`))
            if (at >= 0) range.setStart(walker.currentNode, at)
            if (at >= 0) range.setEnd(walker.currentNode, at + what.length)
          }
        const paper = root.getBoundingClientRect()
        return range.getBoundingClientRect().left < paper.left + paper.width / 2 ? 1 : 2
      }, what)
    await expect.poll(async () => [await column(left), await column(right)]).toEqual([1, 2])
  }
})

async function open(page: Page, bodyXml: string) {
  await fallbackFileApis(page)
  await page.goto('/')
  const bytes = await buildDocx({ bodyXml, withImage: true })
  await dropFile(
    page,
    'Columns.docx',
    Buffer.from(bytes),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  )
  const docs = await editor(page, 'docs')
  return { docs, canvas: docs.locator('.editor-scroll .tiptap').first() }
}

// the space at the end of a justified line hangs over the column's edge
for (const [alignment, pPr] of [
  ['left-aligned', ''],
  ['justified', '<w:jc w:val="both"/>'],
] as const)
  test(`Down goes on line by line from the start of a ${alignment} line in a middle column`, async ({
    page,
    browserName,
  }) => {
    test.skip(browserName === 'webkit', 'after Home, Down skips a line in any shifted text there')
    words = 0
    const cols = '<w:cols w:num="3" w:space="360"/>'
    const { canvas } = await open(page, section(paras([60, 700, 90, 90, 90], pPr), cols))
    const tail = canvas.locator('.page-gap-tail').first()
    await expect(tail).toBeVisible()
    await tail.click({ position: { x: 40, y: 8 } })
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Home')
    /** the box of the character behind the caret */
    const next = () =>
      canvas.evaluate((el) => {
        const { focusNode, focusOffset } = el.ownerDocument.getSelection()!
        const range = document.createRange()
        range.setStart(focusNode!, focusOffset)
        range.setEnd(focusNode!, focusOffset + 1)
        const { left, top, height } = range.getBoundingClientRect()
        const from = el.getBoundingClientRect()
        return { left: left - from.left, top: top - from.top, height }
      })
    let at = await next()
    for (let i = 0; i < 20; i++) {
      await page.keyboard.press('ArrowDown')
      await expect.poll(async () => (await next()).top).toBeGreaterThan(at.top + 2)
      const now = await next()
      expect(Math.abs(now.left - at.left)).toBeLessThan(12)
      expect(now.top - at.top).toBeLessThan(at.height * 2.5)
      at = now
    }
  })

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
        // + 0 makes the -0 that a font box a little above the line rounds to a 0
        const at = (part === 'rest' ? first : last) + 0
        return { part, x: Math.round(r.left - box.left), line: at }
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
    await expect(canvas).toContainText(`w${words}`)
    await expect.poll(() => canvas.locator('.page-gap-tail').count()).toBeGreaterThanOrEqual(cuts)
    let shown = await canvas.evaluate(onCanvas)
    // a font that comes late wraps the lines anew, and the pages are laid out again after it
    await expect
      .poll(async () => {
        const before = JSON.stringify(shown)
        const pending = await docs.locator('.editor-scroll[data-layout-pending]').count()
        shown = await canvas.evaluate(onCanvas)
        if (pending || before !== JSON.stringify(shown)) return 'not settled'
        return (await canvas.evaluate(tooHigh)).filter((px) => Math.abs(px) > 2)
      })
      .toEqual([])
    expect(Object.keys(shown)).toHaveLength(words)
    expect(misplaced(shown)).toEqual([])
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
