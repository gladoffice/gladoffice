// SPDX-License-Identifier: Apache-2.0
// Shape outline (docs/spec/editors.md, Shape outline).
import { describe, expect, it } from 'vitest'
import { parseGladOfficeFile, serializeDoc } from '../export/gladoffice-file'
import { createDocument, createShape } from './factory'
import { applyStyle, extractStyle } from './style'

const gradient = {
  type: 'linear' as const,
  angle: 90,
  stops: [
    { color: '#ff0000', offset: 0 },
    { color: '#0000ff', offset: 1 },
  ],
}

describe('shape outline', () => {
  it('a gradient outline, caps, joins and compound lines keep in gladoffice and copy style', () => {
    const doc = createDocument({ width: 800, height: 600 })
    const shape = createShape({
      stroke: '#ff0000',
      strokeWidth: 6,
      strokeGradient: gradient,
      strokeCap: 'round',
      strokeJoin: 'bevel',
      strokeCompound: 'dbl',
    })
    doc.pages[0]!.elements.push(
      shape,
      createShape({
        strokeGradient: { type: 'linear', angle: 0, stops: [] } as never,
        strokeCap: 'butt' as never,
        strokeJoin: 'x' as never,
        strokeCompound: 'sng' as never,
      }),
    )
    const [a, b] = parseGladOfficeFile(serializeDoc(doc)).pages[0]!.elements
    expect(a).toMatchObject({
      strokeGradient: gradient,
      strokeCap: 'round',
      strokeJoin: 'bevel',
      strokeCompound: 'dbl',
    })
    for (const k of ['strokeGradient', 'strokeCap', 'strokeJoin', 'strokeCompound'])
      expect(b).not.toHaveProperty(k)
    const target = createShape()
    applyStyle(target, extractStyle(shape))
    expect(target).toMatchObject({ strokeGradient: gradient, strokeCompound: 'dbl' })
  })
})
