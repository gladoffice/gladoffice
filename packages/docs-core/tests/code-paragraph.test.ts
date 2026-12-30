// SPDX-License-Identifier: Apache-2.0
// docs/spec/docs-built-in-styles.md, Code paragraphs
import { expect, it } from 'vitest'
import { blocksToHtml } from '../src/ai/protocol'
import { CODE_BLOCK_PRESET, isCodeParagraph } from '../src/code-paragraph'

const named = (name: string) => new Map([['c1', { name }]])
const line = (value: string, attrs: object, marks?: object[]) => ({
  type: 'docParagraph',
  attrs: attrs as Record<string, unknown>,
  content: value ? [{ type: 'text', text: value, ...(marks && { marks }) }] : [],
})
const html = (content: object[], name = 'HTML Preformatted') =>
  blocksToHtml(content as never, {
    inlineImage: () => '<img>',
    block: () => '',
    styles: named(name),
  })
const { shadingFill, borders, font } = CODE_BLOCK_PRESET
const mono = [{ type: 'docTextStyle', attrs: { fontAscii: font } }]

it('a code paragraph is known by its style name or by the look the assistant gives it', () => {
  const styled = (styleId: string) => line('a', { styleId })
  expect(isCodeParagraph(line('a', { shadingFill, borders }, mono) as never)).toBe(true)
  expect(isCodeParagraph(line('a', { shadingFill }, mono) as never)).toBe(false)
  // the id Markdown is written with, in a document read without its styles
  expect(isCodeParagraph(styled('HTMLPreformatted') as never)).toBe(true)
  for (const name of [
    'HTML Preformatted',
    'Source Code',
    'Code',
    'CodeBlock',
    'code text',
    'Preformatted Text',
    'macro',
  ])
    expect(isCodeParagraph(styled('c1') as never, named(name)), name).toBe(true)
  for (const name of ['Unit Code', 'Table Source', 'Plain Text', 'Code of Conduct', 'Normal'])
    expect(isCodeParagraph(styled('c1') as never, named(name)), name).toBe(false)
})

it('a grey box in the font of the text, and a picture or formula among code, are no code', () => {
  const box = line('Important: ', { shadingFill, borders }, [{ type: 'bold' }])
  box.content.push({ type: 'text', text: 'x', marks: mono })
  expect(html([box])).toBe('<p><strong>Important: </strong>x</p>')
  for (const [type, written] of [
    ['docInlineImage', '<img>'],
    ['docInlineMath', '<formula>x</formula>'],
  ]) {
    const code = line('a ', { styleId: 'c1' })
    code.content.push({ type, attrs: { text: 'x' } } as never)
    expect(html([code])).toBe(`<p>a ${written}</p>`)
  }
})

it('the lines of a code style are one block, with their indentation', () => {
  const lines = ['def f():', '    if x < 1:', '', '        return 2']
  const code = lines.map((each) => line(each, { styleId: 'c1' }))
  expect(html([...code, line('After', {})], 'Source Code')).toBe(
    '<pre>def f():\n    if x &lt; 1:\n\n        return 2</pre>\n<p>After</p>',
  )
  // the assistant writes a whole block as one paragraph
  const whole = line('a', { shadingFill, borders }, mono)
  expect(html([whole, whole])).toBe('<pre>a</pre>\n<pre>a</pre>')
})
