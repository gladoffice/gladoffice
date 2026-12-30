// SPDX-License-Identifier: Apache-2.0
// The save reads a slide again whoever rewrote its part, though upstream's code does not say so.
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import {
  materializeSlide,
  openPptx,
  reparseDeck,
  savePptx,
  savePptxToFile,
  type OpenedPptx,
} from '../../src/glad'

const deck = () =>
  openPptx(readFileSync(new URL('../fixtures/01_standard_business.pptx', import.meta.url)))

/** the first shape under another id, as a caller that renumbers shapes does it */
function renumber(opened: OpenedPptx, id: string): void {
  const slide = opened.deck.slides[0]!
  const { anchor } = slide.elements[0]!
  anchor.originalXml = anchor.originalXml.replace(
    /(<p:cNvPr\b[^>]*?\bid=")\d+/,
    (_all, start) => start + id,
  )
  slide.structureDirty = true
  materializeSlide(opened, 0)
}

describe('the save check', () => {
  it('a slide materializeSlide rewrote is checked', async () => {
    const good = await deck()
    renumber(good, '901')
    await expect(savePptx(good)).resolves.toBeInstanceOf(Uint8Array)
    const bad = await deck()
    renumber(bad, '9 & 1')
    await expect(savePptx(bad)).rejects.toThrow(/damaged XML in ppt\/slides\/slide1\.xml/)
  })

  it('also when the deck was parsed again since', async () => {
    const bad = await deck()
    renumber(bad, '9 & 1')
    await expect(savePptx(reparseDeck(bad))).rejects.toThrow(/damaged XML/)
  })

  it('a slide that lost an end tag is refused; the order of its parts is not looked for', async () => {
    const bad = await deck()
    const slide = bad.deck.slides[0]!
    expect(slide.bodySuffix).toMatch(/<\/p:cSld>[\s\S]*<p:clrMapOvr/)
    slide.bodySuffix = slide.bodySuffix.replace('</p:cSld>', '')
    slide.structureDirty = true
    await expect(savePptx(bad)).rejects.toThrow(/damaged XML in ppt\/slides\/slide1\.xml/)
  })

  it('also when it is written to a file, which is then not touched', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'save-check-'))
    try {
      const bad = await deck()
      renumber(bad, '9 & 1')
      const file = join(dir, 'a.pptx')
      await expect(savePptxToFile(bad, file)).rejects.toThrow(/damaged XML/)
      expect(existsSync(file)).toBe(false)
    } finally {
      rmSync(dir, { recursive: true })
    }
  })

  it('every other part that was written is checked too; one damaged in the file is let through', async () => {
    const write = (opened: OpenedPptx, path: string, xml: string) =>
      opened.archive.entries.set(path, new Uint8Array(Buffer.from(xml)))
    const bad = await deck()
    write(bad, 'ppt/diagrams/data1.xml', '<dgm:dataModel><dgm:pt></dgm:dataModel>')
    await expect(savePptx(bad)).rejects.toThrow(/damaged XML in ppt\/diagrams\/data1\.xml/)
    write(bad, 'ppt/diagrams/data1.xml', '<dgm:dataModel/>')
    const saved = await savePptx(bad)

    const zip = await JSZip.loadAsync(saved)
    zip.file('ppt/diagrams/data1.xml', '<dgm:dataModel>')
    const damaged = await openPptx(await zip.generateAsync({ type: 'uint8array' }))
    await expect(savePptx(damaged)).resolves.toBeInstanceOf(Uint8Array)
  })
})
