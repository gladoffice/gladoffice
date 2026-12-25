// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test'
import { buildDocx } from '../../packages/docx-engine/tests/helpers/build-docx'
import { dropFile, editor, fallbackFileApis } from './helpers'

test('Docs canvas pagination follows page breaks, edits and undo', async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
  const bytes = await buildDocx({
    bodyXml:
      '<w:p><w:r><w:t>First page content</w:t></w:r></w:p>' +
      '<w:p><w:pPr><w:pageBreakBefore/></w:pPr><w:r><w:t>Second page content</w:t></w:r></w:p>',
  })
  await dropFile(
    page,
    'Pagination.docx',
    Buffer.from(bytes),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  )
  const frame = await editor(page, 'docs')
  const content = frame.locator('.editor-scroll .tiptap').first()
  const gaps = content.locator('.page-gap:not(.page-gap-carry)')
  await expect(frame.locator('.status-page')).toHaveText(/Page \d+ of 2/)
  await expect(gaps).toHaveCount(1)
  await expect(page.locator('.tab.is-dirty')).toHaveCount(0)

  await content.locator('p').first().click()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.insertText('Single page replacement')
  await expect(content).toContainText('Single page replacement')
  await expect(content).not.toContainText('Second page content')
  await expect(frame.locator('.status-page')).toHaveText('Page 1 of 1')
  await expect(gaps).toHaveCount(0)
  await expect(page.locator('.tab.is-dirty')).toHaveCount(1)

  await page.keyboard.press('ControlOrMeta+z')
  await expect(content).toContainText('First page content')
  await expect(content).toContainText('Second page content')
  await expect(frame.locator('.status-page')).toHaveText(/Page \d+ of 2/)
  await expect(gaps).toHaveCount(1)
})

test('a full-page picture behind the text covers each paper, after continuous sections too', async ({
  page,
}) => {
  await fallbackFileApis(page)
  await page.goto('/')
  // A4 at the paper edge: relativeFrom page, offset 0, the page's extent
  const background = (id: number) =>
    '<w:p><w:r><w:drawing>' +
    `<wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="${id}" behindDoc="1" locked="0" layoutInCell="1" allowOverlap="1">` +
    '<wp:simplePos x="0" y="0"/>' +
    '<wp:positionH relativeFrom="page"><wp:posOffset>0</wp:posOffset></wp:positionH>' +
    '<wp:positionV relativeFrom="page"><wp:posOffset>0</wp:posOffset></wp:positionV>' +
    '<wp:extent cx="7560310" cy="10692130"/><wp:wrapNone/>' +
    `<wp:docPr id="${id}" name="Background ${id}"/>` +
    '<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
    '<pic:pic><pic:blipFill><a:blip r:embed="rId10"/></pic:blipFill></pic:pic>' +
    '</a:graphicData></a:graphic></wp:anchor></w:drawing></w:r></w:p>'
  const text = (t: string) => `<w:p><w:r><w:t>${t}</w:t></w:r></w:p>`
  // continuous sections (one column, then two), as a PDF converted to Word writes them: page 1's
  // boundary then lies below its gap, which once pushed page 2's background down by the difference
  const section = (cols: number) =>
    '<w:p><w:pPr><w:sectPr><w:type w:val="continuous"/><w:pgSz w:w="11906" w:h="16838"/>' +
    '<w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/>' +
    `<w:cols w:num="${cols}" w:space="720"/></w:sectPr></w:pPr></w:p>`
  // each page: its background, text, then continuous sections; a page break between pages
  const pageXml = (n: number) =>
    background(n) +
    text(`Page ${n}`) +
    text('Body text on the page.') +
    section(1) +
    text('Left column') +
    text('Right column') +
    section(2)
  const bytes = await buildDocx({
    bodyXml: pageXml(1) + '<w:p><w:r><w:br w:type="page"/></w:r></w:p>' + pageXml(2),
    withImage: true,
  })
  await dropFile(
    page,
    'Backgrounds.docx',
    Buffer.from(bytes),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  )
  const frame = await editor(page, 'docs')
  await expect(frame.locator('.status-page')).toHaveText(/Page \d+ of 2/)
  const pictures = frame.locator('.doc-img-float > .doc-img-wrap')
  await expect(pictures).toHaveCount(2)
  // each picture against the paper as it is now: the frame's content can still move while the
  // editor settles (50 px down on GitHub's runner, after the paper was measured; 2026-12-20)
  await expect
    .poll(async () => {
      // the paper: the page column's box; page 2 starts its top margin above the flow after the gap
      const paper = await frame.locator('.page-wrap').boundingBox()
      const gap = await frame.locator('.page-gap:not(.page-gap-carry)').first().boundingBox()
      const one = await pictures.nth(0).boundingBox()
      const two = await pictures.nth(1).boundingBox()
      // drawn anew while the pages settle, an element has no box for a moment
      if (!paper || !gap || !one || !two) return null
      const scale = paper.width / ((11906 / 1440) * 96)
      const page2Top = gap.y + gap.height - 96 * scale
      const want = [paper.x, paper.y, paper.width, paper.x, page2Top]
      return [one.x, one.y, one.width, two.x, two.y].map(
        (v, i) => Math.round(v) - Math.round(want[i]!),
      )
    })
    .toEqual([0, 0, 0, 0, 0])
})

