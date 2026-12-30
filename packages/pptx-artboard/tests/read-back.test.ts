// SPDX-License-Identifier: Apache-2.0
// A kept shape is read again before it goes into the file (docs/spec/pptx-mapping.md, A changed
// shape keeps its own XML, Read back).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { openPptx } from '@gladoffice/pptx-engine'
import { expect, it } from 'vitest'
import { readsBack } from '../src/read-back'

const DECK = resolve(import.meta.dirname, '../../../fixtures/generated/chart-deck.pptx')

const red = '<a:solidFill><a:srgbClr val="FF0000"/></a:solidFill>'
const blue = '<a:solidFill><a:srgbClr val="0000FF"/></a:solidFill>'
const line =
  '<a:ln w="25400" cap="rnd"><a:solidFill><a:schemeClr val="accent2"/></a:solidFill></a:ln>'
const glow = '<a:effectLst><a:glow rad="63500"><a:srgbClr val="00FF00"/></a:glow></a:effectLst>'
const shape = (looks: string, text = 'Sales') =>
  '<p:sp><p:nvSpPr><p:cNvPr id="40" name="Box"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>' +
  '<a:xfrm><a:off x="0" y="0"/><a:ext cx="914400" cy="914400"/></a:xfrm>' +
  `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>${looks}</p:spPr>` +
  `<p:txBody><a:bodyPr/><a:p><a:r><a:t>${text}</a:t></a:r></a:p></p:txBody></p:sp>`

it('a shape that misses the edit, or lost something else, does not read back', async () => {
  const opened = await openPptx(new Uint8Array(readFileSync(DECK)))
  const { path } = opened.deck.slides[0]!
  const before = opened.archive.readText(path)
  const read = (kept: string) =>
    readsBack({ opened, index: 0 }, kept, shape(red + line + glow), shape(red), shape(blue))
  // the texts are compared where they are written
  expect(read(shape(blue + line + glow, 'Total'))).toBe(true)
  expect(read(shape(red + line + glow))).toBe(false)
  expect(read(shape(blue + glow))).toBe(false)
  expect(read(shape(blue + line.replace(' cap="rnd"', '') + glow))).toBe(false)
  expect(read(shape(blue + line))).toBe(false)
  expect(read(shape(blue + line + glow) + shape(red))).toBe(false)
  // the corners of an outline that had no colour show up with the colour, and are no loss
  const bare = '<a:ln w="9525"><a:noFill/><a:miter lim="800000"/></a:ln>'
  const drawn = (rest = '') => `<a:ln w="25400">${blue}${rest}</a:ln>`
  const outlined = (kept: string) =>
    readsBack({ opened, index: 0 }, shape(kept), shape(bare), shape(''), shape(drawn()))
  expect(outlined(drawn('<a:miter lim="800000"/>'))).toBe(true)
  expect(outlined('<a:ln w="9525"><a:noFill/></a:ln>')).toBe(false)
  expect(opened.archive.readText(path)).toBe(before)
})
