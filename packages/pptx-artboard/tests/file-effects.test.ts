// SPDX-License-Identifier: Apache-2.0
// Effects of the file over edits, copies and saves (docs/spec/pptx-mapping.md, Animation presets).
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { expect, it } from 'vitest'
import {
  createDocument,
  createShape,
  createText,
  effectsOf,
  type ArtboardDocument,
  type ElementAnimation,
} from '@gladoffice/artboard/model'
import { validatePptx, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'
import { exportPptx, importPptx, savePptxOnto, type PptxBase } from '../src/index'

const part = (n: number) => `ppt/slides/slide${n}.xml`
const spin = (order: number): ElementAnimation => ({
  effect: 'spin',
  duration: 700,
  delay: 0,
  trigger: 'click',
  order,
})

/** Two slides: on the first a shape with Spins, of which the `repeating`th plays three times, and
 * a shape with a Fade; the second has a shape. Edits and saves, one after another. */
async function session(spins: number, repeating: number) {
  const made = createDocument({ width: 960, height: 540 })
  const box = (x: number) => createShape({ shapeId: 'rect', x, y: 100, width: 100, height: 100 })
  const [one, two] = [box(100), box(300)]
  const [first, ...rest] = Array.from({ length: spins }, (_, i) => spin(i + 1))
  Object.assign(one, { animation: first, ...(rest.length ? { animations: rest } : {}) })
  two.animation = { ...spin(9), effect: 'fade' }
  made.pages[0]!.elements = [one, two]
  made.pages.push({ ...structuredClone(made.pages[0]!), id: 'second', elements: [box(500)] })
  const zip = unzipSync((await exportPptx(made)).bytes)
  let n = 0
  zip[part(1)] = strToU8(
    strFromU8(zip[part(1)]!).replace(/presetID="8" /g, (id) =>
      ++n === repeating ? `${id}repeatCount="3000" ` : id,
    ),
  )
  const bytes = zipSync(zip)
  const { doc, source } = await importPptx(bytes)
  let base: PptxBase = { bytes, source, snapshot: structuredClone(doc) }
  return {
    doc,
    /** each slide's effects as the save wrote them (`8x3`: a Spin three times), and its notice */
    async save(now: ArtboardDocument = doc) {
      // the first slide's timing is written again
      now.pages[0]!.elements.find((e) => e.animation?.effect === 'fade')!.animation!.delay += 10
      const saved = await savePptxOnto(now, base)
      if (xmllintAvailable()) expect(await validatePptx(saved.bytes)).toEqual([])
      base = { bytes: saved.bytes, source: saved.source, snapshot: structuredClone(now) }
      const files = unzipSync(saved.bytes)
      const slides = [1, 2].map((i) =>
        [...strFromU8(files[part(i)]!).matchAll(/<p:cTn [^>]*presetID="(\d+)"[^>]*>/g)].map(
          (m) => m[1] + (m[0].includes('repeatCount="3000"') ? 'x3' : ''),
        ),
      )
      return { slides, notice: saved.notice.map((n) => n.element) }
    },
  }
}

it('of two effects that do the same, the one deleted is the one that goes', async () => {
  const s = await session(2, 2)
  const [box] = s.doc.pages[0]!.elements
  box!.animation = box!.animations!.pop()!
  expect(await s.save()).toEqual({ slides: [['8x3', '10'], []], notice: [] })
})

it('of two effects that do the same, each keeps its own repeat in another order', async () => {
  const s = await session(2, 2)
  const [first, second] = effectsOf(s.doc.pages[0]!.elements[0]!)
  first!.order = 2
  second!.order = 1
  expect((await s.save()).slides[0]).toEqual(['8x3', '8', '10'])
})

it('a copied object’s effect is the one it was copied from, on another slide too', async () => {
  const s = await session(1, 1)
  const [one, two] = s.doc.pages
  one!.elements.push({ ...structuredClone(one!.elements[0]!), id: 'copy' })
  two!.elements.push({ ...structuredClone(one!.elements[0]!), id: 'pasted' })
  expect(await s.save()).toEqual({ slides: [['8x3', '8x3', '10'], ['8x3']], notice: [] })
})

it('an effect changed or deleted comes back as the file had it when that is undone after a save', async () => {
  const s = await session(1, 1)
  const before = structuredClone(s.doc)
  const [box] = s.doc.pages[0]!.elements
  box!.animation!.duration = 900
  expect(await s.save()).toEqual({ slides: [['8', '10'], []], notice: ['spin'] })
  delete box!.animation
  expect(await s.save()).toEqual({ slides: [['10'], []], notice: [] })
  expect(await s.save(before)).toEqual({ slides: [['8x3', '10'], []], notice: [] })
})

it('a duplicated slide’s effect is named by the save that writes less of it, whatever the original’s did', async () => {
  const s = await session(1, 1)
  const [one, two] = s.doc.pages
  two!.elements.push({ ...structuredClone(one!.elements[0]!), id: 'copy' })
  await s.save()
  one!.elements[0]!.animation!.duration = 900
  expect((await s.save()).notice).toEqual(['spin'])
  two!.elements[1]!.animation!.duration = 900
  expect((await s.save()).notice).toEqual(['spin'])
  expect((await s.save()).notice).toEqual([])
})

it('an effect pasted from another deck is named, as its repeat stays behind', async () => {
  const [from, s] = [await session(1, 1), await session(1, 2)]
  s.doc.pages[1]!.elements.push({ ...from.doc.pages[0]!.elements[0]!, id: 'pasted' })
  expect(await s.save()).toEqual({ slides: [['8', '10'], ['8']], notice: ['spin'] })
  expect((await s.save()).notice).toEqual([])
})

it('an option changed in place is written, not the file’s own', async () => {
  const s = await session(1, 1)
  const { animation } = s.doc.pages[0]!.elements[0]!
  animation!.params = { ...animation!.params, turns: -1 }
  expect((await s.save()).notice).toEqual(['spin'])
})

/** A text of two paragraphs with these effects and a shape with a Fade, `edit` made in the file's
 * XML; what a save writes once the Fade has another delay. */
async function textDeck(
  effects: Partial<ElementAnimation>[],
  edit: (xml: string) => string,
  width = 960,
) {
  const made = createDocument({ width: 960, height: 540 })
  const text = createText({ text: 'One\nTwo', x: 0, y: 0, width: 400 })
  const [first, ...rest] = effects.map((e, i) => ({ ...spin(i + 1), ...e }))
  Object.assign(text, { animation: first, animations: rest })
  const box = createShape({ shapeId: 'rect', x: 500, y: 100, width: 100, height: 100 })
  box.animation = { ...spin(9), effect: 'fade' }
  made.pages[0]!.elements = [text, box]
  const zip = unzipSync((await exportPptx(made)).bytes)
  zip[part(1)] = strToU8(edit(strFromU8(zip[part(1)]!)))
  const show = 'ppt/presentation.xml'
  zip[show] = strToU8(
    strFromU8(zip[show]!).replace(/(<p:sldSz cx=")\d+/, (_, head) => head + width * 9525),
  )
  const bytes = zipSync(zip)
  const { doc, source } = await importPptx(bytes)
  let base: PptxBase = { bytes, source, snapshot: structuredClone(doc) }
  const [words, last] = doc.pages[0]!.elements
  return {
    text: words!,
    async save() {
      last!.animation!.delay += 10
      const saved = await savePptxOnto(doc, base)
      base = { bytes: saved.bytes, source: saved.source, snapshot: structuredClone(doc) }
      const xml = strFromU8(unzipSync(saved.bytes)[part(1)]!)
      return { xml, notice: saved.notice.map((n) => n.element) }
    },
  }
}
const thrice = (id: number) => (xml: string) =>
  xml.replace(`presetID="${id}" `, (m) => `${m}repeatCount="3000" `)

it('a repeated motion path stays on a slide of a width in part pixels', async () => {
  const s = await textDeck(
    [{ effect: 'path', path: 'M 0 0 L 240 0' }],
    (xml) => xml.replace(/(presetClass="path" )/, '$1repeatCount="3000" '),
    1122.52,
  )
  const { xml, notice } = await s.save()
  expect(xml).toContain('repeatCount="3000"')
  expect(notice).toEqual([])
})

it('a kept effect’s build entry is its own after a By Paragraph build is put before it', async () => {
  const s = await textDeck([{}], thrice(8))
  s.text.animations = [s.text.animation!]
  s.text.animation = { ...spin(0), effect: 'fade', byParagraph: true }
  for (let i = 0; i < 2; i++) {
    const { xml } = await s.save()
    const spid = /<p:cTn [^>]*presetID="8"[\s\S]*?spid="(\d+)"/.exec(xml)![1]
    const grp = /<p:cTn (?=[^>]*presetID="8")[^>]*grpId="(\d+)"/.exec(xml)![1]
    const entry = new RegExp(`<p:bldP [^>]*spid="${spid}" grpId="${grp}"[^>]*>`).exec(xml)![0]
    expect(entry).not.toContain('build=')
  }
})

it('a repeat on one paragraph of a build, and a turn of another amount, go with a notice', async () => {
  const lines = await textDeck([{ effect: 'fade', byParagraph: true }], (xml) => {
    let n = 0
    return xml.replace(/presetID="10" /g, (m) => (++n === 2 ? `${m}repeatCount="3000" ` : m))
  })
  expect((await lines.save()).notice).toEqual(['fade'])
  const turn = await textDeck([{}], (xml) => xml.replace('by="21600000"', 'by="2700000"'))
  turn.text.animation!.duration = 800
  expect((await turn.save()).notice).toEqual(['spin'])
})