// a contact strip across an A4 page foot:
// page-relative and top-and-bottom, lying in the bottom margin
const footStrip =
  '<w:p><w:r><w:drawing>' +
  '<wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="5" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1">' +
  '<wp:simplePos x="0" y="0"/>' +
  '<wp:positionH relativeFrom="page"><wp:posOffset>0</wp:posOffset></wp:positionH>' +
  '<wp:positionV relativeFrom="page"><wp:posOffset>10311130</wp:posOffset></wp:positionV>' +
  '<wp:extent cx="7560310" cy="381000"/><wp:wrapTopAndBottom/><wp:docPr id="5" name="Strip"/>' +
  '<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">' +
  '<a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape">' +
  '<wps:wsp xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:cNvSpPr txBox="1"/>' +
  '<wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="7560310" cy="381000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom>' +
  '<a:solidFill><a:srgbClr val="9E3E27"/></a:solidFill></wps:spPr>' +
  '<wps:txbx><w:txbxContent><w:p><w:r><w:t>Contact strip</w:t></w:r></w:p></w:txbxContent></wps:txbx><wps:bodyPr/></wps:wsp>' +
  '</a:graphicData></a:graphic></wp:anchor></w:drawing></w:r></w:p>'

test('a page ending in balanced columns keeps the paper height, and its foot strip stays on it', async ({
  page,
}) => {
  await fallbackFileApis(page)
  await page.goto('/')
  const text = (t: string) => `<w:p><w:r><w:t>${t}</w:t></w:r></w:p>`
  const section = (cols: number, first = false) =>
    `<w:p><w:pPr><w:sectPr>${first ? '' : '<w:type w:val="continuous"/>'}<w:pgSz w:w="11906" w:h="16838"/>` +
    '<w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/>' +
    `<w:cols w:num="${cols}" w:space="720"/></w:sectPr></w:pPr></w:p>`
  // one column, then three continuous columns whose stacked flow is taller
  // than the page but fits it once balanced, then one column again
  const lines = Array.from({ length: 60 }, (_, i) => text(`Column line ${i + 1}`)).join('')
  const bytes = await buildDocx({
    bodyXml:
      text('Title') + section(1, true) + lines + section(3) + text('Closing line') + footStrip,
    sectPrExtra: '<w:type w:val="continuous"/>',
  })
  await dropFile(
    page,
    'Balanced.docx',
    Buffer.from(bytes),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  )
  const frame = await editor(page, 'docs')
  await expect(frame.locator('.status-page')).toHaveText(/Page \d+ of 1/)
  const paper = frame.locator('.page-wrap')
  const scale = async () => (await paper.boundingBox())!.width / ((11906 / 1440) * 96)
  // the canvas ends at the A4 paper bottom, not at the stacked flow's end
  await expect
    .poll(async () => Math.round(((await paper.boundingBox())?.height ?? NaN) / (await scale())))
    .toBe(Math.round((16838 / 1440) * 96))
  // the strip sits at the paper foot (Word), not its page offset below the anchor
  const box = frame.locator('.doc-textbox', { hasText: 'Contact strip' })
  await expect
    .poll(async () => {
      const [p, b] = [await paper.boundingBox(), await box.boundingBox()]
      if (!p || !b) return NaN
      return Math.abs(p.y + p.height - (b.y + b.height)) / (await scale())
    })
    .toBeLessThan(1.5)
})

