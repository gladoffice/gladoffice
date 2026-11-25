// SPDX-License-Identifier: Apache-2.0
// Text reads on what it lies on under every colour option (docs/spec/stylepick.md 5.8.1).
import {
  wcagScale,
  type ArtboardDocument,
  type CanvasElement,
  type ShapeElement,
  type TextElement,
} from '@gladoffice/artboard/model'
import { describe, expect, it } from 'vitest'
import { contrast } from '../src/core/color'
import colourItems from '../data/items/colour.json'
import styleColours from '../data/items/style-colours.json'
import type { ColourValues } from '../src/items/colour'
import { applyItems } from '../src/engine/items'
import { optionValues } from '../src/engine/resolve'

const box = { rotation: 0, opacity: 1 }
const text = (
  id: string,
  role: TextElement['role'],
  fontSize: number,
  [x, y]: number[],
  runs = false,
): TextElement =>
  ({
    id,
    type: 'text',
    role,
    x,
    y,
    width: 500,
    height: fontSize * 1.4,
    ...box,
    text: runs ? 'Two loops, one coffee' : 'Ridge runners',
    ...(runs
      ? {
          paragraphs: [
            { runs: [{ text: 'Two loops, ' }, { text: 'one coffee', color: '#cc3300' }] },
          ],
        }
      : {}),
    fontFamily: 'A',
    fontSize,
    fontWeight: 400,
    italic: false,
    underline: false,
    strike: false,
    align: 'left',
    lineHeight: 1.2,
    letterSpacing: 0,
    color: '#fff0d8',
  }) as TextElement

/** every text role at a small and a large size, from `y` down, none on another */
const texts = (at: string, x: number, y: number): TextElement[] => {
  let top = y
  return (
    [
      ['eyebrow', 27.7],
      ['body', 22],
      ['caption', 20],
      ['footer', 18],
      ['stat-label', 20],
      ['date', 26],
      ['subtitle', 34],
      ['stat', 26],
      ['title', 134],
      ['eyebrow', 64],
    ] as const
  ).map(([role, size], i) => {
    const el = text(`${at}-${role}-${i}`, role, size, [x, top])
    top += el.height + 8
    return el
  })
}

/** The Cape Town trail poster's ground with a card on it: what every role lies on. */
const poster = (ground: string): ArtboardDocument =>
  ({
    schema: 6,
    id: 'd',
    name: 'd',
    kind: 'design',
    width: 1296,
    height: 1728,
    pages: [
      {
        id: 'p',
        background: ground,
        elements: [
          ...texts('page', 60, 40),
          text('page-runs', 'body', 22, [60, 720], true),
          {
            id: 'card',
            type: 'shape',
            deco: 'card',
            shapeId: 'rect',
            x: 640,
            y: 0,
            width: 640,
            height: 800,
            ...box,
            fill: '#fbf2e4',
            strokeWidth: 0,
          } as ShapeElement,
          ...texts('card', 680, 40),
          text('card-runs', 'body', 22, [680, 720], true),
        ] as CanvasElement[],
      },
    ],
    createdAt: 0,
    updatedAt: 0,
  }) as unknown as ArtboardDocument

const OPTIONS = [...colourItems, ...styleColours].map((o) => o.id)

describe('text contrast under colour options', () => {
  it("every colour option's text roles read on their grounds", () => {
    const failures: string[] = []
    const scale = wcagScale(poster('#783f32'))
    for (const ground of ['#783f32', '#fbf7f0']) {
      for (const id of OPTIONS) {
        const values = optionValues<ColourValues>('colour', id)!
        const page = applyItems(poster(ground), { colour: { id, values } }).doc.pages[0]!
        const card = page.elements.find((e) => e.id === 'card') as ShapeElement
        for (const el of page.elements) {
          if (el.type !== 'text') continue
          const under = (el.id.startsWith('card') ? card.fill : page.background) as string
          const size = el.fontSize * scale
          const need = size >= 24 || (size >= 18.66 && el.fontWeight >= 700) ? 3 : 4.5
          const inks = [
            el.color,
            ...(el.paragraphs ?? []).flatMap((p) => p.runs.map((r) => r.color ?? '')),
          ]
          for (const ink of inks.filter(Boolean)) {
            const ratio = contrast(ink.slice(0, 7), under.slice(0, 7))
            if (ratio < need - 0.005)
              failures.push(`${id} ${ground} ${el.id}: ${ratio.toFixed(2)} < ${need}`)
          }
        }
      }
    }
    expect(failures.slice(0, 20), `${failures.length} failures`).toEqual([])
  })
})
