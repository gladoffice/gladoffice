// SPDX-License-Identifier: Apache-2.0
// Saving onto the original (docs/spec/pptx-mapping.md): new and duplicated slides, shapes
// added next to groups, and a deck saved by PowerPoint with no slides.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { createShape, createTable, uid, type CanvasElement } from '@gladoffice/artboard/model'
import { openPptx } from '@gladoffice/pptx-engine'
import { validatePptx, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'
import { importPptx, savePptxOnto, type PptxBase } from '../src/index'

const repo = resolve(import.meta.dirname, '../../..')
const fixture = () =>
  unzipSync(
    new Uint8Array(
      readFileSync(resolve(repo, 'packages/pptx-engine/tests/fixtures/01_standard_business.pptx')),
    ),
  )
const edit = (zip: Record<string, Uint8Array>, name: string, change: (xml: string) => string) => {
  zip[name] = strToU8(change(strFromU8(zip[name]!)))
}
async function load(bytes: Uint8Array) {
  const { doc, source } = await importPptx(bytes)
  return { doc, base: { bytes, source, snapshot: structuredClone(doc) } as PptxBase }
}
const rect = (id: number, name: string, x: number, color: string) =>
  `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>` +
  `<p:spPr><a:xfrm><a:off x="${x}" y="100000"/><a:ext cx="500000" cy="300000"/></a:xfrm>` +
  `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="${color}"/></a:solidFill></p:spPr></p:sp>`

describe('saving new slides onto the original', () => {
  it('a duplicated slide leaves master graphics to the master, save after save', async () => {
    const zip = fixture()
    edit(zip, 'ppt/slideMasters/slideMaster1.xml', (xml) =>
      xml.replace('</p:grpSpPr>', `</p:grpSpPr>${rect(99, 'Logo', 100000, 'FF0000')}`),
    )
    const { doc, base } = await load(zipSync(zip))
    expect(doc.pages[1]!.elements.some((e) => e.master)).toBe(true)
    // what Duplicate Slide does: a deep copy with new ids, master graphics included
    const copy = structuredClone(doc.pages[1]!)
    copy.id = uid()
    const reId = (els: CanvasElement[]) =>
      els.forEach((e) => {
        e.id = uid()
        if (e.type === 'group') reId(e.children)
      })
    reId(copy.elements)
    doc.pages.splice(2, 0, copy)
    const logos = async (bytes: Uint8Array) => {
      const slide = (await openPptx(bytes)).deck.slides[2]!
      const xml = strFromU8(unzipSync(bytes)[slide.path]!)
      return { own: (xml.match(/FF0000/g) ?? []).length, hidden: /showMasterSp="0"/.test(xml) }
    }
    const first = await savePptxOnto(doc, base)
    expect(await logos(first.bytes)).toEqual({ own: 0, hidden: false })
    expect(Object.values(first.source.pages[copy.id]!.elements)).toContain('decoration')
    // the next save starts from the first one and still leaves them to the master
    copy.elements.push(createShape({ shapeId: 'rect', fill: '#00ff00', x: 10, y: 10 }))
    const second = await savePptxOnto(doc, {
      bytes: first.bytes,
      source: first.source,
      snapshot: (() => {
        const before = structuredClone(doc)
        before.pages[2]!.elements.pop()
        return before
      })(),
    })
    expect(await logos(second.bytes)).toEqual({ own: 0, hidden: false })
  })

  it('an added table gets a shape id no shape on the slide has, group children included', async () => {
    const zip = fixture()
    const slide = 'ppt/slides/slide1.xml'
    const top = Math.max(
      ...[...strFromU8(zip[slide]!).matchAll(/<p:cNvPr id="(\d+)"/g)].map((m) => Number(m[1])),
    )
    // a group whose children carry the highest ids, as a paste numbers them
    const group =
      `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="${top + 1}" name="Group"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>` +
      '<p:grpSpPr><a:xfrm><a:off x="1000000" y="3000000"/><a:ext cx="1500000" cy="500000"/>' +
      '<a:chOff x="1000000" y="3000000"/><a:chExt cx="1500000" cy="500000"/></a:xfrm></p:grpSpPr>' +
      rect(top + 2, 'Child 1', 1000000, '00AA00') +
      rect(top + 3, 'Child 2', 2000000, '00AA00') +
      '</p:grpSp>'
    edit(zip, slide, (xml) => xml.replace('</p:spTree>', `${group}</p:spTree>`))
    const { doc, base } = await load(zipSync(zip))
    doc.pages[0]!.elements.push(
      createTable({ rows: 2, cols: 2, x: 100, y: 600, width: 400, height: 100 }),
    )
    const saved = await savePptxOnto(doc, base)
    const ids = [...strFromU8(unzipSync(saved.bytes)[slide]!).matchAll(/<p:cNvPr id="(\d+)"/g)].map(
      (m) => Number(m[1]),
    )
    expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([])
  })

  it('a deck with no slides saves with the slides added to it', async () => {
    const zip = fixture()
    edit(zip, 'ppt/presentation.xml', (xml) =>
      xml.replace(/<p:sldIdLst>[\s\S]*?<\/p:sldIdLst>/, ''),
    )
    const { doc, base } = await load(zipSync(zip))
    expect(doc.pages).toHaveLength(1)
    doc.pages[0]!.elements.push(createShape({ shapeId: 'rect', fill: '#00ff00', x: 10, y: 10 }))
    const saved = await savePptxOnto(doc, base)
    const back = await importPptx(saved.bytes)
    expect(back.doc.pages).toHaveLength(1)
    expect(back.doc.pages[0]!.elements).toHaveLength(1)
    // the result is a base for the next save
    expect(Object.keys(saved.source.pages)).toEqual([doc.pages[0]!.id])
    const again = await savePptxOnto(doc, {
      bytes: saved.bytes,
      source: saved.source,
      snapshot: structuredClone(doc),
    })
    expect((await importPptx(again.bytes)).doc.pages[0]!.elements).toHaveLength(1)
    if (xmllintAvailable()) expect(await validatePptx(saved.bytes)).toEqual([])
  })
})