test('a foot strip anchored on page 1 stays at that page foot and opens no page', async ({
  page,
}) => {
  await fallbackFileApis(page)
  await page.goto('/')
  const text = (t: string) => `<w:p><w:r><w:t>${t}</w:t></w:r></w:p>`
  const bytes = await buildDocx({
    bodyXml:
      text('First page') +
      footStrip +
      '<w:p><w:r><w:br w:type="page"/></w:r></w:p>' +
      text('Second page'),
  })
  await dropFile(
    page,
    'Strip.docx',
    Buffer.from(bytes),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  )
  const frame = await editor(page, 'docs')
  await expect(frame.locator('.status-page')).toHaveText(/Page \d+ of 2/)
  const paper = frame.locator('.page-wrap')
  const gap = frame.locator('.page-gap:not(.page-gap-carry)')
  await expect(gap).toHaveCount(1)
  const scale = async () => (await paper.boundingBox())!.width / ((11906 / 1440) * 96)
  // page 1's paper ends above the gray band and page 2's top margin (1440 twips)
  const box = frame.locator('.doc-textbox', { hasText: 'Contact strip' })
  await expect
    .poll(async () => {
      const [g, b] = [await gap.boundingBox(), await box.boundingBox()]
      if (!g || !b) return NaN
      const paperFoot = g.y + g.height - (96 + 28) * (await scale())
      return Math.abs(paperFoot - (b.y + b.height)) / (await scale())
    })
    // Firefox lands 2.4 page px off here (sub-pixel rounding of the gap band)
    .toBeLessThan(3)
  // two A4 sheets and the gray band between them: the strip extends no page
  const sheet = (16838 / 1440) * 96
  await expect
    .poll(async () =>
      Math.abs(((await paper.boundingBox())?.height ?? NaN) / (await scale()) - (2 * sheet + 28)),
    )
    .toBeLessThan(2)
})

test('a page-anchored top-and-bottom card over the body keeps its page Y and the text flows around it', async ({
  page,
}) => {
  await fallbackFileApis(page)
  await page.goto('/')
  const text = (t: string) => `<w:p><w:r><w:t>${t}</w:t></w:r></w:p>`
  // a card at 600px from the page top (5715000 EMU), anchored in the third paragraph
  const card = footStrip
    .replace('<wp:posOffset>10311130</wp:posOffset>', '<wp:posOffset>5715000</wp:posOffset>')
    .replace(/cx="7560310" cy="381000"/g, 'cx="3000000" cy="1905000"')
    .replace('Contact strip', 'Card')
  const paras = Array.from({ length: 40 }, (_, i) => text(`Body line ${i + 1}`))
  const bytes = await buildDocx({
    bodyXml: paras.slice(0, 2).join('') + card + paras.slice(2).join(''),
  })
  await dropFile(
    page,
    'Card.docx',
    Buffer.from(bytes),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  )
  const frame = await editor(page, 'docs')
  const paper = frame.locator('.page-wrap')
  const box = frame.locator('.doc-textbox', { hasText: 'Card' })
  const scale = async () => (await paper.boundingBox())!.width / ((11906 / 1440) * 96)
  await expect
    .poll(async () => {
      // the card has no box until the paginated page lays it out
      const [p, b] = [await paper.boundingBox(), await box.boundingBox()]
      if (!p || !b) return Infinity
      return Math.abs((b.y - p.y) / (await scale()) - 600)
    })
    .toBeLessThan(4)
  // no body line runs under the card, and the text resumes right below it
  // (measured in the editor frame's own coordinates; the text flows once the card is laid out)
  const measure = () =>
    frame.locator('.editor-scroll .doc-page').evaluate((pm) => {
      const cardEl = [...pm.querySelectorAll('.doc-textbox')].find((e) => e.textContent === 'Card')!
      const r = cardEl.getBoundingClientRect()
      const out: Array<{ top: number; bottom: number }> = []
      for (const p of pm.querySelectorAll(':scope > p')) {
        if (!p.textContent?.startsWith('Body line')) continue
        const range = document.createRange()
        range.selectNodeContents(p)
        for (const l of range.getClientRects()) out.push({ top: l.top, bottom: l.bottom })
      }
      return { card: { top: r.top, bottom: r.bottom }, lines: out }
    })
  await expect
    .poll(async () => {
      const { card: c, lines } = await measure()
      return lines.filter((l) => l.bottom > c.top + 1 && l.top < c.bottom - 1).length
    })
    .toBe(0)
  const { card: c, lines } = await measure()
  const below = lines.filter((l) => l.top >= c.bottom - 1).map((l) => l.top)
  expect(Math.min(...below) - c.bottom).toBeLessThan(40)
})

