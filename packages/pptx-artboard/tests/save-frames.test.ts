// SPDX-License-Identifier: Apache-2.0
// Lines and shapes resized or turned, on the slide and in a group, open again where they were left
// (docs/spec/pptx-mapping.md, A changed shape keeps its own XML, Frame).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import type { ArtboardDocument, CanvasElement } from '@gladoffice/artboard/model'
import { expect, it } from 'vitest'
import { importPptx, savePptxOnto } from '../src/index'

const SLIDE = 'ppt/slides/slide1.xml'
const DECK = resolve(import.meta.dirname, '../../../fixtures/generated/chart-deck.pptx')

type Size = [number, number]
const frame = (attrs: string, [cx, cy]: Size) =>
  `<p:spPr><a:xfrm${attrs}><a:off x="1828800" y="3657600"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>`
const line = (attrs: string, size: Size) =>
  '<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="40" name="A"/><p:cNvCxnSpPr/><p:nvPr/></p:nvCxnSpPr>' +
  `${frame(attrs, size)}<a:prstGeom prst="line"><a:avLst/></a:prstGeom><a:ln w="25400"><a:solidFill><a:srgbClr val="00FF00"/></a:solidFill></a:ln></p:spPr></p:cxnSp>`
const shape = (attrs: string, size: Size) =>
  '<p:sp><p:nvSpPr><p:cNvPr id="40" name="A"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>' +
  `${frame(attrs, size)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="00FF00"/></a:solidFill></p:spPr></p:sp>`
/** a group twice as wide as its child space */
const stretched = (inner: string) =>
  '<p:grpSp><p:nvGrpSpPr><p:cNvPr id="50" name="G"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="914400" y="1828800"/>' +
  `<a:ext cx="9144000" cy="1828800"/><a:chOff x="914400" y="3657600"/><a:chExt cx="4572000" cy="1828800"/></a:xfrm></p:grpSpPr>${inner}</p:grpSp>`

function named(doc: ArtboardDocument): CanvasElement {
  const top = doc.pages[0]!.elements.at(-1)!
  return top.type === 'group' ? top.children[0]! : top
}
/** a line's start and end, or a shape's box and turn (px) */
function place(el: CanvasElement): number[] {
  if (el.type !== 'line') return [el.x, el.y, el.width, el.height, (el.rotation + 360) % 360]
  const angle = (el.rotation * Math.PI) / 180
  const [dx, dy] = [(el.width / 2) * Math.cos(angle), (el.width / 2) * Math.sin(angle)]
  const [cx, cy] = [el.x + el.width / 2, el.y + el.height / 2]
  return [cx - dx, cy - dy, cx + dx, cy + dy]
}
const EDITS: Record<string, (el: CanvasElement) => void> = {
  longer: (el) => void (el.width *= 1.5),
  turned: (el) => void (el.rotation = (el.rotation + 30) % 360),
  both: (el) => {
    el.rotation = (el.rotation + 30) % 360
    el.width *= 1.5
  },
}

async function opensWhereLeft(xml: string) {
  const zip = unzipSync(new Uint8Array(readFileSync(DECK)))
  zip[SLIDE] = strToU8(strFromU8(zip[SLIDE]!).replace('</p:spTree>', `${xml}</p:spTree>`))
  const bytes = zipSync(zip)
  const { doc, source } = await importPptx(bytes)
  for (const [name, edit] of Object.entries(EDITS)) {
    const now = structuredClone(doc)
    edit(named(now))
    const saved = await savePptxOnto(now, { bytes, source, snapshot: structuredClone(doc) })
    const again = place(named((await importPptx(saved.bytes)).doc))
    for (const [i, v] of place(named(now)).entries())
      expect(Math.abs(again[i]! - v), `${name}: ${again} for ${place(named(now))}`).toBeLessThan(2)
  }
}

const UPRIGHT: Size = [0, 914400]
const LEVEL: Size = [1828800, 0]
const DIAGONAL: Size = [1828800, 914400]
it.each([
  ['an upright', ' flipH="1"', UPRIGHT],
  ['an upright', ' flipV="1"', UPRIGHT],
  ['an upright', ' flipH="1" flipV="1"', UPRIGHT],
  ['a level', ' flipV="1"', LEVEL],
  ['a level', ' flipH="1" flipV="1"', LEVEL],
  ['a diagonal', ' flipH="1"', DIAGONAL],
] as const)('%s line with%s, turned or longer, opens where it was left', async (_, attrs, size) => {
  await opensWhereLeft(line(attrs, [...size]))
  await opensWhereLeft(stretched(line(attrs, [...size])))
})

it.each([
  '',
  ' rot="1200000"',
  ' rot="2700000"',
  ' rot="3600000"',
  ' rot="5400000"',
  ' rot="5400000" flipV="1"',
  ' rot="16200000"',
])(
  'a line or shape with "%s" in a group stretched unevenly opens where it was left',
  async (attrs) => {
    for (const size of [DIAGONAL, UPRIGHT, LEVEL])
      await opensWhereLeft(stretched(line(attrs, size)))
    await opensWhereLeft(stretched(shape(attrs, DIAGONAL)))
  },
)
