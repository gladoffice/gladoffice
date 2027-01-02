// SPDX-License-Identifier: Apache-2.0
// Every word of a document stands on one sheet of Print and Export PDF, once
// (docs/spec/docs-pdf-export.md, Sheets of a document with several page widths). Small
// documents; tools/docs-fidelity/print-text.mjs reads a corpus with the same reader.
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { buildDocx, TINY_PNG_BASE64 } from '../../packages/docx-engine/tests/helpers/build-docx'
import { readPrintedText } from '../../tools/docs-fidelity/printed-text.mjs'
import { dropFile, editor, fallbackFileApis } from './helpers'

test.slow()

const EMU = 9525
const p = (text: string, pPr = '', before = '') =>
  `<w:p><w:pPr>${pPr}</w:pPr>${before}<w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`
const lines = (tag: string, count: number) =>
  Array.from({ length: count }, (_, i) => p(`${tag} line ${i + 1} must stand on a page.`)).join('')
const LONG = 'Words that wrap beside the float, so that their height tells its room. '.repeat(6)

const sectPr = (landscape: boolean, margin = 1440) =>
  `<w:sectPr><w:pgSz ${landscape ? 'w:w="16838" w:h="11906" w:orient="landscape"' : 'w:w="11906" w:h="16838"'}/>` +
  `<w:pgMar w:top="1440" w:right="${margin}" w:bottom="1440" w:left="${margin}" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr>`

let drawings = 0
type X = number | 'right' | 'center'
/** A floating drawing: at `x` in the column, or aligned to it. */
function anchor(uri: string, body: string, wrap: string, w: number, h: number, x: X, y = 20) {
  drawings += 1
  const place =
    typeof x === 'string' ? `<wp:align>${x}</wp:align>` : `<wp:posOffset>${x * EMU}</wp:posOffset>`
  return (
    '<w:r><w:drawing><wp:anchor distT="0" distB="0" distL="114300" distR="114300" simplePos="0" ' +
    `relativeHeight="${drawings}" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1">` +
    `<wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="column">${place}</wp:positionH>` +
    `<wp:positionV relativeFrom="paragraph"><wp:posOffset>${y * EMU}</wp:posOffset></wp:positionV>` +
    `<wp:extent cx="${w * EMU}" cy="${h * EMU}"/><wp:${wrap}/>` +
    `<wp:docPr id="${drawings}" name="Drawing ${drawings}"/><a:graphic><a:graphicData uri="${uri}">` +
    `${body}</a:graphicData></a:graphic></wp:anchor></w:drawing></w:r>`
  )
}
const shape = (w: number, h: number) =>
  `<a:xfrm><a:off x="0" y="0"/><a:ext cx="${w * EMU}" cy="${h * EMU}"/></a:xfrm>` +
  '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>'
const picture = (w: number, h: number, x: X, wrap = 'wrapSquare wrapText="bothSides"', y = 20) =>
  anchor(
    'http://schemas.openxmlformats.org/drawingml/2006/picture',
    '<pic:pic><pic:nvPicPr><pic:cNvPr id="1" name="p"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill>' +
      '<a:blip r:embed="rIdPic"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>' +
      `<pic:spPr>${shape(w, h)}</pic:spPr></pic:pic>`,
    wrap,
    w,
    h,
    x,
    y,
  )
const textBox = (text: string, w: number, h: number, x: number) =>
  anchor(
    'http://schemas.microsoft.com/office/word/2010/wordprocessingShape',
    `<wps:wsp><wps:cNvSpPr txBox="1"/><wps:spPr>${shape(w, h)}</wps:spPr>` +
      `<wps:txbx><w:txbxContent>${p(text)}</w:txbxContent></wps:txbx><wps:bodyPr/></wps:wsp>`,
    'wrapNone',
    w,
    h,
    x,
  )
const table = (tag: string, rows: number, width: number, place: string) => {
  const cell = (row: number, col: string) =>
    `<w:tc><w:tcPr><w:tcW w:w="${width / 2}" w:type="dxa"/></w:tcPr>${p(`${tag} ${row} ${col}`)}</w:tc>`
  const body = Array.from({ length: rows }, (_, i) => `<w:tr>${cell(i, 'a')}${cell(i, 'b')}</w:tr>`)
  return (
    `<w:tbl><w:tblPr>${place}<w:tblW w:w="${width}" w:type="dxa"/></w:tblPr><w:tblGrid>` +
    `<w:gridCol w:w="${width / 2}"/><w:gridCol w:w="${width / 2}"/></w:tblGrid>${body.join('')}</w:tbl>`
  )
}
const frame = (tag: string, x: X = 'right') =>
  p(
    `${tag} framed words`,
    '<w:framePr w:w="3000" w:h="1800" w:hRule="exact" w:hSpace="180" w:wrap="around" ' +
      `w:vAnchor="text" w:hAnchor="margin" w:xAlign="${x}" w:y="1"/>`,
  )
const floatRight =
  '<w:tblpPr w:leftFromText="180" w:rightFromText="180" w:vertAnchor="text" ' +
  'w:horzAnchor="margin" w:tblpX="5026" w:tblpY="1"/>'

interface Kind {
  /** what stands near the top of the first and the last section */
  body?: (tag: string) => string
  /** what ends the first two sections */
  end?: string
  /** the element whose right edge is its column's, or whose middle is */
  right?: string
  center?: string
  /** side margins of the first and the last section; the pages are then all portrait */
  margins?: [number, number]
  /** the layout the document is printed from */
  view?: 'Web Layout' | 'Outline' | 'Read Mode'
}
const FRONT = '.doc-img-float img'
const KINDS: Record<string, Kind> = {
  'a picture at the right in front of the text': {
    body: () => `<w:p>${picture(160, 60, 'right', 'wrapNone')}</w:p>`,
    right: FRONT,
  },
  'a picture in the middle in front of the text': {
    body: () => `<w:p>${picture(160, 60, 'center', 'wrapNone')}</w:p>`,
    center: FRONT,
  },
  'a picture that reaches below the last line of its section': {
    end: p('The picture hangs over the border.', '', picture(200, 300, 0)),
  },
  'a right-aligned table, wide margins before slim ones': {
    body: (tag) => table(`${tag} aligned`, 4, 4000, '<w:jc w:val="right"/>'),
    right: 'table.doc-table',
    margins: [2880, 720],
  },
  'a picture at the right, wide margins before slim ones': {
    body: (tag) => `<w:p>${picture(160, 60, 'right')}</w:p>` + p(`${tag} ${LONG}`),
    right: '.doc-protected[class*="-right"]',
    margins: [2880, 720],
  },
  'a centred frame, wide margins before slim ones': {
    body: (tag) => frame(tag, 'center') + p(`${tag} ${LONG}`),
    center: '.doc-para-frame',
    margins: [2880, 720],
  },
  'printed from Web Layout': {
    body: (tag) => p(`${tag} ${LONG}`).repeat(8),
    view: 'Web Layout',
  },
  'printed from Outline': { body: (tag) => p(`${tag} ${LONG}`).repeat(8), view: 'Outline' },
  'printed from Read Mode': { body: (tag) => p(`${tag} ${LONG}`).repeat(8), view: 'Read Mode' },
  'a text box beside a picture that hangs from the paragraph before': {
    body: (tag) =>
      p(`${tag} The picture hangs here.`, '', picture(80, 100, 0)) +
      `<w:p>${textBox(`${tag} box`, 120, 60, 200)}</w:p>`,
  },
  'a picture at the right with text beside it': {
    body: (tag) => `<w:p>${picture(260, 200, 'right')}</w:p>` + p(`${tag} ${LONG}`),
    right: '.doc-protected[class*="-right"]',
  },
  'a frame at the right with text beside it': {
    body: (tag) => frame(tag) + p(`${tag} ${LONG}`),
    right: '.doc-para-frame-float',
  },
  'a floating table at the right with text beside it': {
    body: (tag) => table(`${tag} floating`, 6, 4000, floatRight) + p(`${tag} ${LONG}`),
    right: '.doc-table-float-right',
  },
  'a right-aligned table that runs over a page': {
    body: (tag) => table(`${tag} aligned`, 60, 4000, '<w:jc w:val="right"/>'),
    right: 'table.doc-table',
  },
}

