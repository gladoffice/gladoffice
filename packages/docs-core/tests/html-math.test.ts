// SPDX-License-Identifier: Apache-2.0
// Formulas of an HTML file (docs/spec/equations.md, 2).
import { expect, it } from 'vitest'
import { parseHtmlFragment } from '../src/ai/protocol'
import { latexParserReady } from '../src/editor/equation'

it('formulas inside a section or another wrapper of an HTML file are equations', async () => {
  await latexParserReady
  const math = '<span data-type="inline-math" data-latex="x^2"></span>'
  for (const tag of ['main', 'section', 'article', 'details', 'figure', 'span']) {
    const nodes = parseHtmlFragment(`<${tag}>So ${math}</${tag}>`, { bullet: null, ordered: null })
    expect(nodes, tag).toMatchObject([
      {
        type: 'docParagraph',
        content: [
          { type: 'text', text: 'So ' },
          { type: 'docInlineMath', attrs: { latex: 'x^2' } },
        ],
      },
    ])
  }
})
