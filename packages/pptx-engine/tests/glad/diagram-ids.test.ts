// SPDX-License-Identifier: Apache-2.0
// SmartArt and picture effects are written under GladOffice's own names; a file GenOffice wrote
// is still known as its own kind of diagram.
import JSZip from 'jszip'
import { expect, it } from 'vitest'
import { addDiagram, createBlankPptx, openPptx, savePptx, setDiagramItems } from '../../src/glad'

const names = async (bytes: Uint8Array) => {
  const zip = await JSZip.loadAsync(bytes)
  const parts = Object.keys(zip.files).filter((p) => /^ppt\/diagrams\/\w+\.xml$/.test(p))
  const texts = await Promise.all(parts.map((p) => zip.file(p)!.async('string')))
  return { zip, parts, texts, all: texts.join('\n') }
}

it("a diagram names our layouts, and one with GenOffice's names opens as the same diagram", async () => {
  const opened = await openPptx(await createBlankPptx())
  expect(
    addDiagram(opened, 0, {
      layout: 'basicProcess',
      items: ['A', 'B'],
      offset: { x: 0, y: 0, cx: 4572000, cy: 2286000 },
    }),
  ).toBeTruthy()
  const ours = await names(await savePptx(opened))
  expect(ours.all).toContain('urn:gladoffice/officeart/layout/basicProcess')
  expect(ours.all).not.toMatch(/genoffice|genspark/i)

  for (const part of ours.parts)
    ours.zip.file(
      part,
      (await ours.zip.file(part)!.async('string')).replaceAll('urn:gladoffice/', 'urn:genoffice/'),
    )
  const file = await ours.zip.generateAsync({ type: 'uint8array' })
  const theirs = await openPptx(file)
  const own = (await openPptx(await savePptx(opened))).deck.slides[0]!.elements.at(-1)!
  const read = theirs.deck.slides[0]!.elements.at(-1)!
  expect(own.type === 'passthrough' && own.diagram).toBeTruthy()
  expect(read.type === 'passthrough' && read.diagram).toEqual(
    own.type === 'passthrough' && own.diagram,
  )

  // a part keeps its bytes until it is edited; then its diagram's parts change names together
  expect((await names(await savePptx(theirs))).texts).toEqual((await names(file)).texts)
  expect(setDiagramItems(theirs, 0, read.id, ['A', 'C'])).toBeTruthy()
  expect((await names(await savePptx(theirs))).all).not.toMatch(/genoffice/i)
})