function openKind(page: Page, kind: Kind): Promise<FrameLocator> {
  const { body = () => '', end = '', margins } = kind
  return openBody(
    page,
    lines('First', 3) +
      body('First') +
      lines('First again', 40) +
      end +
      `<w:p><w:pPr>${sectPr(false, margins?.[0])}</w:pPr></w:p>` +
      lines('Wide', 30) +
      end +
      `<w:p><w:pPr>${sectPr(!margins)}</w:pPr></w:p>` +
      body('Last') +
      lines('Last again', 45),
    sectPr(false, margins?.[1]),
  )
}

const NOTES_NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
/** the mark of footnote `id`, for the end of a paragraph */
const mark = (id: number) => `<w:r><w:footnoteReference w:id="${id}"/></w:r>`

const endMark = (id: number) => `<w:r><w:endnoteReference w:id="${id}"/></w:r>`

/** Opens a document whose last line is "Last again line 45", with footnotes 1, 2, 3… */
async function openBody(
  page: Page,
  bodyXml: string,
  sectPrXml: string,
  notes: string[] = [],
  endnotes: string[] = [],
): Promise<FrameLocator> {
  const notesPart = (kind: 'footnote' | 'endnote', texts: string[]) => ({
    path: `word/${kind}s.xml`,
    contentType: `application/vnd.openxmlformats-officedocument.wordprocessingml.${kind}s+xml`,
    xml: `<w:${kind}s ${NOTES_NS}>${texts
      .map(
        (text, i) =>
          `<w:${kind} w:id="${i + 1}"><w:p><w:r><w:${kind}Ref/></w:r><w:r><w:t>${text}</w:t></w:r></w:p></w:${kind}>`,
      )
      .join('')}</w:${kind}s>`,
  })
  const bytes = await buildDocx({
    bodyXml,
    sectPrXml,
    docRootExtraAttrs:
      'xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"',
    extraRels:
      '<Relationship Id="rIdPic" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/p.png"/>' +
      '<Relationship Id="rIdNotes" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footnotes" Target="footnotes.xml"/>' +
      '<Relationship Id="rIdEndnotes" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/endnotes" Target="endnotes.xml"/>',
    extraParts: [notesPart('footnote', notes), notesPart('endnote', endnotes)],
    binaryParts: [
      {
        path: 'word/media/p.png',
        base64: TINY_PNG_BASE64,
        extension: 'png',
        contentType: 'image/png',
      },
    ],
  })
  await dropFile(
    page,
    'Widths.docx',
    Buffer.from(bytes),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  )
  const docs = await editor(page, 'docs')
  // the document's own editor comes first: a text box holds one of its own
  const canvas = docs.locator('.editor-scroll .tiptap').first()
  await expect(canvas).toContainText('Last again line 45')
  // the sheets are measured once, as they open: with a font still to come they would keep the
  // places of its stand-in
  // (WebKit may never settle document.fonts.ready once a face with only local() names has failed)
  const loading = () =>
    canvas.evaluate(() =>
      [...document.fonts].filter((face) => face.status === 'loading').map((face) => face.family),
    )
  await expect.poll(loading).toEqual([])
  let last = ''
  await expect
    .poll(
      async () => {
        const now = await canvas.evaluate((el) =>
          [el, ...el.children].map((e) => (e as HTMLElement).style.cssText + e.scrollHeight).join(),
        )
        const same = now === last
        last = now
        return same
      },
      { message: 'the pages still change', intervals: [500] },
    )
    .toBe(true)
  return docs
}

test('Docs has its page gaps again after the Print dialog, closed or printed', async ({ page }) => {
  // the preview that Print opens takes them off the canvas to measure it
  await page.addInitScript(() => {
    window.print = () => {}
  })
  await fallbackFileApis(page)
  await page.goto('/')
  // the first sections' text stands upright, the last section's does not
  const upright = '<w:textDirection w:val="tbRl"/></w:sectPr>'
  const docs = await openKind(page, {
    end: `<w:p><w:pPr>${sectPr(false).replace('</w:sectPr>', upright)}</w:pPr></w:p>`,
  })
  const canvas = docs.locator('.editor-scroll .tiptap').first()
  await expect(canvas.locator(':scope > .doc-vert-block').first()).toBeAttached()
  /** where they stand, once the layout has the document's fonts and has settled */
  const gaps = () =>
    canvas.evaluate((root) => {
      const loading = [...document.fonts].some((face) => face.status === 'loading')
      if (loading || root.closest('[data-layout-pending]')) return 'not laid out'
      const { top } = root.getBoundingClientRect()
      return Array.from(root.querySelectorAll('.page-gap'), (gap) =>
        Math.round(gap.getBoundingClientRect().top - top),
      )
    })
  let before: number[] | string = []
  await expect
    .poll(async () => {
      before = await gaps()
      return typeof before !== 'string' && before.length
    })
    .toBeGreaterThan(3)
  for (const button of ['Cancel', 'Print']) {
    await canvas.press('ControlOrMeta+p')
    const dialog = docs.locator('.print-dialog')
    // the sheets are cut, for which the gaps went
    await expect(dialog.locator('.print-preview-page')).toBeVisible()
    await dialog.getByRole('button', { name: button, exact: true }).click()
    await expect(dialog).toHaveCount(0)
    await expect.poll(gaps).toEqual(before)
  }
})

test('Docs keeps a picture over or under the text beside it where sections differ in width', async ({
  page,
}) => {
  const pictures = [picture(160, 60, 300, 'wrapNone'), picture(160, 90, 40, 'wrapNone', -60)]
  const kind: Kind = {
    body: (tag) =>
      p(`${tag} ${LONG}`) +
      `<w:p>${pictures[1].replace('behindDoc="0"', 'behindDoc="1"')}</w:p>` +
      p(`${tag} ${LONG}`) +
      `<w:p>${pictures[0]}</w:p>` +
      p(`${tag} ${LONG}`),
  }
  await fallbackFileApis(page)
  await page.goto('/')
  /** each picture: is it painted over the paragraph it reaches into, and how far down it stands */
  const read = async (shown: Kind) => {
    const docs = await openKind(page, shown)
    const blocks = docs.locator('.editor-scroll .tiptap').first()
    const shifted = blocks.locator(':scope > .doc-img-float.doc-col-block')
    await expect(shifted).toHaveCount(shown.margins ? 0 : 4)
    return blocks.evaluate((root) =>
      [...root.querySelectorAll(':scope > .doc-img-float')].map((wrap) => {
        const behind = wrap.matches('.img-wrap-behind')
        const text = behind ? wrap.previousElementSibling! : wrap.nextElementSibling!
        text.scrollIntoView({ block: 'center' })
        const drawn = wrap.querySelector('img')!
        const [a, b] = [drawn.getBoundingClientRect(), text.getBoundingClientRect()]
        const y = (Math.max(a.top, b.top) + Math.min(a.bottom, b.bottom)) / 2
        const stack = document.elementsFromPoint((a.left + a.right) / 2, y)
        return {
          behind,
          over: stack.indexOf(drawn) < stack.findIndex((el) => text.contains(el)),
          hit: stack.includes(drawn),
          left: Math.round(a.left - b.left),
          top: Math.round(a.top - b.top),
        }
      }),
    )
  }
  const one = await read({ ...kind, margins: [1440, 1440] })
  expect(one.map(({ behind, over, hit }) => ({ behind, over, hit }))).toEqual([
    { behind: true, over: false, hit: true },
    { behind: false, over: true, hit: true },
    { behind: true, over: false, hit: true },
    { behind: false, over: true, hit: true },
  ])
  await page.goto('/')
  expect(await read(kind)).toEqual(one)
})

