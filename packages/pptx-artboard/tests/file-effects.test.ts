// SPDX-License-Identifier: Apache-2.0
// Effects of the file over edits, copies and saves (docs/spec/pptx-mapping.md, Animation presets).
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { expect, it } from 'vitest'
import {
  createDocument,
  createShape,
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