test('a two-column document fills column 1 then column 2 on every page, and column 1 continues on the next page', async ({
  page,
}) => {
  await fallbackFileApis(page)
  await page.goto('/')
  // one section, two equal columns, enough one-line paragraphs for two pages
  const lines = Array.from(
    { length: 100 },
    (_, i) => `<w:p><w:r><w:t>Line ${i + 1}</w:t></w:r></w:p>`,
  )
  const bytes = await buildDocx({
    bodyXml: lines.join(''),
    sectPrExtra: '<w:cols w:num="2" w:space="720"/>',
  })
  await dropFile(
    page,
    'TwoColumns.docx',
    Buffer.from(bytes),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  )
  const frame = await editor(page, 'docs')
  await expect(frame.locator('.status-page')).toHaveText(/Page \d+ of 2/)
  const content = frame.locator('.editor-scroll .tiptap').first()
  const gap = content.locator('.page-gap:not(.page-gap-carry)')
  await expect(gap).toHaveCount(1)
  await expect
    .poll(async () => {
      // the grey band between the papers: the gap's ::before
      const g = await gap.evaluate((el) => {
        const r = el.getBoundingClientRect()
        const band = getComputedStyle(el, '::before')
        const y = r.y + parseFloat(band.top)
        return { y, height: r.bottom - parseFloat(band.bottom) - y }
      })
      const boxes = await content
        .locator(':scope > p')
        .evaluateAll((ps) => ps.map((p) => p.getBoundingClientRect().toJSON() as DOMRect))
      const left = boxes[0].x
      // no paragraph runs across the gap between the papers (column 1 once did)
      const crossing = boxes.filter((b) => b.y < g.y + g.height && b.y + b.height > g.y).length
      // reading order per paper: column 1 down, then column 2 down
      const page1 = boxes.filter((b) => b.y + b.height <= g.y)
      const page2 = boxes.filter((b) => b.y >= g.y + g.height)
      const order = (ps: DOMRect[]) =>
        ps
          .map((b) => (Math.abs(b.x - left) < 2 ? 1 : 2))
          .join('')
          .replace(/(.)\1*/g, '$1')
      return {
        crossing,
        page1: order(page1),
        page2: order(page2),
        first2: page2[0] ? Math.round(page2[0].x - left) : null,
      }
    })
    .toEqual({ crossing: 0, page1: '12', page2: '12', first2: 0 })
})

