// SPDX-License-Identifier: Apache-2.0
// One small edit of a shape changes only that in the file (docs/spec/pptx-mapping.md, Saving
// onto the original): what Slides does not hold (theme colours, styles, alternative text,
// placeholders, languages, animations) stays. Built after the real files an edit of every kind
// was measured on.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import {
  routeConnectors,
  type CanvasElement,
  type GroupElement,
  type Page,
  type TableElement,
  type TextElement,
  type TextParagraph,
} from '@gladoffice/artboard/model'
import { importPptx, savePptxOnto, type PptxBase } from '../src/index'

const SLIDE = 'ppt/slides/slide1.xml'
const DECK = resolve(import.meta.dirname, '../../../fixtures/generated/chart-deck.pptx')

const label = (id: number, name: string) =>
  `<p:cNvPr id="${id}" name="${name}" descr="What it shows"><a:extLst><a:ext uri="{FF2B5EF4-FFF2-40B4-BE49-F238E27FC236}">` +
  '<a16:creationId xmlns:a16="http://schemas.microsoft.com/office/drawing/2014/main" id="{11111111-2222-3333-4444-555555555555}"/>' +
  '</a:ext></a:extLst></p:cNvPr>'
const frame = (x: number, y: number, cx: number, cy: number, tag = 'a') =>
  `<${tag}:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${cx}" cy="${cy}"/></${tag}:xfrm>`
const STYLE =
  '<p:style><a:lnRef idx="2"><a:schemeClr val="accent1"><a:shade val="50000"/></a:schemeClr></a:lnRef>' +
  '<a:fillRef idx="1"><a:schemeClr val="accent1"/></a:fillRef><a:effectRef idx="0"><a:schemeClr val="accent1"/></a:effectRef>' +
  '<a:fontRef idx="minor"><a:schemeClr val="lt1"/></a:fontRef></p:style>'
const run = (text: string, props = '') =>
  `<a:r><a:rPr lang="de-DE" altLang="en-US"${props}/><a:t>${text}</a:t></a:r>`

const shape = (body = '') =>
  `<p:sp><p:nvSpPr>${label(40, 'Rounded')}<p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${frame(914400, 3657600, 3657600, 914400)}` +
  '<a:prstGeom prst="roundRect"><a:avLst/></a:prstGeom><a:solidFill><a:schemeClr val="accent2"><a:lumMod val="75000"/></a:schemeClr></a:solidFill>' +
  `<a:ln w="19050"><a:solidFill><a:schemeClr val="tx2"/></a:solidFill></a:ln></p:spPr>${STYLE}${body}</p:sp>`
const TEXT_IN_SHAPE = shape(
  `<p:txBody><a:bodyPr rtlCol="0" anchor="ctr"/><a:lstStyle/><a:p><a:pPr algn="ctr"/>${run('Plan ')}${run('for 2027')}</a:p></p:txBody>`,
)
const TITLE =
  `<p:sp><p:nvSpPr>${label(40, 'Title 1')}<p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr>` +
  `<p:spPr>${frame(914400, 3657600, 7315200, 914400)}</p:spPr><p:txBody><a:bodyPr><a:normAutofit fontScale="92500"/></a:bodyPr><a:lstStyle/>` +
  `<a:p>${run('First line')}<a:br><a:rPr lang="de-DE"/></a:br>${run('Page ')}<a:fld id="{B6F15528-21DE-4FAA-801E-634DDDAF4B2B}" type="slidenum">` +
  `<a:rPr lang="de-DE"/><a:t>1</a:t></a:fld>${run(' of many')}</a:p></p:txBody></p:sp>`
/** all the words of a text, linked; `savedParts` adds the relationship */
const LINKED = run('Site').replace('/><a:t>', '><a:hlinkClick r:id="rId900"/></a:rPr><a:t>')
const LINE =
  `<p:cxnSp><p:nvCxnSpPr>${label(40, 'Straight')}<p:cNvCxnSpPr/><p:nvPr/></p:nvCxnSpPr><p:spPr>${frame(914400, 3657600, 3657600, 914400)}` +
  `<a:prstGeom prst="line"><a:avLst/></a:prstGeom></p:spPr>${STYLE}</p:cxnSp>`
