// SPDX-License-Identifier: Apache-2.0
// The text of a preset shape in the preset's own text rectangle, from opening through an edit, a
// save onto the original and opening again (docs/spec/pptx-mapping.md, Decisions 6).
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { beforeAll, describe, expect, it } from 'vitest'
import {
  createDocument,
  textInShape,
  type ArtboardDocument,
  type CanvasElement,
  type GroupElement,
  type ShapeElement,
  type TextElement,
} from '@gladoffice/artboard/model'
import { OOXML_SHAPES } from '../../artboard/src/data/ooxml-shapes'
import { followShapes } from '../../artboard/src/utils/shape-text'
import { validatePptx, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'
import { exportPptx, importPptx, savePptxOnto } from '../src/index'

const SLIDE = 'ppt/slides/slide1.xml'
const RED = '<a:solidFill><a:srgbClr val="FF0000"/></a:solidFill>'
const UNSEEN = '<a:noFill/>'
/** 200 × 100 on a slide 1280 wide, 300 × 150 px here */
const [CX, CY] = [1905000, 952500]

interface Made {
  prst: string
  xfrm?: string
  look?: string
  body?: string
  align?: string
}
const sp = ({ prst, xfrm = '', look = RED, body = '', align = 'ctr' }: Made, i: number) =>
  `<p:sp><p:nvSpPr><p:cNvPr id="${i + 10}" name="${prst}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm${xfrm}>` +
  `<a:off x="${CX}" y="${CY}"/><a:ext cx="${CX}" cy="${CY}"/></a:xfrm><a:prstGeom prst="${prst}"><a:avLst/></a:prstGeom>${look}</p:spPr>` +
  `<p:txBody><a:bodyPr${body}/><a:lstStyle/><a:p><a:pPr algn="${align}"/><a:r><a:rPr lang="en-US"/><a:t>Pack</a:t></a:r></a:p></p:txBody></p:sp>`

let blank: Uint8Array
beforeAll(async () => {
  blank = (await exportPptx(createDocument({ width: 1920, height: 1080, name: 'Text' }))).bytes
})

/** the shapes in a group with these flips, twice as large as its child space */
const group = (xml: string, xfrm: string) =>
  xfrm
    ? `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="900" name="G"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm${xfrm}>` +
      `<a:off x="${CX}" y="${CY}"/><a:ext cx="${2 * CX}" cy="${2 * CY}"/><a:chOff x="${CX}" y="${CY}"/><a:chExt cx="${CX}" cy="${CY}"/></a:xfrm></p:grpSpPr>${xml}</p:grpSp>`
    : xml

function deck(shapes: Made[], inGroup = ''): Uint8Array {
  const zip = unzipSync(blank)
  const xml = strFromU8(zip[SLIDE]!)
  zip[SLIDE] = strToU8(
    xml.replace('</p:spTree>', `${group(shapes.map(sp).join(''), inGroup)}</p:spTree>`),
  )
  return zipSync(zip)
}
const slideOf = (bytes: Uint8Array) => {
  const xml = strFromU8(unzipSync(bytes)[SLIDE]!)
  return xml.slice(xml.indexOf('<p:sp>'))
}

/** where each text is on the slide */
const placed = (els: readonly CanvasElement[], dx = 0, dy = 0): number[][] =>
  els.flatMap((el) =>
    el.type === 'group'
      ? placed(el.children, dx + el.x, dy + el.y)
      : el.type === 'text'
        ? [[el.x + dx, el.y + dy, el.width, el.height].map(Math.round)]
        : [],
  )

type Edit = (group: GroupElement, shape: ShapeElement, text: TextElement) => void
/** The deck of `shapes` opened, edited as the editor does it, saved onto itself and opened again. */
async function through(shapes: Made[], edit?: Edit, inGroup?: string) {
  const bytes = deck(shapes, inGroup)
  const { doc, source } = await importPptx(bytes)
  const snapshot = structuredClone(doc)
  const changed = structuredClone(doc)
  for (const el of changed.pages[0]!.elements as GroupElement[])
    edit?.(el, el.children?.[0] as ShapeElement, el.children?.[1] as TextElement)
  const now: ArtboardDocument = followShapes(doc, changed)
  const out = await savePptxOnto(now, { bytes, source, snapshot })
  if (xmllintAvailable()) expect(await validatePptx(out.bytes)).toEqual([])
  const back = (await importPptx(out.bytes)).doc
  return { bytes, out, now: now.pages[0]!.elements, back: back.pages[0]!.elements }
}

const resize: Edit = (group, shape, text) => {
  for (const part of [group, shape, text]) {
    part.x *= part === group ? 1 : 1.7
    part.y *= part === group ? 1 : 0.8
    part.width *= 1.7
    part.height *= 0.8
  }
}

describe('text in a preset shape', () => {
  it('the text of a chevron, a star or a circle lies in the part PowerPoint keeps for it', async () => {
    const box = async (made: Made) => {
      const el = (await importPptx(deck([made]))).doc.pages[0]!.elements[0]!
      const t = el.type === 'group' ? el.children[1]! : el
      return [t.x, t.y, t.width, t.height].map(Math.round)
    }
    expect(await box({ prst: 'rect' })).toEqual([0, 0, 300, 150])
    expect(await box({ prst: 'chevron' })).toEqual([75, 0, 150, 150])
    expect(await box({ prst: 'ellipse' })).toEqual([44, 22, 212, 106])
    expect(await box({ prst: 'pie' })).toEqual([0, 0, 300, 150])
    expect(await box({ prst: 'homePlate' })).toEqual([0, 0, 263, 150])
    expect(await box({ prst: 'homePlate', xfrm: ' flipH="1"' })).toEqual([38, 0, 263, 150])
    // a line that does not wrap has the shape's width, about the same middle or to the same edge
    const wrap = { prst: 'homePlate', body: ' wrap="none"' }
    expect(await box(wrap)).toEqual([-19, 0, 300, 150])
    expect(await box({ ...wrap, align: 'r' })).toEqual([-37, 0, 300, 150])
    expect(await box({ ...wrap, align: 'l' })).toEqual([0, 0, 263, 150])
    // an unseen shape keeps that part too; one without such a part is its text alone
    expect(await box({ prst: 'chevron', look: UNSEEN })).toEqual([75, 0, 150, 150])
    expect(await box({ prst: 'pie', look: UNSEEN })).toEqual([300, 150, 300, 150])
  })

  const EVERY = Object.keys(OOXML_SHAPES).map((prst) => ({ prst }))
  const SOME: Made[] = [
    { prst: 'chevron' },
    { prst: 'homePlate', xfrm: ' flipH="1"' },
    { prst: 'homePlate', body: ' wrap="none"' },
    { prst: 'roundRect' },
    { prst: 'star5', xfrm: ' rot="1800000"' },
    { prst: 'rect' },
  ]
  const EDITS: [string, Made[], Edit][] = [
    ['every preset resized', EVERY, resize],
    ['a moved shape', SOME, (g) => void (g.x += 40)],
    [
      'an adjustment',
      SOME,
      (_g, s) => {
        for (const [name, v] of Object.entries(s.adjust ?? {})) s.adjust![name] = v * 0.6
      },
    ],
    [
      'another preset',
      SOME,
      (_g, s) => {
        s.shapeId = s.shapeId === 'circle' ? 'rect' : 'circle'
        delete s.adjust
      },
    ],
    [
      'another alignment',
      SOME,
      (_g, _s, t) => {
        t.align = 'left'
        for (const p of t.paragraphs ?? []) p.align = 'left'
      },
    ],
    ['a shape resized in its group', SOME, (_g, s) => void (s.width *= 0.7)],
    [
      'an outline without a colour',
      SOME,
      (_g, s) => void Object.assign(s, { fill: 'transparent', strokeWidth: 2, stroke: undefined }),
    ],
    ['a shape without its fill', SOME, (_g, s) => void (s.fill = 'transparent')],
    ['a text moved by hand', SOME, (_g, _s, t) => void (t.x += 30)],
  ]
  it.each(EDITS)(
    'a text is where it was once saved and opened again: %s',
    async (_, made, edit) => {
      const { now, back } = await through(made, edit)
      expect(placed(back)).toEqual(placed(now))
    },
  )

  it('a group of such shapes, flipped or not, scales with their texts', async () => {
    const scale: Edit = (outer) => {
      const by = (el: CanvasElement, inner = true) => {
        if (inner) [el.x, el.y] = [el.x * 1.7, el.y * 0.8]
        ;[el.width, el.height] = [el.width * 1.7, el.height * 0.8]
        if (el.type === 'group') el.children.forEach((c) => by(c))
      }
      by(outer, false)
    }
    const upright = SOME.filter((made) => !made.xfrm?.includes('rot'))
    for (const xfrm of [' rot="0"', ' flipH="1"']) {
      const { now, back } = await through(upright, scale, xfrm)
      expect(placed(back)).toEqual(placed(now))
    }
  })

  it('a line that does not wrap keeps its edge in a flipped group, and the shape may lose both parts', async () => {
    const wrap = { prst: 'chevron', body: ' wrap="none"', align: 'r' }
    const { now } = await through([wrap], undefined, ' flipH="1"')
    expect((now[0] as GroupElement).children.map((c) => textInShape(c))).toEqual([true])
    const { back } = await through([{ prst: 'chevron' }], (g) => void (g.children = []))
    expect(placed(back)).toEqual([])
  })

  it.each([
    ['resized', resize],
    ['moved', EDITS[1]![2]],
    ['filled', (_g, s) => void (s.fill = '#ff0000')],
    ['whose text is moved by hand', EDITS[8]![2]],
  ] as [string, Edit][])(
    'the text of an unseen shape stays in its part of it: one %s',
    async (_, edit) => {
      const unseen = SOME.filter((made) => made.prst !== 'rect').map((m) => ({
        ...m,
        look: UNSEEN,
      }))
      const { now, back } = await through(unseen, edit)
      expect(placed(back)).toEqual(placed(now))
    },
  )

  it('a text alone in a preset shape is resized with it', async () => {
    const alone = [{ prst: 'pie', look: UNSEEN }]
    const { now, back } = await through(alone, (el) => void (el.width *= 1.5))
    expect(placed(back)).toEqual(placed(now))
  })

  it('the text of an unseen shape with effects by paragraph is alone', async () => {
    const zip = unzipSync(deck([{ prst: 'chevron', look: UNSEEN }]))
    const timing =
      '<p:timing><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst>' +
      '<p:set><p:cBhvr><p:cTn id="2" dur="1"/><p:tgtEl><p:spTgt spid="10"><p:txEl><p:pRg st="0" end="0"/></p:txEl></p:spTgt></p:tgtEl></p:cBhvr></p:set>' +
      '</p:childTnLst></p:cTn></p:par></p:tnLst></p:timing>'
    zip[SLIDE] = strToU8(strFromU8(zip[SLIDE]!).replace('</p:sld>', `${timing}</p:sld>`))
    const { doc } = await importPptx(zipSync(zip))
    expect(doc.pages[0]!.elements.map((el) => el.type)).toEqual(['text'])
  })

  it("an unseen shape's shadow falls on its text", async () => {
    const shadow =
      '<a:effectLst><a:outerShdw blurRad="38100" dist="38100" dir="2700000"><a:srgbClr val="000000"/></a:outerShdw></a:effectLst>'
    const { back } = await through([{ prst: 'chevron', look: UNSEEN + shadow }], resize)
    const [shape, text] = (back[0] as GroupElement).children as [ShapeElement, TextElement]
    expect([!!shape.shadow, !!text.shadow]).toEqual([false, true])
  })

  it('a save without an edit changes nothing, a move only the place', async () => {
    const still = await through(EVERY)
    expect(slideOf(still.out.bytes)).toBe(slideOf(still.bytes))
    const alone = [{ prst: 'chevron', look: UNSEEN }]
    expect(slideOf((await through(alone)).out.bytes)).toBe(slideOf(deck(alone)))
    const { bytes, out } = await through([{ prst: 'chevron' }], (g) => void (g.x += 40))
    const plain = (xml: string) => xml.slice(xml.indexOf('<p:spPr>')).replace(/<a:off [^>]*>/g, '')
    expect(plain(slideOf(out.bytes))).toBe(plain(slideOf(bytes)))
  })

  it('a resized, adjusted or realigned shape stays one shape with its text', async () => {
    const ruled = SOME.filter((made) => made.prst !== 'rect')
    for (const edit of [resize, EDITS[2]![2], EDITS[3]![2], EDITS[4]![2]]) {
      const { back } = await through(ruled, edit)
      expect(back.map((el) => el.type)).toEqual(ruled.map(() => 'group'))
    }
  })
})
