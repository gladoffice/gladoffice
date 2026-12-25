// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { groupIntoBlocks } from '../../src/analyze'
import type { Line } from '../../src/ir'

const line = (text: string, x1: number, y1: number, y0: number, fontSize: number, bold = false) => {
  const box = { x0: 62.25, x1, y0, y1 }
  const span = {
    text,
    box,
    fontSize,
    fontFamily: 'Times',
    bold,
    italic: false,
    color: '000000',
    dir: 'ltr' as const,
    script: 'latin' as const,
  }
  return { spans: [span], box, baseline: y0 + fontSize * 0.2, endsWithHyphen: false }
}
const texts = (lines: Line[]) =>
  groupIntoBlocks(lines).map((block) => block.lines.map((l) => l.spans[0]!.text))

// The last page of a contract printed from Chrome: every paragraph is one line.
it('a bold heading does not join the paragraph before it where every gap is as wide', () => {
  const page = [
    line('7. Ending', 115.7, 776.5, 762.1, 13, true),
    line("Either party may end this agreement by giving 30 days' notice.", 383.2, 749.9, 737.7, 11),
    line('8. Signatures', 134.2, 726.2, 711.8, 13, true),
    line('Signed for the Client: ____', 280.9, 700.4, 688.2, 11),
    line('Signed by Marta Kowalski: ____', 307.1, 676.4, 664.2, 11),
  ]
  expect(texts(page)).toEqual(page.map((l) => [l.spans[0]!.text]))
})

it('a line that is bold in the size of its paragraph stays in it', () => {
  const lines = [
    line('The parties agree that this clause, which was discussed at', 383, 700, 688, 11),
    line('length before the signing of this agreement, is essential to', 380, 686, 674, 11, true),
    line('the agreement and stays in force after it ends.', 300, 672, 660, 11),
  ]
  expect(texts(lines)).toHaveLength(1)
})