for (const [name, kind] of Object.entries(KINDS)) {
  test(`Docs prints every word once in a document of two page widths: ${name}`, async ({
    page,
  }) => {
    await fallbackFileApis(page)
    await page.goto('/')
    const docs = await openKind(page, kind)
    if (kind.view) {
      const view = docs.getByRole('button', { name: kind.view, exact: true }).first()
      await view.click()
      await expect(view).toHaveAttribute('aria-pressed', 'true')
    }
    await docs.locator('.editor-scroll .tiptap').first().press('ControlOrMeta+p')
    // not toBeVisible: the print dialog hides the sheets it stands over
    await expect(docs.locator('.pv-page').first()).toBeAttached()
    const read = () => docs.locator('body').evaluate(readPrintedText)
    await expect
      .poll(async () => {
        const { missing, cut, doubled } = await read()
        return { missing, cut, doubled }
      })
      .toEqual({ missing: [], cut: [], doubled: [] })
    expect((await read()).words).toBeGreaterThan(700)

    // on the first and the last section's first sheet, it stands in its own section's column
    const placed = kind.right ?? kind.center
    if (!placed) return
    for (const [nth, section] of [0, 2].entries()) {
      const past = await docs
        .locator(`.pv-page[data-pv-section="${section}"]`)
        .first()
        .evaluate(
          (sheet, { selector, nth, margin, center }) => {
            const [of, own] = [sheet, sheet.querySelectorAll(selector)[nth]].map((el) =>
              el.getBoundingClientRect(),
            )
            return center
              ? (own.left + own.right - of.left - of.right) / 2
              : own.right - (of.right - margin)
          },
          {
            selector: `.pv-content > ${placed}`,
            nth,
            margin: (kind.margins?.[nth] ?? 1440) / 15,
            center: !!kind.center,
          },
        )
      expect(Math.abs(past)).toBeLessThan(8)
    }
  })
}

test('Docs vertical alignment moves the drawings that hang from the text, not those of the page', async ({
  page,
}) => {
  await fallbackFileApis(page)
  await page.goto('/')
  const onMargin = picture(60, 40, 400, 'wrapNone').replace(
    'relativeFrom="paragraph"',
    'relativeFrom="margin"',
  )
  const middle = sectPr(false).replace('</w:sectPr>', '<w:vAlign w:val="center"/></w:sectPr>')
  const docs = await openBody(
    page,
    p('Middle words') +
      p('Beside words', '', picture(160, 60, 300)) +
      `<w:p>${picture(80, 50, 100, 'wrapNone')}</w:p><w:p>${textBox('Box words', 120, 60, 20)}</w:p>` +
      `<w:p>${onMargin}</w:p>${p('Middle end')}<w:p><w:pPr>${middle}</w:pPr></w:p>` +
      lines('Last again', 45),
    sectPr(false),
  )
  /** the tops of the pictures and the box, from the first line of the text */
  const places = (root: string) =>
    docs.locator(root).evaluate((el) => {
      const line = Array.from(el.querySelectorAll('p')).find((x) =>
        x.textContent?.startsWith('Middle words'),
      )!
      const top = line.getBoundingClientRect().top
      const drawn = Array.from(el.querySelectorAll('img, .doc-textbox')).filter(
        (x) => x.getBoundingClientRect().height > 20,
      )
      return drawn.map((x) => Math.round(x.getBoundingClientRect().top - top))
    })
  const onCanvas = await places('.editor-scroll .doc-page >> nth=0')
  await docs.locator('.editor-scroll .tiptap').first().press('ControlOrMeta+p')
  const sheet = '.pagination-preview .pv-page >> nth=0'
  await expect(docs.locator(sheet).locator('img').first()).toBeAttached()
  const onSheet = await places(sheet)
  expect(onSheet).toHaveLength(4)
  onSheet.forEach((top, i) => expect(Math.abs(top - onCanvas[i]), `drawing ${i}`).toBeLessThan(3))
  // the page's own picture stays at the top, far above the text in the middle
  expect(onSheet[3]).toBeLessThan(-200)
  expect(Math.min(...onSheet.slice(0, 3))).toBeGreaterThan(0)
})

test('the reader of printed words counts a word the canvas ends a page in once, and one on two sheets twice', async ({
  page,
}) => {
  const hidden = (text: string) => `<span style="visibility:hidden">${text}</span>`
  const sheet = (text: string) =>
    `<div class="pv-page"><div class="pv-clip"><div class="pv-content"><p data-idx="0">${text}</p></div></div></div>`
  const tail = (text: string, run = '', dy = 9) =>
    `<span class="${run} page-gap-tail" style="--tail-dx:1px;--tail-dy:${dy}px">${text}</span>`
  const read = async (
    second: string,
    first = `one two ${hidden('three')}`,
    canvas = `one tw${tail('o three')}`,
  ) => {
    await page.setContent(
      `<div class="editor-scroll"><div class="tiptap"><p data-idx="0">${canvas}</p></div></div>` +
        `<div class="pagination-preview">${sheet(first)}${sheet(second)}</div>`,
    )
    const { words, missing, doubled } = await page.evaluate(readPrintedText)
    return { words, missing, doubled: doubled.map(({ text, on }) => ({ text, on })) }
  }
  // runs with spans of their own: page ends inside the first, at the end of it, and inside a tail
  const run = (text: string) => `<span class="cjk">${text}</span>`
  for (const canvas of [
    `${run('th')}${tail('ree four', 'cjk')}${tail('.')}`,
    `${run('three four')}${tail('.')}`,
    `${run('th')}${tail('ree fo', 'cjk')}${tail('ur', 'cjk', 18)}${tail('.', '', 18)}`,
  ])
    expect(await read(hidden('three four'), `${run('three four')}.`, canvas)).toEqual({
      words: 3,
      missing: [],
      doubled: [],
    })
  expect(await read(`${hidden('one two')} three`)).toEqual({ words: 3, missing: [], doubled: [] })
  expect(await read(`${hidden('one')} two three`)).toEqual({
    words: 3,
    missing: [],
    doubled: [{ text: 'two', on: [1, 2] }],
  })
})

