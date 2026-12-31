// SPDX-License-Identifier: Apache-2.0
// Shapes of a slide that share an id (docs/spec/pptx-mapping.md, Saving onto the original):
// pandoc gives every caption id 1.
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import {
  createDocument,
  type CanvasElement,
  type GroupElement,
  type LineElement,
} from '@gladoffice/artboard/model'
import { getSlideAnimations, openPptx } from '@gladoffice/pptx-engine'
import { exportPptx, importPptx, savePptxOnto, type PptxBase } from '../src/index'

const EMU = 6350
const SLIDE = 'ppt/slides/slide1.xml'
const place = (x: number, y: number, tag = 'a:xfrm') =>
  `<${tag}><a:off x="${x * EMU}" y="${y * EMU}"/><a:ext cx="${200 * EMU}" cy="${100 * EMU}"/></${tag}>`
/** each shape's fill, which tells it apart: a shape written again gets a new name */
const FILLS = { One: '111111', Two: '222222', Three: '333333', Four: '444444' }
const box = (id: number, name: keyof typeof FILLS, x: number, y: number) =>
  `<p:sp><p:nvSpPr><p:cNvPr name="${name}" id="${id}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${place(x, y)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="${FILLS[name]}"/></a:solidFill></p:spPr></p:sp>`
const line = (id: number, name: string, to: number) =>
  `<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvCxnSpPr><a:stCxn id="${to}" idx="3"/></p:cNvCxnSpPr><p:nvPr/></p:nvCxnSpPr><p:spPr>${place(300, 150)}<a:prstGeom prst="line"><a:avLst/></a:prstGeom><a:ln w="12700"><a:solidFill><a:srgbClr val="000000"/></a:solidFill></a:ln></p:spPr></p:cxnSp>`
const group = (id: number, name: string, children: string) =>
  `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${1000 * EMU}" cy="${1000 * EMU}"/><a:chOff x="0" y="0"/><a:chExt cx="${1000 * EMU}" cy="${1000 * EMU}"/></a:xfrm></p:grpSpPr>${children}</p:grpSp>`
/** a shape PowerPoint writes twice, for a reader that knows `p14` and for one that does not */
const twice = (id: number, name: keyof typeof FILLS, x: number, y: number) =>
  `<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"><mc:Choice xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main" Requires="p14">${box(id, name, x, y)}</mc:Choice><mc:Fallback>${box(id, name, x, y)}</mc:Fallback></mc:AlternateContent>`
const fades = (id: number) =>
  `<p:timing><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst><p:seq concurrent="1" nextAc="seek"><p:cTn id="2" dur="indefinite" nodeType="mainSeq"><p:childTnLst><p:par><p:cTn id="3" fill="hold"><p:stCondLst><p:cond delay="indefinite"/></p:stCondLst><p:childTnLst><p:par><p:cTn id="4" fill="hold"><p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst><p:par><p:cTn id="5" presetID="10" presetClass="entr" presetSubtype="0" fill="hold" nodeType="clickEffect"><p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst><p:animEffect transition="in" filter="fade"><p:cBhvr><p:cTn id="7" dur="500"/><p:tgtEl><p:spTgt spid="${id}"/></p:tgtEl></p:cBhvr></p:animEffect></p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:seq></p:childTnLst></p:cTn></p:par></p:tnLst></p:timing>`

/** a deck of two slides, both with these shapes; `part` gets them instead of slide 1 */
async function deck(shapes: string, timing = '', part = SLIDE): Promise<Uint8Array> {
  const doc = createDocument({ width: 1920, height: 1080, name: 'Ids' })
  doc.pages.push({ id: 'second', background: '#ffffff', elements: [] })
  const zip = unzipSync((await exportPptx(doc)).bytes)
  for (const path of part === SLIDE ? [SLIDE, 'ppt/slides/slide2.xml'] : [part])
    zip[path] = strToU8(
      strFromU8(zip[path]!)
        .replace(/<\/p:spTree>/, `${shapes}</p:spTree>`)
        .replace(/<\/p:sld>/, `${timing}</p:sld>`),
    )
  return zipSync(zip)
}
async function open(bytes: Uint8Array) {
  const { doc, source } = await importPptx(bytes)
  const base: PptxBase = { bytes, source, snapshot: structuredClone(doc) }
  return { doc, base }
}
/** which shapes these are, and where */
const placed = (els: CanvasElement[]) =>
  els.flatMap((e) => {
    const name = Object.entries(FILLS).find(([, c]) => e.type === 'shape' && e.fill === `#${c}`)
    return name ? [`${name[0]} ${e.x},${e.y}`] : []
  })
