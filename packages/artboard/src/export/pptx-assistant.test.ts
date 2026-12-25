// SPDX-License-Identifier: Apache-2.0
// The assistant's edits of an opened deck are saved like the user's own (docs/spec/pptx-mapping.md,
// A changed shape keeps its own XML).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { expect, it } from 'vitest'
import { importPptx, savePptxOnto } from '@gladoffice/pptx-artboard'
import { applyDesignOps } from '../agent/design-ops'

const SLIDE = 'ppt/slides/slide1.xml'
const DECK = resolve(import.meta.dirname, '../../../../fixtures/generated/chart-deck.pptx')
const NOTE =
  '<p:sp><p:nvSpPr><p:cNvPr id="40" name="Note" descr="What it says"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>' +
  '<p:spPr><a:xfrm><a:off x="914400" y="3657600"/><a:ext cx="3657600" cy="914400"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>' +
  '<p:txBody><a:bodyPr wrap="square"/><a:lstStyle/><a:p><a:r><a:rPr lang="de-DE" sz="2000"><a:solidFill><a:schemeClr val="accent1"/></a:solidFill></a:rPr>' +
  '<a:t>Plan for 2027</a:t></a:r></a:p></p:txBody></p:sp>'

it("the assistant's text and place go into the shape's own XML", async () => {
  const zip = unzipSync(new Uint8Array(readFileSync(DECK)))
  zip[SLIDE] = strToU8(strFromU8(zip[SLIDE]!).replace('</p:spTree>', `${NOTE}</p:spTree>`))
  const bytes = zipSync(zip)
  const { doc, source } = await importPptx(bytes)
  const { id, x } = doc.pages[0]!.elements.at(-1)!
  const edited = applyDesignOps(doc, [
    { op: 'setText', id, text: 'Plan for 2028' },
    { op: 'updateElement', id, set: { x: x + 10 } },
  ])
  if ('failure' in edited) throw new Error(edited.failure.error)
  const saved = await savePptxOnto(edited.doc, { bytes, source, snapshot: structuredClone(doc) })
  const slide = strFromU8(unzipSync(saved.bytes)[SLIDE]!)
  expect(slide.slice(slide.indexOf('<p:cNvPr id="40"') - 20)).toContain(
    NOTE.slice(NOTE.indexOf('<p:spPr>')).replace('2027', '2028').replace('914400', '977900'),
  )
  expect(slide).toContain('descr="What it says"')
})
