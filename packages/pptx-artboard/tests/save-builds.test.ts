// SPDX-License-Identifier: Apache-2.0
// A list that builds by paragraph keeps its slide's timing when a paragraph is added or removed
// (docs/spec/pptx-mapping.md, A changed shape keeps its own XML).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import type { TextElement } from '@gladoffice/artboard/model'
import { expect, it } from 'vitest'
import { importPptx, savePptxOnto, type PptxBase } from '../src/index'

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

const RELS = 'ppt/slides/_rels/slide1.xml.rels'
const SOUND = 'ppt/media/pop.wav'

/** the slide after saves in which the list says each of `texts`, and what the last one said */
async function saves(played: string, ...steps: (string[] | ((list: TextElement) => void))[]) {
  const texts = steps.filter((step) => Array.isArray(step))
  const zip = unzipSync(new Uint8Array(readFileSync(DECK)))
  const part = (path: string, from: string, to: string) =>
    (zip[path] = strToU8(strFromU8(zip[path]!).replace(from, () => to)))
  part(SLIDE, '</p:spTree>', `${LIST}</p:spTree>`)
  part(SLIDE, '</p:clrMapOvr>', `</p:clrMapOvr>${played}`)
  if (played.includes('rId90')) {
    const type = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/audio'
    const rel = `<Relationship Id="rId90" Type="${type}" Target="../media/pop.wav"/>`
    part(RELS, '</Relationships>', `${rel}</Relationships>`)
    part(
      '[Content_Types].xml',
      '<Default ',
      '<Default Extension="wav" ContentType="audio/x-wav"/><Default ',
    )
    zip[SOUND] = new Uint8Array(readFileSync(resolve(DECK, '../tone.wav')))
  }
  const bytes = zipSync(zip)
  const { doc, source } = await importPptx(bytes)
  let base: PptxBase = { bytes, source, snapshot: structuredClone(doc) }
  const list = doc.pages[0]!.elements.at(-1) as TextElement
  expect(list.text).toBe('One\nTwo\nThree')
  let said: string[] = []
  for (const step of steps) if (!Array.isArray(step)) step(list)
  for (const lines of texts) {
    list.text = lines.join('\n')
    const { notice, ...saved } = await savePptxOnto(doc, base)
    said = notice.map((n) => `${n.kind} ${n.element}`)
    base = { ...saved, snapshot: structuredClone(doc) }
  }
  const parts = unzipSync(base.bytes)
  const slide = strFromU8(parts[SLIDE]!)
  const lines = texts.at(-1)!
  expect([...slide.matchAll(/<a:t>(\w+)<\/a:t>/g)].map((m) => m[1]).slice(-lines.length)).toEqual(
    lines,
  )
  return { timing: /<p:timing\b.*<\/p:timing>/s.exec(slide)?.[0], said, parts }
}

const SEQUENCE = /<p:seq\b.*<\/p:seq>/s
/** plays on a click on the list itself */
const sequence = (...effects: string[]) =>
  '<p:seq concurrent="1" nextAc="seek"><p:cTn id="900" restart="whenNotActive" fill="hold" evtFilter="cancelBubble" nodeType="interactiveSeq"><p:stCondLst><p:cond evt="onClick" delay="0"><p:tgtEl><p:spTgt spid="40"/></p:tgtEl></p:cond></p:stCondLst>' +
  `<p:endSync evt="end" delay="0"><p:rtn val="all"/></p:endSync><p:childTnLst>${effects.join('')}</p:childTnLst></p:cTn>` +
  '<p:nextCondLst><p:cond evt="onClick" delay="0"><p:tgtEl><p:spTgt spid="40"/></p:tgtEl></p:cond></p:nextCondLst></p:seq>'
/** twice, which Slides cannot say */
const twice = (at: number) =>
  click(effect(at, 'clickEffect').replace('presetID', 'repeatCount="2000" presetID'))
/** only the last paragraph comes on a click */
const LAST = TIMING.replace(
  /(?<=nodeType="mainSeq"><p:childTnLst>).*(?=<\/p:childTnLst><\/p:cTn><p:prevCondLst>)/s,
  () => THIRD,
)

