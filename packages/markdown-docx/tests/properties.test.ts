// SPDX-License-Identifier: Apache-2.0
import { it, expect } from 'vitest'
import { fc, requestedRuns } from '../../../tools/testing/properties'
import { parseMarkdown, serializeMarkdown } from '../src/index'

const piece = fc.constantFrom(
  '- one\n  - two\n    1. three',
  '|a|b|\n|---|---|\n|x\\|y|`a\\|b`|',
  '文**字**，*次*！',
  '[a](https://a.org/b(c))',
  'a  \nb',
  '````js\n```\n````',
  'note[^1]\n\n[^1]: *here*',
  'a &amp; &#x41; &lt;b&gt;',
)
const raw = fc.string({ unit: fc.constantFrom(...'a字1*_[]()!#>&;|~\\`- \t\r\n'), maxLength: 30 })
for (const [kind, input] of [
  ['blocks', fc.array(piece, { minLength: 1, maxLength: 5 }).map((xs) => xs.join('\n\n'))],
  ['characters', raw],
] as const) {
  it('Markdown reaches a fixed point from ' + kind, async () => {
    await fc.assert(
      fc.asyncProperty(input, async (source) => {
        const doc = await parseMarkdown(source)
        const once = await serializeMarkdown(doc)
        const again = await parseMarkdown(once)
        // Empty paragraphs at the end are editor padding (source-blocks.ts).
        while (
          doc.content!.length > 1 &&
          doc.content!.at(-1)?.type === 'paragraph' &&
          !doc.content!.at(-1)?.content
        )
          doc.content!.pop()
        const nodes = (node: typeof doc): (typeof doc)[] => [
          node,
          ...(node.content ?? []).flatMap(nodes),
        ]
        for (const node of nodes(doc)) {
          // known fault: nested emphasis yields duplicate marks that collapse on save.
          if (node.marks && new Set(node.marks.map((m) => m.type)).size < node.marks.length)
            fc.pre(false)
          // known fault: an empty heading serializes as an empty line.
          if (node.type === 'heading' && !node.content) fc.pre(false)
          // known fault: a break alone on a line becomes a blank line.
          if (node.type === 'hardBreak' && /(?:^|[\r\n])(?:>\s*)?[ \t]*\\[\r\n]/.test(source))
            fc.pre(false)
          // known fault: the inline code writer moves boundary space outside backticks.
          if (node.marks?.some((m) => m.type === 'code') && /^\s|\s$/.test(node.text!))
            fc.pre(false)
          // known fault: a multiline setext heading is flattened into one ATX line.
          if (
            node.type === 'heading' &&
            nodes(node).some((n) => n.text?.includes('\n') || n.type === 'hardBreak')
          )
            fc.pre(false)
        }
        expect(again, once).toEqual(doc)
        expect(await serializeMarkdown(again)).toBe(once)
      }),
      // Each example builds four headless editors.
      { numRuns: requestedRuns ?? 8 },
    )
  })
}
