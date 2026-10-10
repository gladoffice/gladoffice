// SPDX-License-Identifier: Apache-2.0
// Inserted SmartArt in PowerPoint files (docs/spec/editors.md, SmartArt).
import { describe, expect, it } from 'vitest'
import {
  createDocument,
  SMARTART_LAYOUTS,
  smartArt,
  type TextElement,
} from '@gladoffice/artboard/model'
import { validatePptx, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'
import { compatReasons, exportPptx, importPptx } from '../src/index'
import { openPptx } from '@gladoffice/pptx-engine'

describe('SmartArt', () => {
  it('inserted SmartArt round-trips through PowerPoint as its shapes and text', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'SmartArt' })
    doc.pages = SMARTART_LAYOUTS.map(({ id }) => {
      const g = smartArt(id, 1100, 600, 'Step')
      g.x = 400
      g.y = 240
      return { ...createDocument({ width: 1920, height: 1080, name: '' }).pages[0]!, elements: [g] }
    })
    const { bytes } = await exportPptx(doc)
    if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
    expect(compatReasons(await openPptx(bytes))).toEqual([])
    const { doc: back } = await importPptx(bytes)
    back.pages.forEach((page, i) => {
      const texts = page.elements.filter((e) => e.type === 'text') as TextElement[]
      const want = doc.pages[i]!.elements[0]!
      const count =
        want.type === 'group' ? want.children.filter((c) => c.type === 'text').length : 0
      expect(
        texts.map((t) => t.text),
        SMARTART_LAYOUTS[i]!.id,
      ).toEqual(Array(count).fill('Step'))
    })
  })
})