const cell = (text: string) =>
  `<a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p>${run(text)}</a:p></a:txBody><a:tcPr marL="45720"/></a:tc>`
const TABLE =
  `<p:graphicFrame><p:nvGraphicFramePr>${label(40, 'Table 1')}<p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr>` +
  `${frame(914400, 3657600, 7315200, 914400, 'p')}<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr firstRow="1" bandRow="1"/>` +
  `<a:tblGrid><a:gridCol w="3657600"/><a:gridCol w="3657600"/></a:tblGrid><a:tr h="457200">${cell('City')}${cell('Sales')}</a:tr>` +
  `<a:tr h="457200">${cell('Bern')}${cell('1200')}</a:tr></a:tbl></a:graphicData></a:graphic></p:graphicFrame>`
const GROUP =
  `<p:grpSp><p:nvGrpSpPr>${label(50, 'Group 1')}<p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="914400" y="3657600"/><a:ext cx="7315200" cy="1828800"/>` +
  `<a:chOff x="914400" y="3657600"/><a:chExt cx="7315200" cy="1828800"/></a:xfrm></p:grpSpPr>${TEXT_IN_SHAPE}</p:grpSp>`
/** the shape builds in by an effect PowerPoint has and Slides has not */
const TIMING =
  '<p:timing><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"/></p:par>' +
  '</p:tnLst><p:bldLst><p:bldP spid="40" grpId="0" animBg="1"/></p:bldLst></p:timing>'

/** two pictures of one pixel */
const PNG = [
  'NkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'NkYPj/HwADBwIAMCbHYQAAAABJRU5ErkJggg==',
].map(
  (end) => `data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42m${end}`,
)

type Edit = (el: CanvasElement, page: Page) => void

/** The slide's XML after each of `edits` was done to the element `xml` is imported as, and saved. */
async function saved(xml: string, ...edits: Edit[]): Promise<string> {
  const slide = strFromU8((await savedParts(xml, ...edits))[SLIDE]!)
  // from the element on: a failure shows what matters
  return slide.slice(slide.lastIndexOf('</p:graphicFrame>', slide.indexOf('What it shows')))
}

async function savedParts(xml: string, ...edits: Edit[]): Promise<Record<string, Uint8Array>> {
  const zip = unzipSync(new Uint8Array(readFileSync(DECK)))
  zip[SLIDE] = strToU8(
    strFromU8(zip[SLIDE]!)
      .replace('</p:spTree>', `${xml}</p:spTree>`)
      .replace('</p:clrMapOvr>', `</p:clrMapOvr>${TIMING}`),
  )
  const rels = SLIDE.replace('slides/', 'slides/_rels/') + '.rels'
  if (xml.includes('rId900'))
    zip[rels] = strToU8(
      strFromU8(zip[rels]!).replace(
        '</Relationships>',
        '<Relationship Id="rId900" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://example.org/a" TargetMode="External"/></Relationships>',
      ),
    )
  const bytes = zipSync(zip)
  const { doc, source } = await importPptx(bytes)
  let base: PptxBase = { bytes, source, snapshot: structuredClone(doc) }
  for (const edit of edits) {
    edit(doc.pages[0]!.elements.at(-1)!, doc.pages[0]!)
    const { notice, ...out } = await savePptxOnto(doc, base)
    expect(notice).toEqual([])
    base = { ...out, snapshot: structuredClone(doc) }
  }
  return unzipSync(base.bytes)
}

/** types `now` over `old` in the first text `el` holds */
function type(el: CanvasElement, old: string, now: string) {
  const text = (el.type === 'group' ? el.children.at(-1) : el) as CanvasElement
  if (text.type === 'group') return type(text, old, now)
  const box = text as TextElement
  expect(box.text).toContain(old)
  box.text = box.text.replace(old, now)
  for (const p of box.paragraphs ?? []) for (const r of p.runs) r.text = r.text.replace(old, now)
}

