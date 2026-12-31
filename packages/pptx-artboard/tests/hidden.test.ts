// SPDX-License-Identifier: Apache-2.0
// Objects hidden with Layers › Hide or in PowerPoint's Selection pane
// (docs/spec/pptx-mapping.md, Hidden objects).
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { parseSlide } from '@gladoffice/pptx-engine'
import {
  createDocument,
  createShape,
  createText,
  type CanvasElement,
  type GroupElement,
} from '@gladoffice/artboard/model'
import { exportPptx, importPptx, savePptxOnto, type PptxBase } from '../src/index'

const EMU = 6350
const SLIDE = 'ppt/slides/slide1.xml'
const FILLS: Record<string, string> = { One: '111111', Two: '222222', Three: '333333' }
const box = (id: number, name: string, attrs = '') =>
  `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"${attrs}/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="${id * 100 * EMU}" y="0"/><a:ext cx="${200 * EMU}" cy="${100 * EMU}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="${FILLS[name]}"/></a:solidFill></p:spPr></p:sp>`
const group = (id: number, children: string, attrs = '') =>
  `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="${id}" name="Pair"${attrs}/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${1000 * EMU}" cy="${1000 * EMU}"/><a:chOff x="0" y="0"/><a:chExt cx="${1000 * EMU}" cy="${1000 * EMU}"/></a:xfrm></p:grpSpPr>${children}</p:grpSp>`

async function open(shapes: string) {
  const blank = await exportPptx(createDocument({ width: 1920, height: 1080, name: 'Hidden' }))
  const zip = unzipSync(blank.bytes)
  zip[SLIDE] = strToU8(strFromU8(zip[SLIDE]!).replace('</p:spTree>', `${shapes}</p:spTree>`))
  return reopen(zipSync(zip))
}
async function reopen(bytes: Uint8Array) {
  const { doc, source } = await importPptx(bytes)
  const base: PptxBase = { bytes, source, snapshot: structuredClone(doc) }
  return { doc, base, els: doc.pages[0]!.elements }
}
const slide = (bytes: Uint8Array) => strFromU8(unzipSync(bytes)[SLIDE]!)
/** each element by its fill or text, "-" before a hidden one, a group's in brackets */
const shown = (els: CanvasElement[]): string =>
  els
    .map((e) => {
      const name =
        e.type === 'group'
          ? `[${shown(e.children)}]`
          : e.type === 'text'
            ? e.text
            : Object.keys(FILLS).find((k) => e.type === 'shape' && e.fill === `#${FILLS[k]}`)
      return (e.hidden ? '-' : '') + name
    })
    .join(' ')

