// SPDX-License-Identifier: Apache-2.0
// Interactive slides in PowerPoint (docs/spec/editors/presentation.md, Interactive slides,
// Exports): still boxes showing the defaults, nothing counted as left out.
import { describe, expect, it } from 'vitest'
import { createDocument, createFormControl, createText } from '@gladoffice/artboard/model'
import { openPptx } from '@gladoffice/pptx-engine'
import { exportPptx } from '../src/index'

describe('interactive slides in pptx', () => {
  it('PPTX writes a number input as a text box with its value and a result as its text', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Calculator' })
    doc.pages[0]!.elements = [
      createFormControl('number', {
        id: 'price',
        fieldName: 'price',
        label: 'Unit price',
        value: '12.5',
        min: 0,
        max: 100,
        x: 100,
        y: 100,
        width: 400,
        height: 90,
        fontSize: 24,
        fill: '#fff4d6',
        stroke: '#c0392b',
        strokeWidth: 2,
        radius: 12,
      }),
      createText({
        id: 'total',
        x: 100,
        y: 300,
        width: 600,
        height: 80,
        text: '$37.50',
        calc: { formula: 'price * 3', decimals: 2, prefix: '$', suffix: '' },
      }),
    ]
    const { bytes, notice } = await exportPptx(doc)
    expect(notice).toEqual([])
    const opened = await openPptx(bytes)
    const xml = new TextDecoder().decode(opened.archive.entries.get('ppt/slides/slide1.xml')!)
    // the label and the default value as text, the field with its fill, border and corners
    expect(xml).toContain('>Unit price<')
    expect(xml).toContain('>12.5<')
    expect(xml).toContain('prst="roundRect"')
    expect(xml).toContain('FFF4D6')
    expect(xml).toContain('C0392B')
    // the result is its stored text
    expect(xml).toContain('>$37.50<')
  })
})
