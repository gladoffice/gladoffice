// SPDX-License-Identifier: Apache-2.0
// A list that builds by paragraph keeps its slide's timing when a paragraph is added or removed
// (docs/spec/pptx-mapping.md, A changed shape keeps its own XML).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import type { TextElement } from '@gladoffice/artboard/model'
import { expect, it } from 'vitest'
import { importPptx, savePptxOnto } from '../src/index'

const SLIDE = 'ppt/slides/slide1.xml'
const DECK = resolve(import.meta.dirname, '../../../fixtures/generated/chart-deck.pptx')
const LIST =
  '<p:sp><p:nvSpPr><p:cNvPr id="40" name="List"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr>' +
  '<a:xfrm><a:off x="914400" y="914400"/><a:ext cx="3657600" cy="914400"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>' +
  `<p:txBody><a:bodyPr/><a:lstStyle/>${['One', 'Two', 'Three'].map((t) => `<a:p><a:r><a:rPr lang="en-US"/><a:t>${t}</a:t></a:r></a:p>`).join('')}</p:txBody></p:sp>`

let id = 2
const par = (inner: string, props = 'fill="hold"', delay = '0') =>
  `<p:par><p:cTn id="${++id}" ${props}><p:stCondLst><p:cond delay="${delay}"/></p:stCondLst>${inner}</p:cTn></p:par>`
/** blinds, by letter, on the list's paragraph `at`: an effect Slides has not */
const effect = (at: number, start: string) =>
  par(
    `<p:iterate type="lt"><p:tmPct val="10000"/></p:iterate><p:childTnLst><p:set><p:cBhvr><p:cTn id="${++id}" dur="1" fill="hold"/><p:tgtEl><p:spTgt spid="40">` +
      `<p:txEl><p:pRg st="${at}" end="${at}"/></p:txEl></p:spTgt></p:tgtEl><p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst></p:cBhvr>` +
      '<p:to><p:strVal val="visible"/></p:to></p:set></p:childTnLst>',
    `presetID="3" presetClass="entr" presetSubtype="10" fill="hold" grpId="0" nodeType="${start}"`,
  )
const click = (...effects: string[]) =>
  par(
    `<p:childTnLst>${par(`<p:childTnLst>${effects.join('')}</p:childTnLst>`)}</p:childTnLst>`,
    'fill="hold"',
    'indefinite',
  )
/** the second paragraph comes with the first, the third on a click of its own */
const THIRD = click(effect(2, 'clickEffect'))
const TIMING =
  '<p:timing><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst><p:seq concurrent="1" nextAc="seek">' +
  `<p:cTn id="2" dur="indefinite" nodeType="mainSeq"><p:childTnLst>${click(effect(0, 'clickEffect'), effect(1, 'withEffect'))}${THIRD}</p:childTnLst></p:cTn>` +
  '<p:prevCondLst><p:cond evt="onPrev" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:prevCondLst><p:nextCondLst><p:cond evt="onNext" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:nextCondLst>' +
  '</p:seq></p:childTnLst></p:cTn></p:par></p:tnLst><p:bldLst><p:bldP spid="40" grpId="0" build="p"/></p:bldLst></p:timing>'

/** the slide's timing when the list says `lines` */
async function timing(...lines: string[]) {
  const zip = unzipSync(new Uint8Array(readFileSync(DECK)))
  zip[SLIDE] = strToU8(
    strFromU8(zip[SLIDE]!)
      .replace('</p:spTree>', `${LIST}</p:spTree>`)
      .replace('</p:clrMapOvr>', `</p:clrMapOvr>${TIMING}`),
  )
  const bytes = zipSync(zip)
  const { doc, source } = await importPptx(bytes)
  const snapshot = structuredClone(doc)
  const list = doc.pages[0]!.elements.at(-1) as TextElement
  expect(list.text).toBe('One\nTwo\nThree')
  list.text = lines.join('\n')
  const saved = await savePptxOnto(doc, { bytes, source, snapshot })
  expect(saved.notice).toEqual([])
  const slide = strFromU8(unzipSync(saved.bytes)[SLIDE]!)
  expect([...slide.matchAll(/<a:t>(\w+)<\/a:t>/g)].map((m) => m[1]).slice(-lines.length)).toEqual(
    lines,
  )
  return /<p:timing>.*<\/p:timing>/s.exec(slide)?.[0]
}

it('a paragraph added to a list that builds by paragraph leaves the timing as it was', async () => {
  expect(await timing('One', 'Two', 'Three', 'Four')).toBe(TIMING)
})

it('a paragraph removed from a list that builds by paragraph takes only the effect no paragraph has', async () => {
  expect(await timing('One', 'Two')).toBe(TIMING.replace(THIRD, ''))
  expect(await timing('Two', 'Three')).toBe(TIMING.replace(THIRD, ''))
})