test('the reader of printed words misses each line that no sheet shows, in text without spaces and in a long word', async ({
  page,
}) => {
  const read = async (text: string, height: number) => {
    // five characters a line, whether the browser sets them 10 px apart or up to 11.6
    const block = `<p data-idx="0" style="margin:0;width:58px;font:10px/20px monospace;word-break:break-all">${text}</p>`
    await page.setContent(
      `<div class="editor-scroll"><div class="tiptap">${block}</div></div><div class="pagination-preview"><div class="pv-page">` +
        `<div class="pv-clip" style="overflow:hidden;height:${height}px"><div class="pv-content">${block}</div></div></div></div>`,
    )
    const { missing, cut } = await page.evaluate(readPrintedText)
    return { missing: missing.map(({ words }) => words), cut: cut.length }
  }
  const [chars, word] = ['一二三四五六七八九十甲乙丙丁戊', 'abcdefghij'.repeat(10)]
  expect(await read(chars, 60)).toEqual({ missing: [], cut: 0 })
  expect(await read(chars, 40)).toEqual({ missing: [5], cut: 0 })
  expect(await read(word, 1000)).toEqual({ missing: [], cut: 0 })
  expect(await read(word, 60)).toEqual({ missing: [], cut: 1 })
})

/** paragraphs of several lines, so that page ends fall inside them */
const upright = (tag: string, count: number, repeat = 5) =>
  Array.from({ length: count }, (_, i) =>
    p(`${tag} ${i} ${'縦書きの 文章です。 上から 下へ 進みます。 '.repeat(repeat * 4)}`),
  ).join('')
/** the same with space above and below each */
const spaced = (tag: string, count: number) =>
  Array.from({ length: count }, (_, i) =>
    p(
      `${tag} ${i} ${'縦書きの 文章です。 上から 下へ 進みます。 '.repeat(12)}`,
      '<w:spacing w:before="480" w:after="160"/>',
    ),
  ).join('')
/** with years, and without: only there may a stop hang at a line's end */
const chinese = (count: number) =>
  [
    '辛亥革命发生在1911年，推翻了清朝。民国于1912年成立，史称「共和」。',
    '古人写字从上到下，从右到左。书页也这样翻，今天还有人这样排书。',
  ]
    .map((text) => p(text.repeat(6), '<w:jc w:val="both"/>'))
    .join('')
    .repeat(count / 2)
/**
 * whole on a sheet or over a page end: each line of 25 characters is full before its stop, which
 * hangs, whether the font sets them 1 em apart or up to 1.03 (a Mac's: 1.02)
 */
const hanging = (text: string) =>
  p(`${text.repeat(2).slice(0, 25)}。`.repeat(9), '<w:jc w:val="both"/>')
    .replace('<w:r>', '<w:r><w:rPr><w:sz w:val="54"/></w:rPr>')
    .repeat(5)
/** How many stops hang at a line's end on the sheets. */
const hungStops = (body: Element) =>
  Array.from(body.querySelectorAll('.pagination-preview .doc-vert-block .doc-cjkhang')).filter(
    (el) => el.textContent === '。',
  ).length
/** How many of them a sheet shows on its footnotes: the ink stands behind the line's end. */
const stopsOnNotes = (body: Element) =>
  Array.from(body.querySelectorAll('.pagination-preview .pv-page')).flatMap((sheet) => {
    const notes = sheet.querySelector('.pv-footnotes')?.getBoundingClientRect()
    if (!notes) return []
    return Array.from(sheet.querySelectorAll('.doc-vert-block .doc-cjkhang')).filter((el) => {
      const stop = el.getBoundingClientRect()
      const block = el.closest('.doc-vert-block')!
      const style = getComputedStyle(block)
      if (el.textContent !== '。' || style.visibility !== 'visible') return false
      // the lines of the page before or after are clipped
      const clip = /^inset\((.+)\)$/.exec(style.clipPath)?.[1].split(' ').map(parseFloat)
      const room = block.getBoundingClientRect()
      const [right, left] = clip ? [clip[1], clip[3] ?? clip[1]] : [0, 0]
      const middle = (stop.left + stop.right) / 2
      if (middle < room.left + left || middle > room.right - right) return false
      const em = parseFloat(getComputedStyle(el).fontSize)
      return (
        Math.min(stop.right, notes.right) - Math.max(stop.left, notes.left) > 1 &&
        stop.top + em > notes.top &&
        stop.top - em < notes.bottom
      )
    })
  }).length
/** The vertical stops and brackets on the sheets that lie on the next character of their line. */
function crowdedCharacters(body: Element): string[] {
  const crowded: string[] = []
  for (const block of body.querySelectorAll('.pagination-preview p.doc-vert-block')) {
    const texts = document.createTreeWalker(block, NodeFilter.SHOW_TEXT)
    const range = document.createRange()
    let last: { char: string; box: DOMRect } | null = null
    while (texts.nextNode()) {
      const text = texts.currentNode as Text
      const em = parseFloat(getComputedStyle(text.parentElement!).fontSize)
      for (let at = 0; at < text.length; at++) {
        range.setStart(text, at)
        range.setEnd(text, at + 1)
        const [char, box] = [text.data[at], range.getBoundingClientRect()]
        // the space after a stop that hangs at a line's end has no place of its own
        if (!char.trim()) continue
        const across = last
          ? Math.abs(box.left + box.right - last.box.left - last.box.right) / 2
          : em
        const room = last ? Math.abs(box.top - last.box.top) : em
        if (last && '，。、」'.includes(last.char) && across < 0.6 * em && room < 0.4 * em)
          crowded.push(`${last.char}${char}`)
        last = { char, box }
      }
    }
  }
  return crowded
}
interface Vertical {
  body: string
  direction?: string
  landscape?: boolean
  pictures?: number
  /** stops hang at the ends of its lines */
  hangs?: true
  /** type into a line that the canvas shows on the paragraph's second page */
  typed?: true
  /** the canvas may show it on other pages than the sheets (docs-vertical-text.md, Known gaps) */
  canvasDiffers?: true
  /** the texts of its footnotes, 1, 2, 3… */
  notes?: string[]
  /** further properties of its section */
  section?: string
  /** it ends the document */
  last?: true
}
// only characters Simplified Chinese has too: GitHub's machine draws others in WenQuanYi Zen Hei,
// whose vertical glyphs have no height
const NOTE = '注文は小さい字、面の左の端に立ち、本文を覆ってはならない。'
/** paragraphs with footnote marks, from `first` on, at their ends */
const noted = (tag: string, count: number, first = 1) =>
  Array.from({ length: count }, (_, i) =>
    upright(`${tag}${i}`, 1).replace('</w:p>', `${mark(first + i)}</w:p>`),
  ).join('')