describe('hidden objects', () => {
  it('includeHidden reads a hidden group and its child without changing their XML', async () => {
    const xml = group(5, box(6, 'One', ' hidden="1"'), ' hidden="1"')
    const { base } = await open(xml)
    const { elements } = parseSlide({
      path: SLIDE,
      slideXml: slide(base.bytes),
      ctx: { includeHidden: true },
    })
    expect(elements[0]).toMatchObject({
      type: 'group',
      children: [{ name: 'One' }],
      anchor: { originalXml: xml },
    })
  })

  it('hiding an object keeps it in the file, hidden, and changes nothing else of it', async () => {
    const { doc, base, els } = await open(box(5, 'One') + box(6, 'Two'))
    els[0]!.hidden = true
    const saved = await savePptxOnto(doc, base)
    expect(slide(saved.bytes)).toBe(
      slide(base.bytes).replace('name="One"', 'name="One" hidden="1"'),
    )
    const again = await reopen(saved.bytes)
    expect(shown(again.els)).toBe('-One Two')

    // shown again, in the same tab and in a new one
    els[0]!.hidden = false
    const next = { ...again.base, source: saved.source, snapshot: structuredClone(again.doc) }
    next.snapshot.pages[0]!.elements.forEach((e, i) => (e.id = els[i]!.id))
    next.snapshot.pages[0]!.id = doc.pages[0]!.id
    expect(slide((await savePptxOnto(doc, next)).bytes)).toBe(slide(base.bytes))
    delete again.els[0]!.hidden
    expect(slide((await savePptxOnto(again.doc, again.base)).bytes)).toBe(slide(base.bytes))
  })

  it('new hidden objects are written hidden, on a save and in an export', async () => {
    const { doc, base, els } = await open(box(5, 'One'))
    els.push(createText({ id: 'note', text: 'Draft', hidden: true }))
    const pair = createShape({ id: 'two', fill: '#222222', hidden: true })
    els.push({
      ...{ id: 'pair', type: 'group', x: 0, y: 0, width: 500, height: 500 },
      ...{ rotation: 0, opacity: 1, children: [pair, createText({ id: 'in', text: 'In' })] },
    } as GroupElement)
    for (const { bytes } of [await savePptxOnto(doc, base), await exportPptx(doc)])
      expect(shown((await reopen(bytes)).els)).toBe('One -Draft [-Two In]')
    els[2]!.hidden = true
    expect(shown((await reopen((await savePptxOnto(doc, base)).bytes)).els)).toBe(
      'One -Draft -[-Two In]',
    )
  })

  it("the file's own hidden objects open hidden, and an edit keeps their bytes", async () => {
    const own =
      box(5, 'One', ' hidden="1"') +
      group(6, box(7, 'Two', " hidden='true'") + box(8, 'Three')) +
      group(9, box(10, 'Two'), ' hidden="1"')
    const { doc, base, els } = await open(own + box(11, 'Three'))
    expect(shown(els)).toBe('-One [-Two Three] -[Two] Three')
    els[3]!.x += 40
    const saved = slide((await savePptxOnto(doc, base)).bytes)
    // the engine reads every attribute in double quotes, and an edited slide is written so
    expect(saved).toContain(own.replaceAll("'", '"'))
    expect(saved).not.toContain('gladHidden')
    els[3]!.x -= 40
    expect(slide((await savePptxOnto(doc, base)).bytes)).toBe(slide(base.bytes))
  })

  it('hiding or changing one object of a group leaves the group and the others', async () => {
    const { doc, base, els } = await open(
      group(6, box(7, 'One') + box(8, 'Two', ' hidden="1"') + box(9, 'Three')),
    )
    const pair = els[0] as GroupElement
    pair.children[0]!.hidden = true
    const hidden = await savePptxOnto(doc, base)
    expect(slide(hidden.bytes)).toBe(
      slide(base.bytes).replace('name="One"', 'name="One" hidden="1"'),
    )
    // a hidden one changed is written again, hidden
    Object.assign(pair.children[1]!, { stroke: '#ff0000', strokeWidth: 4 })
    pair.hidden = true
    const { bytes } = await savePptxOnto(doc, base)
    expect(shown((await reopen(bytes)).els)).toBe('-[-One -Two Three]')
    expect(slide(bytes)).toContain(box(9, 'Three'))
  })

  it('hiding a shape with text hides that one shape', async () => {
    const text = '<p:txBody><a:bodyPr/><a:p><a:r><a:t>Hi</a:t></a:r></a:p></p:txBody></p:sp>'
    const { doc, base, els } = await open(box(5, 'One').replace('</p:sp>', text))
    expect(shown(els)).toBe('[One Hi]')
    els[0]!.hidden = true
    const { bytes } = await savePptxOnto(doc, base)
    expect(slide(bytes)).toBe(slide(base.bytes).replace('name="One"', 'name="One" hidden="1"'))
    expect(shown((await reopen(bytes)).els)).toBe('-[One Hi]')
  })

  it('ink is hidden for PowerPoint, which shows the ink, and in its picture', async () => {
    const fallback = box(7, 'One')
    const ink = `<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"><mc:Choice xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main" Requires="p14"><p:contentPart r:id="rId99"><p14:nvContentPartPr><p14:cNvPr id="7" name="One"/><p14:cNvContentPartPr/><p14:nvPr/></p14:nvContentPartPr><p14:xfrm><a:off x="0" y="0"/><a:ext cx="100" cy="100"/></p14:xfrm></p:contentPart></mc:Choice><mc:Fallback>${fallback}</mc:Fallback></mc:AlternateContent>`
    const { doc, base, els } = await open(ink)
    els[0]!.hidden = true
    const { bytes } = await savePptxOnto(doc, base)
    expect(slide(bytes)).toBe(slide(base.bytes).replaceAll('name="One"', 'name="One" hidden="1"'))
    const again = await reopen(bytes)
    expect(shown(again.els)).toBe('-One')
    again.els[0]!.hidden = false
    expect(slide((await savePptxOnto(again.doc, again.base)).bytes)).toBe(slide(base.bytes))
  })

  it("hiding an object leaves an OLE object's preview with its id shown", async () => {
    const preview =
      '<p:pic><p:nvPicPr><p:cNvPr id="5" name=""/><p:cNvPicPr/><p:nvPr/></p:nvPicPr></p:pic>'
    const ole = `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="6" name="Ole"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="0" y="0"/><a:ext cx="100" cy="100"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/presentationml/2006/ole"><p:oleObj progId="Excel.Sheet.12"><p:embed/>${preview}</p:oleObj></a:graphicData></a:graphic></p:graphicFrame>`
    const { doc, base, els } = await open(box(5, 'One') + ole)
    els[0]!.hidden = true
    const saved = slide((await savePptxOnto(doc, base)).bytes)
    expect(saved).toBe(slide(base.bytes).replace('name="One"', 'name="One" hidden="1"'))
  })

  it('locking an object does not write it again', async () => {
    const { doc, base, els } = await open(box(5, 'One'))
    els[0]!.locked = true
    expect(slide((await savePptxOnto(doc, base)).bytes)).toBe(slide(base.bytes))
  })
})
