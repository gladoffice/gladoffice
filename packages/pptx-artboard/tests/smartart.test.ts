// SPDX-License-Identifier: Apache-2.0
// Inserted SmartArt in PowerPoint files (docs/spec/editors.md, SmartArt).
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  createDocument,
  SMARTART_LAYOUTS,
  smartArt,
  type GroupElement,
  type TextElement,
} from '@gladoffice/artboard/model'
import { buildRenderSlide, type GroupRenderNode } from '@gladoffice/pptx-render'
import { validatePptx, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'
import { compatReasons, exportPptx, importPptx } from '../src/index'
import { openPptx } from '@gladoffice/pptx-engine'

describe('SmartArt', () => {
  it('imports SmartArt drawing labels and child text from the Office fixture', async () => {
    const bytes = new Uint8Array(
      readFileSync(resolve(import.meta.dirname, '../../../fixtures/slides/06-smartart.pptx')),
    )
    const { doc } = await importPptx(bytes)
    const expected = [
      ['Parcel', 'Pallet', 'Cold chain', 'Freight', 'Returns'],
      [
        'People\n• 120 seasonal drivers\n• Training from 1 Nov',
        'Fleet\n• 40 rented vans\n• Night charging',
        'Hubs\n• Hamburg at full shift\n• Overflow in Bremen',
        'Customers\n• Cut-off moved to 18:00',
      ],
    ]
    const opened = await openPptx(bytes)
    expected.forEach((labels, i) => {
      const diagram = doc.pages[i]!.elements.find((el) => el.type === 'group') as GroupElement
      expect(diagram).toBeDefined()
      expect(diagram.children.filter((el) => el.type === 'shape')).toHaveLength(labels.length)
      const texts = diagram.children.filter((el): el is TextElement => el.type === 'text')
      // the list style is per box, so the child bullets are not drawn (TODO.md)
      expect(texts.map((el) => el.text)).toEqual(labels.map((text) => text.replaceAll('• ', '')))
      for (const text of texts) {
        const block = diagram.children.find(
          (el) => el.type === 'shape' && el.x === text.x && el.y === text.y,
        )
        expect(block).toMatchObject({ width: text.width, height: text.height })
      }
      const rendered = buildRenderSlide(opened.deck.slides[i]!, opened.deck.size, {
        fitWidthPx: doc.width,
      })
      const group = rendered.nodes.find((node) => node.type === 'group') as GroupRenderNode
      const renderedTexts = group.children.flatMap((node) =>
        node.type === 'shape' && node.text
          ? [node.text.lines.flatMap((line) => line.runs.map((run) => run.text)).join('')]
          : [],
      )
      expect(renderedTexts.map((text) => text.replace(/\s/g, ''))).toEqual(
        labels.map((text) => text.replace(/\s/g, '')),
      )
    })
  })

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
