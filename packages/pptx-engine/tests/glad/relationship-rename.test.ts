// SPDX-License-Identifier: Apache-2.0
// Pasting and merging rename relationship ids; a new id may equal another picture's old one.
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'
import {
  copyElementData,
  extractMergeSlideSource,
  mergeSlideFromSource,
  openPptx,
  pasteElements,
  type OpenedPptx,
} from '../../src/glad'

const file = join(dirname(fileURLToPath(import.meta.url)), '../fixtures/01_standard_business.pptx')
const IMAGE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image'
const picture = (id: number, name: string, rid: string) =>
  `<p:pic><p:nvPicPr><p:cNvPr id="${id}" name="${name}"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="9" cy="9"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`
const group = (inner: string) =>
  `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="90" name="G"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="9" cy="9"/><a:chOff x="0" y="0"/><a:chExt cx="9" cy="9"/></a:xfrm></p:grpSpPr>${inner}</p:grpSp>`

/** the bytes of the pictures named A and B on a slide, by its own relationships */
function pictures(opened: OpenedPptx, slideIndex: number, xml: string): (number | undefined)[] {
  const slide = opened.deck.slides[slideIndex]!
  const rels = opened.archive.readRels(slide.path)
  return ['A', 'B'].map((name) => {
    const rid = new RegExp(`name="${name}".*?r:embed="([^"]+)"`, 's').exec(xml)![1]!
    const target = rels.get(rid)!.target.replace('../', 'ppt/')
    return opened.archive.readBytes(target)?.[0]
  })
}

it('a pasted group keeps each picture when a new relationship id equals another old one', async () => {
  const opened = await openPptx(readFileSync(file))
  opened.archive.entries.set('ppt/media/a.png', Buffer.from([1]))
  opened.archive.entries.set('ppt/media/b.png', Buffer.from([2]))
  const slide = opened.deck.slides[0]!
  const rels = opened.archive.readText('ppt/slides/_rels/slide1.xml.rels')!
  const next = Math.max(...[...rels.matchAll(/Id="rId(\d+)"/g)].map((m) => Number(m[1]))) + 1
  const item = {
    ...copyElementData(opened, slide, slide.elements[0]!),
    xml: group(picture(91, 'A', `rId${next - 1}`) + picture(92, 'B', `rId${next}`)),
    rels: [
      { rid: `rId${next - 1}`, type: IMAGE, target: 'ppt/media/a.png', external: false },
      { rid: `rId${next}`, type: IMAGE, target: 'ppt/media/b.png', external: false },
    ],
  }
  const pasted = pasteElements(opened, 0, [item], { dx: 0, dy: 0 })!
  const el = pasted.slide.elements.find((e) => e.id === pasted.elementIds[0])!
  const xml = copyElementData(opened, pasted.slide, el).xml
  expect(pictures(opened, 0, xml)).toEqual([1, 2])
})

it('a merged slide keeps each picture when its relationships are listed last id first', async () => {
  const opened = await openPptx(readFileSync(file))
  const source = (await extractMergeSlideSource(readFileSync(file)))!
  const merged = mergeSlideFromSource(opened, {
    ...source,
    slideXml: source.slideXml.replace(
      '</p:spTree>',
      () => `${picture(91, 'A', 'rId2')}${picture(92, 'B', 'rId1')}</p:spTree>`,
    ),
    rels: [
      { id: 'rId2', type: IMAGE, target: '../media/a.png' },
      { id: 'rId1', type: IMAGE, target: '../media/b.png' },
    ],
    media: [
      { path: 'ppt/media/a.png', bytes: Buffer.from([1]) },
      { path: 'ppt/media/b.png', bytes: Buffer.from([2]) },
    ],
  })!
  const at = opened.deck.slides.indexOf(merged)
  expect(pictures(opened, at, opened.archive.readText(merged.path)!)).toEqual([1, 2])
})