/** the slide's timing when the list says `lines` */
async function timing(...lines: string[]) {
  const saved = await saves(TIMING, lines)
  expect(saved.said).toEqual([])
  return saved.timing
}

it('a paragraph added to a list that builds by paragraph leaves the timing as it was, and the save says it is not in the build', async () => {
  const { timing, said } = await saves(TIMING, ['One', 'Two', 'Three', 'Four'])
  expect(timing).toBe(TIMING)
  expect(said).toEqual(['animation-effect paragraph'])
})

it('a paragraph brought back after a save without it has no effect, and the save says so', async () => {
  const { timing, said } = await saves(TIMING, ['One', 'Two'], ['One', 'Two', 'Three'])
  expect(timing).toBe(TIMING.replace(THIRD, ''))
  expect(said).toEqual(['animation-effect paragraph'])
})

it('an effect goes with its paragraph as a whole: what it does to the whole shape after, its sound, and in a click sequence', async () => {
  const after =
    '<p:subTnLst><p:set><p:cBhvr override="childStyle"><p:cTn dur="1" fill="hold" display="0" masterRel="nextClick" afterEffect="1"/><p:tgtEl><p:spTgt spid="40"/></p:tgtEl>' +
    '<p:attrNameLst><p:attrName>ppt_c</p:attrName></p:attrNameLst></p:cBhvr><p:to><p:clrVal><a:srgbClr val="808080"/></p:clrVal></p:to></p:set>' +
    '<p:audio><p:cMediaNode><p:cTn display="0" masterRel="sameClick"><p:stCondLst><p:cond evt="begin" delay="0"/></p:stCondLst></p:cTn><p:tgtEl><p:sndTgt r:embed="rId90" name="pop.wav"/></p:tgtEl></p:cMediaNode></p:audio></p:subTnLst>'
  const third = click(
    effect(2, 'clickEffect').replace(
      /<\/p:childTnLst>(?=<\/p:cTn><\/p:par>$)/,
      (end) => end + after,
    ),
  )
  const [first, last] = [twice(0), twice(2)]
  const played = (end: string, ...effects: string[]) =>
    TIMING.replace(THIRD, () => end).replace('</p:seq>', (s) => s + sequence(...effects))
  const saved = await saves(played(third, first, last), ['One', 'Two'])
  expect(saved.timing).toBe(played('', first))
  expect(saved.parts[SOUND]).toBeUndefined()
  expect(strFromU8(saved.parts[RELS]!)).not.toContain('rId90')
})

it('a list that lost its only effect with a paragraph says so when the paragraph is back', async () => {
  const { timing, said } = await saves(LAST, ['One', 'Two'], ['One', 'Two', 'Three'])
  expect(timing).toBeUndefined()
  expect(said).toEqual(['animation-effect paragraph'])
})

it('the main sequence goes with its only effect when a sound keeps the timing', async () => {
  const sound =
    '<p:audio><p:cMediaNode vol="80000"><p:cTn id="950" fill="hold" display="0"><p:stCondLst><p:cond delay="indefinite"/></p:stCondLst></p:cTn><p:tgtEl><p:spTgt spid="2"/></p:tgtEl></p:cMediaNode></p:audio>'
  const played = LAST.replace('</p:seq>', (end) => end + sound)
  const { timing } = await saves(played, ['One', 'Two'])
  expect(timing).toBe(played.replace(SEQUENCE, '').replace(/<p:bldLst>.*<\/p:bldLst>/, ''))
})

it('a click sequence that loses its only effect leaves the effects of other shapes as they were', async () => {
  /** the text box above the list comes with blinds, and a click on it brings the third paragraph */
  const box = (xml: string) => xml.replaceAll('spTgt spid="40"', 'spTgt spid="2"')
  const blinds = box(click(effect(0, 'clickEffect'))).replace(
    /<p:spTgt spid="2"><p:txEl>.*?<\/p:spTgt>/,
    '<p:spTgt spid="2"/>',
  )
  const own = LAST.replace(THIRD, () => blinds).replace(
    /<p:bldP[^>]*>/,
    '<p:bldP spid="2" grpId="0"/>',
  )
  const played = own
    .replace('</p:seq>', (end) => end + box(sequence('@')).replace('@', () => THIRD))
    .replace('</p:bldLst>', (end) => '<p:bldP spid="40" grpId="0" build="p"/>' + end)
  const { timing, said } = await saves(played, ['One', 'Two'])
  expect(timing).toBe(own)
  expect(said).toEqual([])
})