/** a short paragraph with footnote mark 1, 2, 3… after each: no stop hangs in a paragraph with a mark */
const marked = (body: string) => {
  let id = 0
  return body.replaceAll('</w:p>', () => `</w:p>${p('注', '', mark(++id))}`)
}
const twoColumns = '<w:cols w:num="2" w:space="720"/>'
const afterLongNote: Vertical = {
  body: upright('Before', 1) + noted('Noted', 1) + upright('Long', 3, 11),
  notes: [NOTE.repeat(75)],
}
const VERTICAL: Record<string, Vertical> = {
  'paragraphs that run over page ends': { body: upright('Upright', 14) },
  'landscape pages, filled further than they are high': {
    body: upright('Upright', 14),
    landscape: true,
  },
  'Chinese without spaces, justified, with stops and years': { body: chinese(12) },
  'Chinese with stops that hang at the ends of lines': {
    body: hanging('古人写字从上到下从右到左今天还有人这样排版'),
    hangs: true,
  },
  'Japanese with stops that hang at the ends of lines from the left': {
    body: hanging('むかしの人は上から下へ字をならべて本をつくりました'),
    direction: 'btLr',
    hangs: true,
  },
  'a paragraph longer than two pages': {
    body: upright('Upright', 1, 40) + upright('After', 3),
    typed: true,
  },
  'lines from the left': { body: upright('Upright', 14), direction: 'btLr' },
  'paragraphs with space above them, after horizontal text and after a picture': {
    canvasDiffers: true,
    body:
      lines('First', 10) +
      `<w:p><w:pPr>${sectPr(false)}</w:pPr></w:p>` +
      spaced('Before', 3) +
      `<w:p>${picture(160, 60, 200, 'wrapNone')}</w:p>` +
      spaced('After', 8),
    pictures: 1,
  },
  'a table between paragraphs': {
    canvasDiffers: true,
    body: upright('Before', 3) + table('Cell', 30, 6000, '') + upright('After', 4),
  },
  // long enough for sheets that hold only the text near them (shouldPruneClones)
  'many paragraphs with space above them': {
    canvasDiffers: true,
    body: lines('First', 40) + `<w:p><w:pPr>${sectPr(false)}</w:pPr></w:p>` + spaced('Many', 60),
  },
  'a paragraph with words of its own beside a text box': {
    body:
      upright('Before', 3) +
      p(
        `Anchor ${'縦書きの 文章です。 上から 下へ 進みます。 '.repeat(8)}`,
        '',
        textBox('Boxed words', 120, 60, 20),
      ) +
      upright('After', 8),
  },
  footnotes: { body: noted('Noted', 10), notes: Array(10).fill(NOTE.repeat(3)) },
  'footnotes on landscape pages': {
    body: noted('Noted', 10),
    notes: Array(10).fill(NOTE.repeat(3)),
    landscape: true,
  },
  'footnotes beside lines from the left': {
    body: noted('Noted', 10),
    notes: Array(10).fill(NOTE.repeat(3)),
    direction: 'btLr',
  },
  'footnotes on the last page of the document': {
    body: noted('Noted', 9),
    notes: Array(9).fill(NOTE.repeat(3)),
    last: true,
  },
  'a footnote of half a page': {
    body: upright('Before', 2) + noted('Noted', 1) + upright('After', 6) + noted('Second', 1, 2),
    notes: [NOTE.repeat(35), NOTE],
  },
  'a footnote longer than two pages': {
    body: upright('Before', 2) + noted('Noted', 2) + upright('After', 6) + noted('Third', 1, 3),
    notes: [NOTE.repeat(180), NOTE.repeat(3), NOTE],
  },
  'a footnote longer than two pages at the end': {
    body: upright('Before', 2) + noted('Noted', 1),
    notes: [NOTE.repeat(180)],
    last: true,
  },
  'a paragraph with no room beside the end of a long footnote': afterLongNote,
  'a paragraph with no room beside the end of a long footnote, from the left': {
    ...afterLongNote,
    direction: 'btLr',
  },
  'stops that hang at the ends of lines, and footnotes': {
    body: marked(hanging('古人写字从上到下从右到左今天还有人这样排版')),
    notes: Array(5).fill(NOTE.repeat(3)),
    hangs: true,
  },
  'stops that hang at the ends of lines from the left, and footnotes': {
    body: marked(hanging('むかしの人は上から下へ字をならべて本をつくりました')),
    notes: Array(5).fill(NOTE.repeat(3)),
    direction: 'btLr',
    hangs: true,
  },
  'two columns': {
    body: upright('Bands', 14, 6),
    section: twoColumns,
  },
  'two columns with footnotes, after one without a page break': {
    body:
      noted('One', 2) +
      `<w:p><w:pPr>${sectPr(false).replace('</w:sectPr>', '<w:textDirection w:val="tbRl"/></w:sectPr>')}</w:pPr></w:p>` +
      noted('Two', 10, 3),
    notes: Array(12).fill(NOTE),
    section: `<w:type w:val="continuous"/>${twoColumns}`,
  },
  'two columns with a footnote longer than a page, from the left': {
    ...afterLongNote,
    direction: 'btLr',
    section: twoColumns,
  },
  'a picture and a text box over the text': {
    pictures: 1,
    body:
      upright('Before', 3) +
      `<w:p>${picture(160, 60, 200, 'wrapNone')}</w:p>` +
      `<w:p>${textBox('Boxed words', 120, 60, 20)}</w:p>` +
      upright('After', 5),
  },
}
/**
 * The lines of vertical text on the sheets that cannot be read as they stand, though every word is
 * there: outside the page's margins (one inch), squeezed or stretched, or over another line.
 */
function misdrawnVerticalLines(body: Element): string[] {
  const INCH = 96
  const faults: string[] = []
  let seen = 0
  // the Print dialog keeps the preview hidden behind it, and with it the notes
  const preview = body.querySelector<HTMLElement>('.pagination-preview')!
  const { visibility } = preview.style
  preview.style.visibility = 'visible'
  preview.querySelectorAll('.pv-page').forEach((sheet, number) => {
    const page = sheet.getBoundingClientRect()
    const lines: { box: DOMRect; text: string }[] = []
    for (const block of sheet.querySelectorAll(
      '.pv-content > .doc-vert-block, .doc-vert-notes .pv-footnote',
    )) {
      if (getComputedStyle(block).visibility !== 'visible') continue
      const clip = /^inset\((.+)\)$/.exec(getComputedStyle(block).clipPath)?.[1].split(' ')
      const room = block.getBoundingClientRect()
      const [right, left] = clip ? [parseFloat(clip[1]), parseFloat(clip[3] ?? clip[1])] : [0, 0]
      const texts = document.createTreeWalker(block, NodeFilter.SHOW_TEXT)
      while (texts.nextNode()) {
        const text = texts.currentNode as Text
        const host = text.parentElement!
        // a box over the text keeps its own direction and may cover it
        if (!text.data.trim() || host.closest('.doc-textbox, .doc-move-handle')) continue
        const range = document.createRange()
        range.selectNodeContents(text)
        const em = parseFloat(getComputedStyle(host).fontSize)
        for (const box of range.getClientRects()) {
          const middle = (box.left + box.right) / 2
          // another sheet's lines of a paragraph that runs over a page end
          if (middle < room.left + left || middle > room.right - right) continue
          const at = `sheet ${number + 1} "${text.data.slice(0, 12)}"`
          seen += 1
          if (box.width < 0.8 * em || box.width > 2.5 * em)
            faults.push(`${at}: ${box.width / em} em thick`)
          const out = Math.max(
            page.left + INCH - box.left,
            box.right - page.right + INCH,
            // the first letter would be clipped
            page.top + INCH - box.top + 1.8,
            box.bottom - page.bottom + INCH,
          )
          // a substitute font's box can be taller than its line's: on a Mac by 0.093 em, white
          if (out > Math.max(3, em / 10)) faults.push(`${at}: ${out} px outside the margins`)
          for (const other of lines) {
            const across = Math.min(box.right, other.box.right) - Math.max(box.left, other.box.left)
            const along = Math.min(box.bottom, other.box.bottom) - Math.max(box.top, other.box.top)
            if (across > 0.4 * em && along > 1) faults.push(`${at}: over "${other.text}"`)
          }
          lines.push({ box, text: text.data.slice(0, 12) })
        }
      }
    }
  })
  preview.style.visibility = visibility
  return seen > 0 ? faults : ['no vertical line on any sheet']
}

