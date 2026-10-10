// SPDX-License-Identifier: Apache-2.0
// Text box options (docs/spec/editors.md, Text box options; parity rows 200, 201).
import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import {
  createDocument,
  createText,
  type ArtboardDocument,
  type TextElement,
} from '@gladoffice/artboard/model'
import { exportPptx, importPptx } from '../src/index'

const slideXml = (bytes: Uint8Array) => strFromU8(unzipSync(bytes)['ppt/slides/slide1.xml']!)

async function roundTrip(doc: ArtboardDocument) {
  const { validatePptx, xmllintAvailable } =
    await import('../../../tools/ooxml-validate/validate-pptx.mjs')
  const { bytes } = await exportPptx(doc)
  if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
  const back = (await importPptx(bytes)).doc.pages[0]!.elements as TextElement[]
  return { bytes, back }
}

describe('text box options', () => {
  it('shrink autofit round-trips through PowerPoint with nominal sizes', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Shrink' })
    doc.pages[0]!.elements.push(
      createText({
        text: 'A long title that does not fit',
        fontSize: 80,
        width: 600,
        height: 120,
        autoHeight: false,
        autofit: 'shrink',
        fontScale: 0.625,
        lnSpcReduction: 0.2,
      }),
    )
    const { bytes, back } = await roundTrip(doc)
    expect(slideXml(bytes)).toContain('<a:normAutofit fontScale="62500" lnSpcReduction="20000"/>')
    expect(back[0]).toMatchObject({
      autofit: 'shrink',
      fontScale: 0.625,
      lnSpcReduction: 0.2,
      fontSize: 80,
      autoHeight: false,
    })
    // a shrinking box at full size writes a bare normAutofit
    delete doc.pages[0]!.elements[0]!.fontScale
    delete doc.pages[0]!.elements[0]!.lnSpcReduction
    const plain = await roundTrip(doc)
    expect(slideXml(plain.bytes)).toContain('<a:normAutofit/>')
    expect(plain.back[0]).toMatchObject({ autofit: 'shrink', fontSize: 80 })
    expect(plain.back[0]!.fontScale).toBeUndefined()
  })
})