it('a build entry goes with the last effect of its group', async () => {
  const exit = THIRD.replace('presetClass="entr"', 'presetClass="exit"').replace(
    'grpId="0"',
    'grpId="1"',
  )
  const entry = '<p:bldP spid="40" grpId="1" build="p"/>'
  const played = TIMING.replace(THIRD, () => exit).replace('</p:bldLst>', (end) => entry + end)
  const { timing } = await saves(played, ['One', 'Two'])
  expect(timing).toBe(played.replace(exit, '').replace(entry, ''))
})

it('a paragraph added to a list a kept click sequence builds is named also when the rest is written again', async () => {
  const played = TIMING.replace('</p:seq>', (end) => end + sequence(twice(0), twice(1), twice(2)))
  const { said } = await saves(played, ['One', 'Two', 'Three', 'Four'], (list) => {
    list.animation = { ...list.animation!, duration: 2 }
  })
  expect(said).toContain('animation-effect paragraph')
})

it('a paragraph added to a list written again is not named for another list a kept click sequence builds', async () => {
  const box = (xml: string) => xml.replaceAll('spTgt spid="40"', 'spTgt spid="2"')
  const played = TIMING.replace('</p:seq>', (end) => end + box(sequence(twice(0))))
  const { said } = await saves(played, ['One', 'Two', 'Three', 'Four'], (list) => {
    list.animation = { ...list.animation!, duration: 2 }
  })
  expect(said).not.toContain('animation-effect paragraph')
})

/** the paragraph of each effect, in the order they play */
const played = (xml: string | undefined) =>
  [...xml!.matchAll(/<p:pRg st="(\d+)" end="\1"/g)].map((m) => Number(m[1]))

it('a paragraph removed from a list that builds by paragraph takes its own effect, the others go on with theirs', async () => {
  expect(await timing('One', 'Two')).toBe(TIMING.replace(THIRD, ''))
  // the second came with the first, the third on a click of its own
  const left = await timing('Two', 'Three')
  expect(played(left)).toEqual([0, 1])
  expect([...left!.matchAll(/nodeType="(\w+Effect)"/g)].map((m) => m[1])).toEqual([
    'withEffect',
    'clickEffect',
  ])
  expect(played(await timing('One', 'Three'))).toEqual([0, 1])
})

it('a timing that carries a namespace is kept up with the paragraphs like any other', async () => {
  const named = TIMING.replace('<p:timing>', '<p:timing xmlns:p14="urn:p14">')
  const { timing } = await saves(named, ['Two', 'Three'])
  expect(timing).toMatch(/^<p:timing xmlns:p14="urn:p14">/)
  expect(played(timing)).toEqual([0, 1])
})

it('paragraphs in another order or typed again keep their effects', async () => {
  expect(played(await timing('Three', 'One', 'Two'))).toEqual([1, 2, 0])
  expect(await timing('One', 'Second', 'Three')).toBe(TIMING)
  expect(played(await timing('Three', 'Second', 'One'))).toEqual([2, 1, 0])
  const added = await saves(TIMING, ['Zero', 'One', 'Two', 'Three'])
  expect(played(added.timing)).toEqual([1, 2, 3])
  expect(added.said).toEqual(['animation-effect paragraph'])
})

it('a save says so when it cannot tell which paragraph an effect belongs to', async () => {
  const { timing, said } = await saves(TIMING, ['Another', 'Three'])
  expect(played(timing)).toEqual([0, 1])
  expect(said).toEqual(['animation-effect paragraph'])
  // the two before it have no effect
  expect((await saves(LAST, ['Another', 'Three'])).said).toEqual([])
})