/**
 * Where every tenth character of the vertical paragraphs stands, as page, x and y on it: on the
 * canvas, whose pages lie between its page gaps, or on the sheets.
 */
function verticalPlaces(body: Element, where: 'canvas' | 'sheets'): Record<string, number[]> {
  const INCH = 96
  const canvas = body.querySelector('.editor-scroll .doc-page')!
  // the measured space above a page's first block stands below the gap
  const leadOf = (gap: Element) =>
    gap.nextElementSibling ? parseFloat(getComputedStyle(gap.nextElementSibling).marginTop) || 0 : 0
  const start = canvas.getBoundingClientRect()
  const pages: { root: Element; left: number; top: number }[] =
    where === 'canvas'
      ? [
          start.top,
          ...Array.from(
            canvas.querySelectorAll('.page-gap'),
            (gap) => gap.getBoundingClientRect().bottom + leadOf(gap) - INCH,
          ),
        ].map((top) => ({ root: canvas, left: start.left, top }))
      : Array.from(body.querySelectorAll('.pagination-preview .pv-page'), (root) => {
          const { left, top } = root.getBoundingClientRect()
          return { root, left, top }
        })
  const places: Record<string, number[]> = {}
  for (const root of new Set(pages.map((page) => page.root)))
    for (const block of root.querySelectorAll<HTMLElement>('p.doc-vert-block')) {
      const style = getComputedStyle(block)
      if (style.visibility !== 'visible') continue
      const clip = /^inset\((.+)\)$/.exec(style.clipPath)?.[1].split(' ')
      const room = block.getBoundingClientRect()
      const [right, left] = clip ? [parseFloat(clip[1]), parseFloat(clip[3] ?? clip[1])] : [0, 0]
      const texts = document.createTreeWalker(block, NodeFilter.SHOW_TEXT)
      // counted over the whole paragraph, as the canvas splits a text where a page ends
      let before = 0
      while (texts.nextNode()) {
        const text = texts.currentNode as Text
        if (text.parentElement!.closest('.ProseMirror-widget')) continue
        for (let at = (10 - (before % 10)) % 10; at < text.length; at += 10) {
          const range = document.createRange()
          range.setStart(text, at)
          range.setEnd(text, at + 1)
          const box = range.getBoundingClientRect()
          const middle = (box.left + box.right) / 2
          if (box.height === 0) continue
          if (clip && (middle < room.left + left || middle > room.right - right)) continue
          const page = pages.map((p) => p.root === root && p.top <= box.top + 1).lastIndexOf(true)
          places[`${block.dataset.idx}:${before + at}`] = [
            page,
            middle - pages[page].left,
            box.top - pages[page].top,
          ]
        }
        before += text.length
      }
    }
  return places
}

/** Page, place and size of each area of vertical footnotes, on the canvas or on the sheets. */
function verticalNotePlaces(body: Element, where: 'canvas' | 'sheets'): number[][] {
  const INCH = 96
  const from = (area: Element, page: number, left: number, top: number) => {
    const box = area.getBoundingClientRect()
    return [page, box.left - left, box.top - top, box.width, box.height].map(Math.round)
  }
  if (where === 'sheets')
    return Array.from(body.querySelectorAll('.pagination-preview .pv-page')).flatMap((sheet, i) => {
      const { left, top } = sheet.getBoundingClientRect()
      return Array.from(sheet.querySelectorAll('.pv-footnotes'), (area) => from(area, i, left, top))
    })
  const canvas = body.querySelector('.editor-scroll .doc-page')!
  const start = canvas.getBoundingClientRect()
  const gaps = [...canvas.querySelectorAll('.page-gap')]
  const tops = [start.top, ...gaps.map((gap) => gap.getBoundingClientRect().bottom - INCH)]
  const places = gaps.flatMap((gap, i) =>
    Array.from(gap.querySelectorAll('.page-gap-notes'), (area) =>
      from(area, i, start.left, tops[i]),
    ),
  )
  for (const area of body.querySelectorAll('.editor-scroll .page-footnotes-anchored'))
    places.push(from(area, tops.length - 1, start.left, tops.at(-1)!))
  return places
}

for (const mac of [false, true])
  test(`Docs arrow keys in vertical text go along the line and to the next line, not to the next page${mac ? ', on a Mac' : ''}`, async ({
    page,
    browserName,
  }) => {
    test.skip(!mac && browserName === 'webkit', "WebKit's own keys go to the next line")
    // on a Mac the editor moves the caret itself (docs-vertical-text.md)
    if (mac)
      await page.addInitScript(() => {
        const as = (name: string, get: () => unknown) =>
          Object.defineProperty(navigator, name, { get, configurable: true })
        as('platform', () => 'MacIntel')
        as('userAgentData', () => undefined)
      })
    await fallbackFileApis(page)
    await page.goto('/')
    const sect = sectPr(false).replace('</w:sectPr>', '<w:textDirection w:val="tbRl"/></w:sectPr>')
    const docs = await openBody(
      page,
      `${chinese(12)}<w:p><w:pPr>${sect}</w:pPr></w:p>${lines('Last again', 45)}`,
      sectPr(false),
    )
    const canvas = docs.locator('.editor-scroll .tiptap').first()
    const first = canvas.locator(':scope > p.doc-vert-block').first()
    await expect(canvas.locator('.page-gap').first()).toBeAttached()
    // the native gap Chromium misplaces the character after an upright number with
    const autospace = (el: Element) => getComputedStyle(el).getPropertyValue('text-autospace')
    expect(await first.evaluate(autospace)).toMatch(/^(no-autospace)?$/)
    expect(await canvas.locator(':scope > p').last().evaluate(autospace)).toMatch(/^(normal)?$/)
    await expect(first).toHaveCSS('writing-mode', 'vertical-rl')
    /** the caret's place in the first paragraph, -1 outside it */
    const caret = () =>
      first.evaluate((el) => {
        const { focusNode, focusOffset } = getSelection()!
        if (!focusNode || !el.contains(focusNode)) return -1
        const range = document.createRange()
        range.setStart(el, 0)
        range.setEnd(focusNode, focusOffset)
        return range.toString().length
      })
    await first.click()
    await expect.poll(caret).toBeGreaterThan(20)
    const start = await caret()
    await page.keyboard.press('ArrowDown')
    await expect.poll(caret).toBe(start + 1)
    await page.keyboard.press('ArrowUp')
    await expect.poll(caret).toBe(start)
    await page.keyboard.press('ArrowRight')
    await expect.poll(caret).toBeLessThan(start - 20)
    await page.keyboard.press('ArrowLeft')
    await expect.poll(caret).toBe(start)
  })

// The only case whose lines carried over a page have a font size of their own and run from the
// right: WebKit paints them in their place, but getClientRects() gives their sideways shift with
// the wrong sign (docs-vertical-text.md, Known gaps).
const WEBKIT_MISREPORTS = 'stops that hang at the ends of lines, and footnotes'