for (const order of ['left-to-right', 'right-to-left'])
  test(`a paragraph that runs over a page end in the second of two ${order} columns goes on in the first`, async ({
    page,
  }) => {
    await fallbackFileApis(page)
    await page.goto('/')
    const para = (tag: string) =>
      `<w:p><w:pPr><w:spacing w:before="320" w:after="120"/></w:pPr><w:r><w:t>${tag} ${'Words that go on over some lines so that each edge shows. '.repeat(6)}</w:t></w:r></w:p>`
    const columns = order === 'left-to-right' ? '' : '<w:bidi/>'
    const bytes = await buildDocx({
      bodyXml:
        '<w:p><w:r><w:t>One line.</w:t></w:r></w:p>' +
        Array.from({ length: 9 }, (_, i) => para(`Para${i + 1}`)).join('') +
        '<w:p><w:pPr><w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" ' +
        'w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/>' +
        `<w:cols w:num="2" w:space="720"/>${columns}</w:sectPr></w:pPr></w:p>${para('Last')}`,
    })
    await dropFile(
      page,
      'ColumnCut.docx',
      Buffer.from(bytes),
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    )
    const frame = await editor(page, 'docs')
    await expect(frame.locator('.status-page')).toHaveText(/Page \d+ of 3/)
    const content = frame.locator('.editor-scroll .tiptap').first()
    const tail = content.locator('.page-gap-tail')
    /** where the lines of the paragraph over the page end stand: on which page, in which column */
    const places = () =>
      content.evaluate((el) => {
        const gap = el.querySelector(':scope > .page-gap')!
        const band = getComputedStyle(gap, '::before')
        const box = gap.getBoundingClientRect()
        const from = box.top + parseFloat(band.top)
        const to = box.bottom - parseFloat(band.bottom)
        const cut = el.querySelector('.page-gap-tail')?.closest('p')
        const next = cut?.nextElementSibling?.nextElementSibling
        const middle = el.getBoundingClientRect().left + el.getBoundingClientRect().width / 2
        const linesOf = (block: Element) => {
          const range = document.createRange()
          range.selectNodeContents(block)
          return Array.from(range.getClientRects()).filter((r) => r.width > 1)
        }
        if (!cut || !next) return null
        const place = (r: DOMRect) =>
          (r.bottom <= from + 1 ? 'page 1' : r.top >= to - 1 ? 'page 2' : 'the gap') +
          (r.right < middle ? ' left' : ' right')
        const lines = linesOf(cut)
        const spaceBelow = (block: Element, below: Element) =>
          linesOf(below)[0].top - Math.max(...linesOf(block).map((r) => r.bottom))
        const before = cut.previousElementSibling!
        const usual = spaceBelow(before.previousElementSibling!, before)
        const extra = spaceBelow(cut, next) - usual
        return {
          lines: [...new Set(lines.map(place))],
          next: place(linesOf(next)[0]),
          // as far below as any paragraph: the page gap adds no space here
          follows: Math.abs(extra) < 2 ? true : `${extra} px off`,
          // A4 at 96 dpi
          paperEnds: Math.abs(from - el.getBoundingClientRect().top - 1122.5) < 2,
        }
      })
    const [first, second] = order === 'left-to-right' ? ['left', 'right'] : ['right', 'left']
    const right = {
      lines: [`page 1 ${second}`, `page 2 ${first}`],
      next: `page 2 ${first}`,
      follows: true,
      paperEnds: true,
    }
    await expect.poll(places).toEqual(right)

    // the moved lines take the caret and typed text
    await tail.first().click({ position: { x: 60, y: 8 } })
    await page.keyboard.insertText('TYPED')
    await expect(content.locator('p', { hasText: 'TYPED' })).toContainText('Para8')
    await expect(tail.first()).toContainText('TYPED')
    await expect.poll(places).toEqual(right)
  })