describe('one small edit of a shape changes only that in the file', () => {
  it.each([
    ['a shape', shape()],
    ['a shape with text', TEXT_IN_SHAPE],
    ['a title', TITLE],
    ['a line', LINE],
    ['a table', TABLE],
  ])('moving %s changes only its place', async (_name, xml) => {
    const slide = await saved(xml, (el) => {
      el.x += 10
      el.y += 20
    })
    expect(slide).toContain(xml.replace('x="914400" y="3657600"', 'x="977900" y="3784600"'))
    expect(slide).toContain(TIMING)
  })

  it('a wider text box, and a taller shape, get only a new size', async () => {
    const wide = await saved(TITLE, (el) => (el.width += 10))
    expect(wide).toContain(TITLE.replace('cx="7315200"', 'cx="7378700"'))
    const tall = await saved(shape(), (el) => (el.height += 10))
    expect(tall).toContain(shape().replace('cy="914400"', 'cy="977900"'))
  })

  it('a word typed into a shape with text goes into its run', async () => {
    const slide = await saved(TEXT_IN_SHAPE, (el) => type(el, '2027', '2028 & on'))
    expect(slide).toContain(TEXT_IN_SHAPE.replace('for 2027', 'for 2028 &amp; on'))
    expect(slide).toContain(TIMING)
    // a run without properties of its own gets none
    const bare = TEXT_IN_SHAPE.replace(/<a:rPr [^>]*>/g, '')
    expect(await saved(bare, (el) => type(el, '2027', '2028'))).toContain(
      bare.replace('2027', '2028'),
    )
  })

  it('a word typed into a text with a line break and a field leaves both', async () => {
    const slide = await saved(TITLE, (el) => type(el, 'many', 'ten'))
    expect(slide).toContain(TITLE.replace(' of many', ' of ten'))
  })

  it('typing before and after two fields leaves both', async () => {
    const field = (type: string, text: string) =>
      `<a:fld id="{B6F15528-21DE-4FAA-801E-634DDDAF4B2B}" type="${type}"><a:rPr lang="de-DE" altLang="en-US"/><a:t>${text}</a:t></a:fld>`
    const [date, number] = [field('datetime1', '24.12.2026'), field('slidenum', '1')]
    const box = (inner: string) =>
      shape(
        `<p:txBody><a:bodyPr rtlCol="0" anchor="ctr"/><a:lstStyle/><a:p>${inner}</a:p></p:txBody>`,
      )
    for (const between of ['', run(' of ')]) {
      const text = between ? '24.12.2026 of 1' : '24.12.20261'
      const slide = await saved(box(date + between + number), (el) => type(el, text, `a${text}1`))
      expect(slide).toContain(box(run('a') + date + between + number + run('1')))
    }
  })

  it('text that shrinks further when it is typed takes the new scale', async () => {
    const slide = await saved(TITLE, (el) => {
      type(el, 'First', 'The very first')
      Object.assign(el, { fontScale: 0.85, lnSpcReduction: 0.1 })
    })
    expect(slide).toContain(
      TITLE.replace('First', 'The very first').replace(
        'fontScale="92500"',
        'fontScale="85000" lnSpcReduction="10000"',
      ),
    )
  })

  const para = (runs: string) =>
    `<a:p><a:pPr marL="342900" indent="-342900"><a:buFont typeface="Arial"/><a:buChar char="•"/></a:pPr>${runs}</a:p>`
  const theme = (text: string) =>
    run(text, ' b="1"').replace(
      '/><a:t>',
      '><a:solidFill><a:schemeClr val="accent1"/></a:solidFill></a:rPr><a:t>',
    )
  const LIST = TITLE.replace(
    /<a:p>.*<\/a:p>/,
    `${para(run('First ') + theme('point'))}${para(run('Second'))}<a:p><a:endParaRPr lang="de-DE" sz="1200"/></a:p>`,
  )
  const lines = (el: CanvasElement) => (el as TextElement).paragraphs!

  it('Enter in a paragraph makes two of its own properties and runs', async () => {
    const slide = await saved(LIST, (el) => {
      const [first] = lines(el)
      const [a, b] = first!.runs
      lines(el).splice(
        0,
        1,
        { ...first!, runs: [{ ...a! }, { ...b!, text: 'po' }] },
        { ...first!, runs: [{ ...b!, text: 'int' }] },
      )
    })
    expect(slide).toContain(
      `${para(run('First ') + theme('po'))}${para(theme('int'))}${para(run('Second'))}`,
    )
    expect(slide).toContain('<a:normAutofit fontScale="92500"/>')
  })

  it('a paragraph added or removed leaves the others', async () => {
    const more = await saved(LIST, (el) => {
      const second = lines(el)[1]!
      lines(el).splice(2, 0, { ...second, runs: [{ ...second.runs[0]!, text: 'Third' }] })
    })
    expect(more).toContain(LIST.replace(para(run('Second')), (p) => p + para(run('Third'))))
    const less = await saved(LIST, (el) => lines(el).splice(1, 1))
    expect(less).toContain(LIST.replace(para(run('Second')), ''))
  })

  it('a word typed before a line break leaves it, in a paragraph with space before it', async () => {
    const xml = TITLE.replace(
      /<a:p>.*<\/a:p>/,
      `<a:p><a:pPr algn="ctr"><a:spcBef><a:spcPts val="1000"/></a:spcBef></a:pPr>${run('Hello')}<a:br><a:rPr lang="de-DE"/></a:br>${run('office')}</a:p>`,
    )
    expect(await saved(xml, (el) => type(el, 'Hello', 'Hello you'))).toContain(
      xml.replace('Hello', 'Hello you'),
    )
  })

  it('lines joined at a break, and a break or a line after one made a paragraph, leave the next paragraph', async () => {
    const spaced = '<a:pPr><a:spcBef><a:spcPts val="1000"/></a:spcBef></a:pPr>'
    const br = '<a:br><a:rPr lang="de-DE" altLang="en-US"/></a:br>'
    const box = (...paragraphs: string[]) =>
      shape(
        `<p:txBody><a:bodyPr rtlCol="0" anchor="ctr"/><a:lstStyle/>${paragraphs.map((p) => `<a:p>${spaced}${p}</a:p>`).join('')}</p:txBody>`,
      )
    /** the saved text of each paragraph, a break as | */
    const lines = async (
      edit: (lines: TextParagraph[]) => TextParagraph[],
      first = run('Hello') + br + run('office'),
    ) => {
      const slide = await saved(box(first, run('Next')), (el) => {
        const text = (el as GroupElement).children.at(-1) as TextElement
        text.paragraphs = edit(text.paragraphs!)
      })
      return [...slide.matchAll(/<a:p>.*?<\/a:p>/gs)].map(([p]) => {
        expect(p).toContain(spaced)
        return p.replace(/<a:br>/g, '|').replace(/<[^>]*>/g, '')
      })
    }
    const said = (p: TextParagraph, text: string) => ({ ...p, runs: [{ ...p.runs[0]!, text }] })
    expect(await lines((l) => l)).toEqual(['Hello|office', 'Next'])
    expect(await lines(([a, b, c]) => [{ ...a!, runs: [...a!.runs, ...b!.runs] }, c!])).toEqual([
      'Hellooffice',
      'Next',
    ])
    expect(await lines(([a, b, c]) => [a!, { ...a!, runs: b!.runs }, c!])).toEqual([
      'Hello',
      'office',
      'Next',
    ])
    expect(await lines(([a, b, c]) => [a!, said(b!, 'off'), said(b!, 'ice'), c!])).toEqual([
      'Hello|off',
      'ice',
      'Next',
    ])
    expect(await lines(([a, b, c]) => [said(a!, 'Hel'), said(a!, 'lo'), b!, c!])).toEqual([
      'Hel',
      'lo|office',
      'Next',
    ])
    for (const [first, joined] of [
      ['', 'office'],
      ['Hello', 'Hellooffice'],
    ] as const)
      expect(
        await lines(
          ([a, b, ...rest]) => [{ ...a!, runs: [...(first ? a!.runs : []), ...b!.runs] }, ...rest],
          (first && run(first)) + br + run('office') + br + run('last'),
        ),
      ).toEqual([`${joined}|last`, 'Next'])
  })

  it('typing at two places of a paragraph, or into an empty one, takes the looks there', async () => {
    const slide = await saved(LIST, (el) => {
      const [first, , empty] = lines(el)
      first!.runs[0]!.text = 'The first '
      first!.runs[1]!.text = 'points'
      empty!.runs[0]!.text = 'End'
    })
    expect(slide).toContain(para(run('The first ') + theme('points')))
    expect(slide).toContain(
      '<a:p><a:r><a:rPr lang="de-DE" sz="1200"/><a:t>End</a:t></a:r><a:endParaRPr lang="de-DE" sz="1200"/></a:p>',
    )
  })

  it('a word made bold keeps its other formatting, and the other words theirs', async () => {
    const slide = await saved(TEXT_IN_SHAPE, (el) => {
      const box = (el as { children: CanvasElement[] }).children[1] as TextElement
      const [all] = (box.paragraphs ?? [{ runs: [{ text: box.text }] }])[0]!.runs
      box.paragraphs = [
        {
          runs: [
            { ...all!, text: 'Plan ' },
            { ...all!, text: 'for', fontWeight: 700 },
            { ...all!, text: ' 2027' },
          ],
        },
      ]
    })
    expect(slide).toContain(run('Plan ') + run('for', ' b="1"') + run(' 2027'))
  })

  it('text typed at the border of two runs goes on in the one before', async () => {
    const slide = await saved(LIST, (el) => {
      lines(el)[0]!.runs[0]!.text = 'First new '
    })
    expect(slide).toContain(para(run('First new ') + theme('point')))
  })

  it('a paragraph emptied and refilled keeps the formatting it had', async () => {
    const write = (text: string) => (el: CanvasElement) => {
      lines(el)[1]!.runs[0]!.text = text
    }
    expect(await saved(LIST, write('Another thing'))).toContain(para(run('Another thing')))
    // saved while it was empty
    expect(await saved(LIST, write(''), write('Another thing'))).toContain(
      para(`${run('Another thing')}<a:endParaRPr lang="de-DE" altLang="en-US"/>`),
    )
  })

  it('an edit that is undone saves the slide as it was opened', async () => {
    const slide = await saved(LIST, (el) => {
      type(el, 'Second', 'Other')
      type(el, 'Other', 'Second')
    })
    expect(slide).toContain(LIST)
  })

  it('text typed and taken back in a box that shrinks it leaves the scale it had', async () => {
    // the editor measures the scale anew with its own fonts
    const slide = await saved(TITLE, (el) =>
      Object.assign(el, { fontScale: 0.8, lnSpcReduction: 0.2 }),
    )
    expect(slide).toContain(TITLE)
  })

  it("a new outline width keeps the outline's theme colour", async () => {
    const slide = await saved(shape(), (el) => Object.assign(el, { strokeWidth: 4 }))
    expect(slide).toContain(shape().replace('w="19050"', 'w="25400"'))
    const styled = shape().replace(/<a:ln .*?<\/a:ln>/, '')
    expect(await saved(styled, (el) => Object.assign(el, { strokeWidth: 4 }))).toContain(
      styled.replace('</p:spPr>', '<a:ln w="25400"/></p:spPr>'),
    )
  })

  it('a new opacity changes only the fill and outline alpha', async () => {
    const slide = await saved(shape(), (el) => Object.assign(el, { opacity: 0.5 }))
    expect(slide).toContain(
      shape()
        .replace('<a:lumMod val="75000"/>', (mod) => `${mod}<a:alpha val="50196"/>`)
        .replace(
          '<a:schemeClr val="tx2"/>',
          '<a:schemeClr val="tx2"><a:alpha val="50196"/></a:schemeClr>',
        ),
    )
  })

  it.each([
    ['a shape', shape()],
    ['a shape with text', TEXT_IN_SHAPE],
  ])('a new fill of %s changes only its fill', async (_name, xml) => {
    const slide = await saved(xml, (el) => {
      const body = el.type === 'group' ? el.children[0]! : el
      Object.assign(body, { fill: '#12ab34', custom: ['fill'] })
    })
    const theme = '<a:schemeClr val="accent2"><a:lumMod val="75000"/></a:schemeClr>'
    expect(slide).toContain(xml.replace(theme, '<a:srgbClr val="12AB34"/>'))
    expect(slide).toContain(TIMING)
  })

  it.each([
    ['a shape with text', TEXT_IN_SHAPE],
    ['a table', TABLE],
  ])('a new name or link of %s leaves the rest', async (_name, xml) => {
    const slide = await saved(xml, (el) => {
      el.name = 'Plan & more'
      el.link = { url: 'https://example.org/' }
    })
    expect(slide).toContain(xml.slice(xml.indexOf('</p:cNvPr>')))
    expect(slide).toMatch(/id="40" name="Plan &amp; more" descr="What it shows"><a:hlinkClick /)
    expect(slide).toContain('creationId')
  })

  it.each([
    ['a text box', TITLE.replace(/<a:p>.*<\/a:p>/, `<a:p>${LINKED}</a:p>`)],
    [
      'a shape with text',
      shape(`<p:txBody><a:bodyPr/><a:lstStyle/><a:p>${LINKED}</a:p></p:txBody>`),
    ],
  ])('the link of all the words of %s is changed and removed on them', async (_name, xml) => {
    const box = (el: CanvasElement) => (el.type === 'group' ? el.children.at(-1)! : el)
    const link: Edit = (el) => {
      expect(box(el).link).toEqual({ url: 'https://example.org/a' })
      box(el).link = { url: 'https://example.org/b' }
    }
    const changed = await savedParts(xml, link)
    expect(strFromU8(changed[SLIDE]!).match(/<a:hlinkClick\b/g)).toHaveLength(1)
    const back = await importPptx(zipSync(changed))
    expect(box(back.doc.pages[0]!.elements.at(-1)!).link).toEqual({ url: 'https://example.org/b' })
    const removed = await savedParts(xml, link, (el) => delete box(el).link)
    expect(strFromU8(removed[SLIDE]!)).not.toContain('hlinkClick')
    expect(strFromU8(removed[SLIDE.replace('slides/', 'slides/_rels/') + '.rels']!)).not.toContain(
      'https://example.org/',
    )
  })

  it.each<[string, object, number]>([
    ['another picture', { fillImage: { src: PNG[1], mode: 'stretch' } }, 1],
    ['a plain colour', { fillImage: undefined, fill: '#12ab34' }, 0],
    ['another opacity', { opacity: 0.5 }, 1],
    ['another outline', { strokeWidth: 4 }, 1],
  ])(
    'a shape filled with a picture, given %s, leaves none that is not shown',
    async (_n, to, n) => {
      const parts = await savedParts(
        shape(),
        (el) => Object.assign(el, { fillImage: { src: PNG[0], mode: 'stretch' } }),
        (el) => Object.assign(el, to),
      )
      const rels = strFromU8(parts['ppt/slides/_rels/slide1.xml.rels']!)
      expect(rels.match(/\/image"/g) ?? []).toHaveLength(n)
      expect(Object.keys(parts).filter((p) => /^ppt\/media\/./.test(p))).toHaveLength(n)
    },
  )

  it('a turned line made longer keeps its direction', async () => {
    const turned = LINE.replace('<a:xfrm>', '<a:xfrm rot="5400000">')
    const slide = await saved(turned, (el) => (el.width *= 2))
    const [, cx, cy] = /name="Straight"[\s\S]*?<a:ext cx="(\d+)" cy="(\d+)"/.exec(slide)!
    expect(Number(cx) / 3657600).toBeCloseTo(2, 3)
    expect(Number(cy) / 914400).toBeCloseTo(2, 3)
  })

  it('a shape in a compatibility block shows what was typed when it is opened again', async () => {
    const block =
      '<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"><mc:Choice xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main" Requires="p14">' +
      `${TEXT_IN_SHAPE}</mc:Choice><mc:Fallback>${TEXT_IN_SHAPE}</mc:Fallback></mc:AlternateContent>`
    const slide = strFromU8((await savedParts(block, (el) => type(el, '2027', '2028')))[SLIDE]!)
    expect(slide).toContain('2028')
    expect(slide).not.toContain('2027')
  })

  it('a shape moved, typed into and filled before one save keeps the rest', async () => {
    const slide = await saved(TEXT_IN_SHAPE, (el) => {
      el.x += 10
      type(el, 'Plan', 'Plans')
      Object.assign((el as { children: CanvasElement[] }).children[0]!, { fill: 'transparent' })
    })
    expect(slide).toContain(STYLE)
    expect(slide).toContain('x="977900" y="3657600"')
    expect(slide).toContain('</a:prstGeom><a:noFill/><a:ln')
    expect(slide).toContain(run('Plans '))
  })

  it('a connector follows the shape moved, and keeps its style and glue', async () => {
    const glued = LINE.replace('id="40"', 'id="41"')
      .replace('11111111', '22222222')
      .replace('<p:cNvCxnSpPr/>', '<p:cNvCxnSpPr><a:stCxn id="40" idx="3"/></p:cNvCxnSpPr>')
      .replace('prst="line"', 'prst="bentConnector3"')
      .replace(frame(914400, 3657600, 3657600, 914400), frame(4572000, 4114800, 2743200, 914400))
    const slide = await saved(shape() + glued, (line, page) => {
      expect(line).toMatchObject({ connector: { start: { site: 3 } } })
      page.elements.at(-2)!.y += 20
      routeConnectors(page)
    })
    expect(slide).toContain(shape().replace('y="3657600"', 'y="3784600"'))
    expect(slide).toContain(
      glued.replace('y="4114800"', 'y="4241800"').replace('cy="914400"', 'cy="787400"'),
    )
  })

  it('a word typed into a table cell changes only that cell', async () => {
    const slide = await saved(TABLE, (el) => {
      ;(el as TableElement).rows[1]!.cells[1]!.text = '1300'
    })
    expect(slide).toContain(TABLE.replace('1200', '1300'))
  })

  it('a wider column and a filled cell leave the other cells', async () => {
    const slide = await saved(TABLE, (el) => {
      const table = el as TableElement
      table.columns[0]! += 10
      table.width += 10
      table.rows[0]!.cells[1]!.fill = '#12ab34'
    })
    const filled = cell('Sales').replace(
      '<a:tcPr marL="45720"/>',
      '<a:tcPr marL="45720"><a:solidFill><a:srgbClr val="12AB34"></a:srgbClr></a:solidFill></a:tcPr>',
    )
    expect(slide).toContain(
      TABLE.replace(cell('Sales'), filled)
        .replace('gridCol w="3657600"', 'gridCol w="3721100"')
        .replace('cx="7315200"', 'cx="7378700"'),
    )
  })

  it('a group and its child keep separate creation ids after an edit', async () => {
    const slide = await saved(GROUP, (el) => (el.x += 10))
    const ids = [...slide.matchAll(/<a16:creationId[^>]* id="([^"]+)"/g)].map((m) => m[1])
    expect(ids[0]).toBe('{11111111-2222-3333-4444-555555555555}')
    expect(new Set(ids).size).toBe(2)
  })

  it('a shape in a group typed into, filled and moved keeps the rest', async () => {
    const slide = await saved(GROUP.replace('11111111', '22222222'), (el) => {
      const inner = (el as { children: CanvasElement[] }).children[0]!
      type(inner, 'Plan', 'Plans')
      inner.x += 10
    })
    expect(slide).toContain(
      TEXT_IN_SHAPE.replace('Plan ', 'Plans ').replace('x="914400"', 'x="977900"'),
    )
    expect(slide).toContain(TIMING)
  })
})