for (const [name, kind] of Object.entries(VERTICAL)) {
  const { body, direction = 'tbRl', landscape = false, pictures: drawn = 0 } = kind
  test(`Docs prints every word once in a document with vertical text: ${name}`, async ({
    page,
    browserName,
  }) => {
    await fallbackFileApis(page)
    await page.goto('/')
    const sect = sectPr(landscape).replace(
      '</w:sectPr>',
      `${kind.section ?? ''}<w:textDirection w:val="${direction}"/></w:sectPr>`,
    )
    const docs = kind.last
      ? await openBody(
          page,
          `${lines('First', 5)}<w:p><w:pPr>${sectPr(landscape)}</w:pPr></w:p>` +
            `${p('Last again line 45')}${body}`,
          sect,
          kind.notes,
        )
      : await openBody(
          page,
          `${body}<w:p><w:pPr>${sect}</w:pPr></w:p>${lines('Last again', 45)}`,
          sectPr(landscape),
          kind.notes,
        )
    const canvas = docs.locator('.editor-scroll .tiptap').first()
    await expect(canvas.locator(':scope > .doc-vert-block').first()).toBeAttached()
    if (kind.typed) {
      // inside the page's first line: text typed at its start may still fit the line before it
      const moved = canvas.locator('.page-gap-tail', { hasText: '縦書きの' }).first()
      const position = await moved.evaluate((el) => {
        const [line, box] = [el.getClientRects()[0], el.getBoundingClientRect()]
        return { x: line.x + line.width / 2 - box.x, y: line.y - box.y + line.height / 2 }
      })
      await moved.click({ position })
      await page.keyboard.insertText('TYPED')
      const tail = async () => (await canvas.locator('.page-gap-tail').allTextContents()).join('')
      await expect.poll(tail).toContain('TYPED')
    }
    // read before printing, as the canvas has no page gaps meanwhile, and once it stands still
    let onCanvas: Record<string, number[]> = {}
    const settled = async () => {
      const was = JSON.stringify(onCanvas)
      onCanvas = await docs.locator('body').evaluate(verticalPlaces, 'canvas' as const)
      return JSON.stringify(onCanvas) === was
    }
    await expect.poll(settled, { intervals: [500] }).toBe(true)
    const notesOnCanvas = await docs.locator('body').evaluate(verticalNotePlaces, 'canvas' as const)
    await canvas.press('ControlOrMeta+p')
    await expect(docs.locator('.pv-page').first()).toBeAttached()
    await expect
      .poll(async () => {
        const { missing, cut, doubled } = await docs.locator('body').evaluate(readPrintedText)
        return { missing, cut, doubled }
      })
      .toEqual({ missing: [], cut: [], doubled: [] })
    if (kind.hangs) expect(await docs.locator('body').evaluate(hungStops)).toBeGreaterThan(20)
    expect(await docs.locator('body').evaluate(stopsOnNotes)).toBe(0)
    expect(await docs.locator('body').evaluate(misdrawnVerticalLines)).toEqual([])
    expect(await docs.locator('body').evaluate(crowdedCharacters)).toEqual([])
    if (kind.notes) {
      const { noteText } = await docs.locator('body').evaluate(readPrintedText)
      const all = kind.notes.map((text, i) => `${i + 1}${text}`).join('')
      expect(noteText.join('').replaceAll(' ', '')).toBe(all)
      const onSheets = await docs.locator('body').evaluate(verticalNotePlaces, 'sheets' as const)
      expect(onSheets.length).toBeGreaterThan(0)
      const far = onSheets.flat().map((at, i) => Math.abs(at - (notesOnCanvas.flat()[i] ?? 1e4)))
      expect(Math.max(...far), JSON.stringify([onSheets, notesOnCanvas])).toBeLessThan(4)
    }
    // the canvas shows each line on the same page, at the same place
    const apart = async () => {
      const onSheets = await docs.locator('body').evaluate(verticalPlaces, 'sheets' as const)
      expect(Object.keys(onSheets).length).toBeGreaterThan(50)
      return Object.entries(onSheets)
        .filter(([at, [page, x, y]]) => {
          const [p, cx, cy] = onCanvas[at] ?? [-1, 0, 0]
          return p !== page || Math.abs(cx - x) > 3 || Math.abs(cy - y) > 4
        })
        .map(
          ([at, place]) =>
            `${at}: sheet ${place.map(Math.round)}, canvas ${onCanvas[at]?.map(Math.round)}`,
        )
        .slice(0, 8)
    }
    const misreported = browserName === 'webkit' && name === WEBKIT_MISREPORTS
    if (!kind.canvasDiffers && !misreported) await expect.poll(apart).toEqual([])
    // every sheet draws only what belongs to it, a picture too, which has no words to count
    const pictures = docs.locator('.pagination-preview .pv-content > .doc-img-float')
    const shown = () =>
      pictures.evaluateAll(
        (all) => all.filter((el) => getComputedStyle(el).visibility === 'visible').length,
      )
    await expect.poll(shown).toBe(drawn)
  })
}

test('Docs hangs no stop under the digits, Latin letters or spaces after it', async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
  const text =
    '第2阶段为开发，3月5日开会。请用Chrome打开网页，按Ctrl+S保存。 2025年增长8.3%，他想了很久……'
  const body = Array.from({ length: 80 }, (_, i) =>
    p('字'.repeat(i % 40) + text.repeat(3 + (i % 3)), '<w:jc w:val="both"/>'),
  ).join('')
  const docs = await openBody(page, body + p('Last again line 45'), sectPr(false))
  const canvas = docs.locator('.editor-scroll .tiptap').first()
  await expect.poll(() => canvas.locator('.doc-cjkhang').count()).toBeGreaterThan(10)
  // where every stop hangs at a line's end, a lost space behind it covers nothing
  const space = (el: Element) => parseFloat(getComputedStyle(el, '::after').wordSpacing)
  expect(await canvas.locator('.doc-cjkhang').first().evaluate(space)).toBeGreaterThan(10)
  const covered = () =>
    canvas.evaluate((root) => {
      const range = document.createRange()
      return [...root.querySelectorAll('p')].flatMap((block) => {
        const out: string[] = []
        const texts = document.createTreeWalker(block, NodeFilter.SHOW_TEXT)
        let stop: DOMRect | null = null
        while (texts.nextNode()) {
          const node = texts.currentNode as Text
          for (let at = 0; at < node.length; at++) {
            if (!node.data[at].trim()) continue
            range.setStart(node, at)
            range.setEnd(node, at + 1)
            const box = range.getBoundingClientRect()
            if (stop && Math.abs(box.top - stop.top) < stop.height / 2 && box.left - stop.left < 5)
              out.push(node.data.slice(at, at + 5))
            stop = node.parentElement!.closest('.doc-cjkhang') ? box : null
          }
        }
        return out
      })
    })
  await expect.poll(covered).toEqual([])
})

/** the space on each sheet from the lowest line or row to see down to the notes, where it has both */
const roomAboveNotes = (body: Element) => {
  // hidden behind the Print dialog, as in misdrawnVerticalLines
  body.querySelector<HTMLElement>('.pagination-preview')!.style.visibility = 'visible'
  return Array.from(body.querySelectorAll('.pv-page'), (sheet) => {
    const notes = sheet.querySelector('.pv-footnotes')
    if (!notes) return Infinity
    const bottoms = Array.from(sheet.querySelectorAll('.pv-clip'), (clip) => {
      const window = clip.getBoundingClientRect()
      return Array.from(clip.querySelectorAll('p'))
        .filter((el) => getComputedStyle(el).visibility === 'visible')
        .map((el) => el.getBoundingClientRect())
        .filter(({ top, bottom }) => top >= window.top - 1 && bottom <= window.bottom + 1)
        .map(({ bottom }) => bottom)
    })
    return Math.round(notes.getBoundingClientRect().top - Math.max(...bottoms.flat()))
  }).filter(Number.isFinite)
}

