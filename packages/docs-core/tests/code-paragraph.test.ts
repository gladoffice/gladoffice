// SPDX-License-Identifier: Apache-2.0
// docs/spec/docs-built-in-styles.md, Code paragraphs
import { expect, it } from 'vitest'
import { blocksToHtml } from '../src/ai/protocol'
import { CODE_BLOCK_PRESET, isCodeParagraph } from '../src/code-paragraph'

const named = (name: string) => new Map([['c1', { name }]])
const line = (value: string, attrs: object) => ({
  type: 'docParagraph',
  attrs,
  content: value ? [{ type: 'text', text: value }] : [],
})
const html = (content: object[], name = 'HTML Preformatted') =>
  blocksToHtml(content as never, { inlineImage: () => '', block: () => '', styles: named(name) })

it('a code paragraph is known by its style name or by the look the assistant gives it', () => {
  const { shadingFill, borders } = CODE_BLOCK_PRESET
  expect(isCodeParagraph({ shadingFill, borders })).toBe(true)
  expect(isCodeParagraph({ shadingFill })).toBe(false)
  // the id Markdown is written with, in a document read without its styles
  expect(isCodeParagraph({ styleId: 'HTMLPreformatted' })).toBe(true)
  for (const name of [
    'HTML Preformatted',
    'Source Code',
    'Code',
    'CodeBlock',
    'code text',
    'Preformatted Text',
    'macro',
  ])
    expect(isCodeParagraph({ styleId: 'c1' }, named(name)), name).toBe(true)
  for (const name of ['Unit Code', 'Table Source', 'Plain Text', 'Code of Conduct', 'Normal'])
    expect(isCodeParagraph({ styleId: 'c1' }, named(name)), name).toBe(false)
})

it('the lines of a code style are one block, with their indentation', () => {
  const lines = ['def f():', '    if x < 1:', '', '        return 2']
  const code = lines.map((each) => line(each, { styleId: 'c1' }))
  expect(html([...code, line('After', {})], 'Source Code')).toBe(
    '<pre>def f():\n    if x &lt; 1:\n\n        return 2</pre>\n<p>After</p>',
  )
  // the assistant writes a whole block as one paragraph
  const { shadingFill, borders } = CODE_BLOCK_PRESET
  const whole = line('a', { shadingFill, borders })
  expect(html([whole, whole])).toBe('<pre>a</pre>\n<pre>a</pre>')
})
