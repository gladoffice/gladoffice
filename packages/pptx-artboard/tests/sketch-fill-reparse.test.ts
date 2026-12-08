// SPDX-License-Identifier: Apache-2.0
// Hand-drawn fills in PowerPoint (docs/spec/editors/design-formatting.md, Hand-drawn fills):
// grouping each shape with its fill's freeform must not reparse the whole slide per shape.
import { describe, expect, it, vi } from 'vitest'
import { createDocument, createShape } from '@gladoffice/artboard/model'

const calls = vi.hoisted(() => ({ n: 0 }))
vi.mock('@gladoffice/pptx-engine', async (original) => {
  const real = await original<typeof import('@gladoffice/pptx-engine')>()
  // the engine calls that serialise and reparse a whole slide
  const counted = <F extends (...a: never[]) => unknown>(f: F) =>
    ((...a: Parameters<F>) => {
      calls.n++
      return f(...a)
    }) as unknown as F
  return {
    ...real,
    groupElements: counted(real.groupElements),
    appendRawElements: counted(real.appendRawElements),
    materializeSlide: counted(real.materializeSlide),
  }
})
const { exportPptx } = await import('../src/index')

async function reparses(shapes: number): Promise<number> {
  const doc = createDocument({ width: 1920, height: 1080, name: 'Many' })
  for (let i = 0; i < shapes; i++)
    doc.pages[0]!.elements.push(
      createShape({
        id: `s${i}`,
        x: (i % 10) * 150,
        y: Math.floor(i / 10) * 150,
        width: 100,
        height: 100,
        fill: '#e4572e',
        fillSketch: { style: 'hachure' },
        strokeWidth: 2,
        stroke: '#222222',
        strokeKind: 'hand-drawn',
      }),
    )
  calls.n = 0
  await exportPptx(doc)
  return calls.n
}

describe('hand-drawn fills in PowerPoint, many on a slide', () => {
  it('a slide of sketch-filled shapes is reparsed as often for 40 shapes as for 4', async () => {
    const few = await reparses(4)
    const many = await reparses(40)
    expect(many).toBe(few)
  })
})
