// SPDX-License-Identifier: Apache-2.0
// A malformed stored attribute never blocks Save: the run's theme-font JSON is
// read like the paragraph JSON attributes, and a value that does not parse is
// dropped (docs/spec/docs-document-runtime.md).
import { expect, it } from 'vitest'
import { pmNodeToGeneratedBlock, type PmNode } from '../src/editor/convert'

it('Docs save ignores malformed theme fonts on a run', () => {
  const para: PmNode = {
    type: 'docParagraph',
    content: [
      {
        type: 'text',
        text: 'run',
        marks: [{ type: 'docTextStyle', attrs: { themeRFonts: '{not json', color: 'FF0000' } }],
      },
    ],
  }
  const block = pmNodeToGeneratedBlock(para)
  expect(block.runs?.[0]?.themeRFonts).toBeUndefined()
  expect(block.runs?.[0]?.color).toBe('FF0000')
})