test('a paragraph opening with a page break below tab-stop rows still gets its page gap', async ({
  page,
}) => {
  // prison-population-monthly-*: rows of 8 pt text between 12 pt tab runs with a little space
  // before, and each page opened by a paragraph whose first run is a page break; the page turn
  // fell in the space above that paragraph and no gap was drawn (docs-word-fidelity.md, 4)
  await fallbackFileApis(page)
  await page.goto('/')
  const row = (text: string) =>
    '<w:p><w:pPr><w:tabs><w:tab w:val="center" w:pos="2611"/></w:tabs>' +
    '<w:spacing w:before="58" w:after="0" w:line="240" w:lineRule="auto"/>' +
    '<w:rPr><w:sz w:val="21"/></w:rPr></w:pPr>' +
    `<w:r><w:rPr><w:sz w:val="16"/></w:rPr><w:t>${text}</w:t></w:r>` +
    '<w:r><w:rPr><w:sz w:val="24"/></w:rPr><w:tab/></w:r>' +
    '<w:r><w:rPr><w:sz w:val="16"/></w:rPr><w:t>322</w:t></w:r></w:p>'
  const pageOpen = (n: number) =>
    '<w:p><w:pPr><w:tabs><w:tab w:val="left" w:pos="1020"/><w:tab w:val="right" w:pos="8685"/></w:tabs>' +
    '<w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr>' +
    '<w:r><w:br w:type="page"/></w:r><w:r><w:rPr><w:sz w:val="16"/></w:rPr><w:t>Report Date:</w:t></w:r>' +
    '<w:r><w:rPr><w:sz w:val="24"/></w:rPr><w:tab/></w:r>' +
    '<w:r><w:rPr><w:sz w:val="16"/></w:rPr><w:t>26/07/2013</w:t></w:r>' +
    '<w:r><w:rPr><w:sz w:val="24"/></w:rPr><w:tab/></w:r>' +
    `<w:r><w:rPr><w:sz w:val="16"/></w:rPr><w:t>Page ${n}</w:t></w:r></w:p>`
  let body = ''
  for (let p = 1; p <= 3; p++) {
    if (p > 1) body += pageOpen(p)
    for (let r = 0; r < 20; r++) body += row(`Row ${p}.${r}`)
  }
  const bytes = await buildDocx({ bodyXml: body })
  await dropFile(
    page,
    'Leading breaks.docx',
    Buffer.from(bytes),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  )
  const frame = await editor(page, 'docs')
  const content = frame.locator('.editor-scroll .tiptap').first()
  await expect(frame.locator('.status-page')).toHaveText(/Page \d+ of 3/)
  await expect(content.locator('.page-gap:not(.page-gap-carry)')).toHaveCount(2)
})

test('a page break before a line that opens with a superscript still gets its page gap', async ({
  page,
}) => {
  // fdo65655: 36 pt paragraphs, each opening with a page break and then "This is the 3rd
  // page." with a superscript ordinal; the superscript sits above the text's ink top, which is
  // where pagination turns the page, so no line matched and no gap was built
  // (docs-word-fidelity.md, 4)
  await fallbackFileApis(page)
  await page.goto('/')
  const big = '<w:rPr><w:sz w:val="72"/></w:rPr>'
  const sup = '<w:rPr><w:sz w:val="72"/><w:vertAlign w:val="superscript"/></w:rPr>'
  const para = (n: number, ord: string) =>
    `<w:p><w:pPr>${big}</w:pPr><w:r>${big}<w:br w:type="page"/></w:r>` +
    `<w:r>${big}<w:t xml:space="preserve">This is the ${n}</w:t></w:r>` +
    `<w:r>${sup}<w:t>${ord}</w:t></w:r><w:r>${big}<w:t xml:space="preserve"> page.</w:t></w:r></w:p>`
  const bytes = await buildDocx({
    bodyXml:
      `<w:p><w:pPr>${big}</w:pPr><w:r>${big}<w:t>This is the first page.</w:t></w:r></w:p>` +
      para(2, 'nd') +
      para(3, 'rd'),
  })
  await dropFile(
    page,
    'Superscript breaks.docx',
    Buffer.from(bytes),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  )
  const frame = await editor(page, 'docs')
  const content = frame.locator('.editor-scroll .tiptap').first()
  await expect(frame.locator('.status-page')).toHaveText(/Page \d+ of 3/)
  await expect(content.locator('.page-gap:not(.page-gap-carry)')).toHaveCount(2)
})