// at most 54 rows: a table that is taller than a page in any case is not floated (to-pm.ts)
const headed = (tag: string, rows: number, width = 4000, place = floatRight) =>
  table(tag, rows, width, place).replace('<w:tr>', '<w:tr><w:trPr><w:tblHeader/></w:trPr>')
for (const [name, body, notes] of [
  ['that repeats its header', lines('Before', 12) + headed('Row', 30) + lines('Beside', 60), 0],
  [
    'that repeats its header, over three pages',
    lines('Before', 5) + headed('Row', 54) + lines('Beside', 60),
    0,
  ],
  [
    'with footnotes in its rows',
    lines('Before', 5) +
      headed('Row', 54).replace(/Row (10|30|50) a<\/w:t><\/w:r>/g, (cell, row) =>
        cell.concat(mark([10, 30, 50].indexOf(Number(row)) + 1)),
      ) +
      lines('Beside', 60),
    3,
  ],
  [
    'behind another one at the same paragraph',
    lines('Before', 5) + headed('Row', 50) + headed('Next', 50) + lines('Beside', 60),
    0,
  ],
] as const)
  test(`Docs prints every word once beside a floating table ${name}`, async ({ page }) => {
    await fallbackFileApis(page)
    await page.goto('/')
    const texts = Array.from({ length: notes }, () => NOTE.repeat(12))
    const docs = await openBody(page, body + p('Last again line 45'), sectPr(false), texts)
    await docs.locator('.editor-scroll .tiptap').first().press('ControlOrMeta+p')
    // the rows of the last part stand apart from the text, below their header
    await expect(docs.locator('.pv-page .pv-table').first()).toBeAttached()
    // a tagged PDF reads a repeated header once
    await expect(docs.locator('.pv-repeated-rows .pv-table').first()).toBeAttached()
    await expect
      .poll(async () => {
        const { missing, cut, doubled } = await docs.locator('body').evaluate(readPrintedText)
        return { missing, cut, doubled }
      })
      .toEqual({ missing: [], cut: [], doubled: [] })
    const { noteText } = await docs.locator('body').evaluate(readPrintedText)
    expect(noteText.join('').replaceAll(' ', '')).toBe(
      texts.map((text, i) => `${i + 1}${text}`).join(''),
    )
    const rooms = await docs.locator('body').evaluate(roomAboveNotes)
    expect(rooms.length).toBeGreaterThanOrEqual(notes)
    for (const room of rooms) expect(room).toBeGreaterThanOrEqual(0)
  })

const inColumns = sectPr(false).replace('</w:sectPr>', `${twoColumns}</w:sectPr>`)
const inColumn = floatRight.replace('"margin" w:tblpX="5026"', '"text" w:tblpX="1"')
/** marks footnotes 1, 2, 3 in the lines `at` */
const markedLines = (body: string, at: number[]) =>
  at.reduce(
    (xml, line, i) =>
      xml.replace(new RegExp(`( line ${line} must.*?)</w:p>`), `$1${mark(i + 1)}</w:p>`),
    body,
  )
for (const [name, body, notes, endnotes] of [
  ['above footnotes', markedLines(lines('Column', 200), [3, 60, 110]), 3, 0],
  [
    'that a table row is cut over',
    table('Row', 1, 4000, '').replace(/<w:p>/, lines('Cell', 60) + '<w:p>') + lines('After', 60),
    0,
    0,
  ],
  [
    'beside a floating table',
    lines('Before', 20) + headed('Row', 50, 2000, inColumn) + lines('Beside', 90),
    0,
    0,
  ],
  [
    'before endnotes',
    lines('Column', 80) + p('Noted').replace('</w:p>', `${endMark(1)}</w:p>`),
    0,
    1,
  ],
] as const)
  test(`Docs prints every word once in two columns ${name}`, async ({ page }) => {
    await fallbackFileApis(page)
    await page.goto('/')
    const texts = Array.from({ length: notes }, () => NOTE.repeat(8))
    const ends = Array.from({ length: endnotes }, () => NOTE.repeat(40))
    const all = body + p('Last again line 45')
    const docs = await openBody(page, all, inColumns, texts, ends)
    await docs.locator('.editor-scroll .tiptap').first().press('ControlOrMeta+p')
    await expect(docs.locator('.pv-page').nth(1)).toBeAttached()
    await expect
      .poll(async () => {
        const { missing, cut, doubled, noteText } = await docs
          .locator('body')
          .evaluate(readPrintedText)
        return { missing, cut, doubled, notes: noteText.join('').replaceAll(' ', '') }
      })
      .toEqual({
        missing: [],
        cut: [],
        doubled: [],
        // endnotes count in small Roman numerals
        notes: [
          ...texts.map((text, i) => `${i + 1}${text}`),
          ...ends.map((text) => `i${text}`),
        ].join(''),
      })
    for (const room of await docs.locator('body').evaluate(roomAboveNotes))
      expect(room).toBeGreaterThanOrEqual(0)
  })

// each of the three directions after each: the paragraph with the note stands at every border
const DIRECTIONS = ['', '', 'tbRl', 'tbRl', 'btLr', 'btLr', '', 'btLr', 'tbRl', '']
for (const [name, long] of [
  ['footnotes', 3],
  ['footnotes that go on on the next page', 75],
] as const)
  test(`Docs prints every word once where sections of every two directions meet at ${name}`, async ({
    page,
  }) => {
    test.slow()
    await fallbackFileApis(page)
    await page.goto('/')
    const body = DIRECTIONS.map((direction, i) => {
      const turned = direction && `<w:textDirection w:val="${direction}"/>`
      const words = direction
        ? upright(`Up${i}`, 1, 8) + noted(`Noted${i}`, 1, i + 1)
        : lines(`Level${i}`, 6) + p(`Noted${i} ${LONG}`).replace('</w:p>', `${mark(i + 1)}</w:p>`)
      const sect = sectPr(false).replace('</w:sectPr>', `${turned}</w:sectPr>`)
      return `${words}<w:p><w:pPr>${sect}</w:pPr></w:p>`
    }).join('')
    const notes = DIRECTIONS.map(() => NOTE.repeat(long))
    const docs = await openBody(page, body + p('Last again line 45'), sectPr(false), notes)
    const canvas = docs.locator('.editor-scroll .tiptap').first()
    await expect(canvas.locator(':scope > .doc-vert-block').first()).toBeAttached()
    await canvas.press('ControlOrMeta+p')
    await expect(docs.locator('.pv-page').first()).toBeAttached()
    const read = () => docs.locator('body').evaluate(readPrintedText)
    await expect
      .poll(async () => {
        const { missing, cut, doubled } = await read()
        return { missing, cut, doubled }
      })
      .toEqual({ missing: [], cut: [], doubled: [] })
    expect(await docs.locator('body').evaluate(misdrawnVerticalLines)).toEqual([])
    const { noteText } = await read()
    const all = notes.map((text, i) => `${i + 1}${text}`).join('')
    expect(noteText.join('').replaceAll(' ', '')).toBe(all)
  })