/** the shapes on a slide of a saved deck */
const shown = async (bytes: Uint8Array, page = 0) =>
  placed((await importPptx(bytes)).doc.pages[page]!.elements)
const slide = (bytes: Uint8Array, n = 1) => strFromU8(unzipSync(bytes)[`ppt/slides/slide${n}.xml`]!)
const idsOf = (xml: string) =>
  [...xml.matchAll(/<p:cNvPr\b[^>]*?\bid="(\d+)"/g)].map((m) => Number(m[1])).slice(1)

const CAPTIONS = box(5, 'One', 100, 100) + box(5, 'Two', 100, 300) + box(5, 'Three', 100, 500)

describe('shapes that share an id', () => {
  it.each([0, 1, 2])(
    'moving or deleting shape %i of three with one id leaves the others',
    async (n) => {
      const bytes = await deck(CAPTIONS)
      const names = ['One 100,100', 'Two 100,300', 'Three 100,500']

      const moved = await open(bytes)
      moved.doc.pages[0]!.elements[n]!.x += 30
      const want = names.map((s, i) => (i === n ? s.replace('100,', '130,') : s))
      expect(await shown((await savePptxOnto(moved.doc, moved.base)).bytes)).toEqual(want)

      const gone = await open(bytes)
      gone.doc.pages[0]!.elements.splice(n, 1)
      const left = names.filter((_, i) => i !== n)
      expect(await shown((await savePptxOnto(gone.doc, gone.base)).bytes)).toEqual(left)
    },
  )

  it('a shape without its id, alone or in a group, is changed and deleted as itself', async () => {
    const bare = (xml: string) => xml.replace(/<p:cNvPr\b[^>]*\/>/, '')
    const bytes = await deck(
      bare(box(5, 'One', 100, 100)) +
        box(6, 'Two', 100, 300) +
        group(7, 'Group', bare(box(8, 'Three', 100, 500)) + box(9, 'Four', 500, 500)),
    )
    const { doc, base } = await open(bytes)
    const els = doc.pages[0]!.elements
    els[0]!.x += 30
    ;(els[2] as GroupElement).children[0]!.x += 30
    const first = await savePptxOnto(doc, base)
    expect(slide(first.bytes, 2)).toBe(slide(bytes, 2))
    const ids = idsOf(slide(first.bytes))
    expect(ids).toHaveLength(5)
    expect(new Set(ids).size).toBe(5)
    const again = (await importPptx(first.bytes)).doc.pages[0]!.elements
    expect(placed(again)).toEqual(['One 130,100', 'Two 100,300'])
    expect(placed((again[2] as GroupElement).children)).toEqual(['Three 130,500', 'Four 500,500'])

    const next = { ...first, snapshot: structuredClone(doc) }
    els.shift()
    expect(await shown((await savePptxOnto(doc, next)).bytes)).toEqual(['Two 100,300'])
    const straight = await open(bytes)
    straight.doc.pages[0]!.elements.shift()
    expect(await shown((await savePptxOnto(straight.doc, straight.base)).bytes)).toEqual([
      'Two 100,300',
    ])
  })

  it('a slide nobody edited keeps its bytes, and an edited one has no shared id left', async () => {
    const bytes = await deck(CAPTIONS)
    const { doc, base } = await open(bytes)
    doc.pages[0]!.elements[2]!.x += 30
    const saved = (await savePptxOnto(doc, base)).bytes
    expect(slide(saved, 2)).toBe(slide(bytes, 2))
    const ids = idsOf(slide(saved))
    expect(ids[0]).toBe(5)
    expect(new Set(ids).size).toBe(3)
  })

  it('a second save, onto the first, still finds each shape', async () => {
    const { doc, base } = await open(await deck(CAPTIONS))
    doc.pages[0]!.elements[1]!.x += 30
    const first = await savePptxOnto(doc, base)
    const next = { ...first, snapshot: structuredClone(doc) }
    doc.pages[0]!.elements.pop()
    // the other slide, whose file still has the shared id
    doc.pages[1]!.elements.pop()
    const { bytes } = await savePptxOnto(doc, next)
    expect(await shown(bytes)).toEqual(['One 100,100', 'Two 130,300'])
    expect(await shown(bytes, 1)).toEqual(['One 100,100', 'Two 100,300'])
  })

  it('bringing one to the front keeps the order of the others', async () => {
    const { doc, base } = await open(await deck(CAPTIONS))
    const els = doc.pages[0]!.elements
    els.push(els.shift()!)
    expect(await shown((await savePptxOnto(doc, base)).bytes)).toEqual([
      'Two 100,300',
      'Three 100,500',
      'One 100,100',
    ])
  })

  it('animations and connectors stay with the first of the shapes', async () => {
    const shapes = box(5, 'One', 100, 100) + line(6, 'Line', 5) + box(5, 'Two', 100, 300)
    const { doc, base } = await open(await deck(shapes, fades(5)))
    const [one, connector, two] = doc.pages[0]!.elements
    expect(one!.animation?.effect).toBe('fade')
    expect(two!.animation).toBeUndefined()
    expect((connector as LineElement).connector?.start?.id).toBe(one!.id)
    doc.pages[0]!.elements.pop()
    const { bytes } = await savePptxOnto(doc, base)
    expect(slide(bytes)).toContain('<a:stCxn id="5" idx="3"/>')
    const saved = (await openPptx(bytes)).deck.slides[0]!
    expect(getSlideAnimations(saved).map((a) => a.spid)).toEqual([5])
  })

  it('a child of a group with the id of another shape is changed alone', async () => {
    const shapes =
      box(5, 'One', 100, 100) +
      group(
        7,
        'Group',
        box(5, 'Two', 100, 300) + box(5, 'Three', 100, 500) + box(7, 'Four', 500, 500),
      )
    const { doc, base } = await open(await deck(shapes))
    const grouped = doc.pages[0]!.elements[1] as GroupElement
    grouped.children[1]!.x += 30
    const { bytes } = await savePptxOnto(doc, base)
    expect(await shown(bytes)).toEqual(['One 100,100'])
    const after = (await importPptx(bytes)).doc.pages[0]!.elements[1] as GroupElement
    expect(placed(after.children)).toEqual(['Two 100,300', 'Three 130,500', 'Four 500,500'])
  })

  it('both branches of a markup-compatibility block keep one id between them', async () => {
    const { doc, base } = await open(
      await deck(twice(5, 'One', 100, 100) + twice(5, 'Two', 100, 300) + box(8, 'Three', 100, 500)),
    )
    doc.pages[0]!.elements.pop()
    expect(idsOf(slide((await savePptxOnto(doc, base)).bytes))).toEqual([5, 5, 9, 9])
  })

  it('a new id is none that the slide names, and never above what PowerPoint opens', async () => {
    const top = 0x7fffffff
    const { doc, base } = await open(
      await deck(
        box(2, 'One', 100, 100) + box(2, 'Two', 100, 300) + box(top, 'Three', 100, 500),
        fades(3),
      ),
    )
    expect(doc.pages[0]!.elements[1]!.animation).toBeUndefined()
    doc.pages[0]!.elements.pop()
    const ids = idsOf(slide((await savePptxOnto(doc, base)).bytes))
    expect(ids).toHaveLength(2)
    expect(ids.filter((id) => id > top || id === 3)).toEqual([])
    expect(ids[1]).not.toBe(ids[0])
  })

  it('a master shape is moved or deleted alone', async () => {
    const part = 'ppt/slideMasters/slideMaster1.xml'
    const { doc, base } = await open(await deck(CAPTIONS, '', part))
    const master = doc.masters!.find((m) => m.kind === 'master')!
    const own = () => master.page.elements.filter((e) => placed([e]).length)
    expect(placed(own())).toHaveLength(3)
    own()[1]!.x += 30
    master.page.elements.splice(master.page.elements.indexOf(own()[2]!), 1)
    const again = await importPptx((await savePptxOnto(doc, base)).bytes)
    const after = again.doc.masters!.find((m) => m.kind === 'master')!.page.elements
    expect(placed(after)).toEqual(['One 100,100', 'Two 130,300'])
  })
})
