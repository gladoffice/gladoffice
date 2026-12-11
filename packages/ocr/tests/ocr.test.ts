// SPDX-License-Identifier: Apache-2.0
import { expect, it, vi } from 'vitest'
import { recognizeBestOrientation, wordsOf, type OcrRotation } from '../src/index'

const word = (text: string, confidence: number, x0 = 0) => ({
  text,
  confidence,
  bbox: { x0, y0: 0, x1: x0 + 10, y1: 10 },
})
const result = (...lines: ReturnType<typeof word>[][]) => ({
  data: { blocks: [{ paragraphs: [{ lines: lines.map((words) => ({ words })) }] }] },
})

it('words carry their block and line', () => {
  const words = wordsOf({
    blocks: [
      {
        paragraphs: [
          {
            lines: [
              { words: [word('Hello', 90), word(' ', 90), word('world', 80, 20)] },
              { words: [word('Two', 70)] },
            ],
          },
        ],
      },
      { paragraphs: [{ lines: [{ words: [word('Next', 60)] }] }] },
    ],
  })
  expect(words.map((w) => [w.text, w.block, w.line])).toEqual([
    ['Hello', 0, 0],
    ['world', 0, 0],
    ['Two', 0, 1],
    ['Next', 1, 2],
  ])
  expect(words[1]).toMatchObject({ x0: 20, x1: 30, confidence: 80 })
})

it('the best orientation keeps the most confident pass', async () => {
  // upright reads poorly, a quarter turn reads well
  const byTurn: Record<OcrRotation, ReturnType<typeof result>> = {
    0: result([word('xx', 20)]),
    1: result([
      word('alpha', 95),
      word('beta', 95),
      word('gamma', 95),
      word('delta', 95),
      word('omega', 95),
    ]),
    2: result([word('ab', 40)]),
    3: result([word('cd', 50)]),
  }
  const turns: OcrRotation[] = []
  let turn: OcrRotation = 0
  const worker = { recognize: vi.fn(async () => byTurn[turn]) }
  const render = async (rotation: OcrRotation) => {
    turns.push((turn = rotation))
    return { png: new Uint8Array(), width: rotation % 2 ? 20 : 10, height: rotation % 2 ? 10 : 20 }
  }
  const best = await recognizeBestOrientation(worker as never, render)
  expect(best.rotation).toBe(1)
  expect(best.width).toBe(20)
  expect(best.words).toHaveLength(5)
  // a pass that reads well enough stops the search
  expect(turns).toEqual([0, 1])
  // without detection only the image as it stands is read
  turns.length = 0
  expect((await recognizeBestOrientation(worker as never, render, false)).rotation).toBe(0)
  expect(turns).toEqual([0])
})
