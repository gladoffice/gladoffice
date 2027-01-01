// SPDX-License-Identifier: Apache-2.0
import type { JSONContent } from '@tiptap/core'
import { expect, it } from 'vitest'
import { readRichText, SOURCE, writeRichText } from '../src/rich-text'

const FILE = `Intro with **bold** and __strong__.

<div class="card">

* one
* two <br> more

A note[^1] here.

{{< youtube abc >}}

| a | b |
|---|:-:|
| 1 | 2 |

> [!TIP]
> Save often.

[^1]: The note.

![Pic](/assets/a.png)

[ref]: https://example.com
See [this][ref].
`
const edited = async (text: string, edit: (blocks: JSONContent[]) => void) => {
  const read = await readRichText(text)
  const document = structuredClone(read.document)
  edit(document.content!)
  return writeRichText(document, read)
}
const paragraph = (text: string): JSONContent => ({
  type: 'paragraph',
  content: [{ type: 'text', text }],
})

it('a text that was not changed is the same bytes', async () => {
  for (const text of [
    FILE,
    FILE.replace(/\n/g, '\r\n'),
    '',
    '\n\n',
    '[a]: b\n',
    '- a <br>\n---\n',
    'a\tb\n\n\n\nc',
  ])
    expect(await edited(text, () => {})).toBe(text)
})

it('what the editor cannot show is a block of its source', async () => {
  const { document } = await readRichText(FILE)
  const sources = document
    .content!.filter(({ type }) => type === SOURCE)
    .map(({ attrs }) => attrs!.text)
  expect(sources).toEqual([
    '<div class="card">',
    '* one\n* two <br> more',
    'A note[^1] here.',
    '{{< youtube abc >}}',
    '> [!TIP]\n> Save often.',
    '[^1]: The note.',
  ])
})

it('a changed paragraph changes its own lines alone', async () => {
  const out = await edited(FILE, (blocks) => {
    blocks[0]!.content![0]!.text = 'Start with '
  })
  expect(out).toBe(
    FILE.replace('Intro with **bold** and __strong__', 'Start with **bold** and **strong**'),
  )
})

it('a source block is edited, moved, added and deleted like any other', async () => {
  const text = 'a\n\n<b>x</b>\n\nc\n'
  expect(await edited(text, (blocks) => (blocks[1]!.attrs = { text: '<i>$& $1</i>' }))).toBe(
    'a\n\n<i>$& $1</i>\n\nc\n',
  )
  expect(await edited(text, (blocks) => blocks.reverse())).toBe('c\n\n<b>x</b>\n\na\n')
  expect(await edited(text, (blocks) => blocks.splice(1, 1))).toBe('a\n\nc\n')
  expect(
    await edited(text, (blocks) => blocks.push({ type: SOURCE, attrs: { text: '<hr>' } })),
  ).toBe(`${text}\n<hr>\n`)
})

it('a block with a brace outside of code is a source', async () => {
  const kind = async (text: string) => (await readRichText(text)).document.content![0]!.type
  for (const text of [
    'In stock {qty > 0}.\n',
    'Hi {format({user: {id: 1}}, user_name)}.\n',
    '{[1].map((n) => n)} here\n',
    '- one\n- two {user_name}\n',
    '| a |\n| - |\n| {x} |\n',
    '## Title {#my_id}\n',
    'Text\n{: .lead}\n',
    // written again it would be an expression
    'Not one: \\{a}.\n',
    'No code: \\`{a_b}\\`.\n',
  ])
    expect(await kind(text), text).toBe(SOURCE)
  for (const text of ['Write `{user_name}` here.\n', 'A ``{a ` b}`` too.\n'])
    expect(await kind(text), text).toBe('paragraph')
  expect(await kind('- Write `{a}`\n\n  ```js\n  f({ a })\n  ```\n')).toBe('bulletList')
})

it('a text that is one source ends as it did', async () => {
  const text = 'By {user_name}.  \n\nNext.\n'
  for (const end of ['', '\n', '\n\n'])
    expect(
      await edited(text.trimEnd() + end, (blocks) => {
        const attrs = blocks[0]!.attrs!
        attrs.text = attrs.text.replace('By', 'From')
      }),
    ).toBe(text.trimEnd().replace('By', 'From') + end)
})

it('a source inside of another block is refused, never written as an empty text', async () => {
  const wrap = (blocks: JSONContent[]) =>
    blocks.splice(0, 2, { type: 'blockquote', content: [...blocks.slice(0, 2)] })
  await expect(edited('a\n\n<b>x</b>\n\nc\n', wrap)).rejects.toThrow('no Markdown')
})

it('an empty text gets its first paragraph', async () => {
  expect(await edited('', (blocks) => blocks.splice(0, 1, paragraph('Hi *there*')))).toBe(
    'Hi \\*there\\*\n',
  )
})

it('a source without a blank line beside it takes its neighbours alone', async () => {
  const kinds = async (text: string) =>
    (await readRichText(text)).document.content!.map(({ type, attrs }) =>
      type === SOURCE ? attrs!.text : type,
    )
  expect(await kinds('Intro\n\n<!-- more -->\nText after\n\nEnd\n')).toEqual([
    'paragraph',
    '<!-- more -->\nText after',
    'paragraph',
  ])
  expect(await kinds('# H\n<!-- c -->\nText\n\nEnd\n')).toEqual([
    '# H\n<!-- c -->\nText',
    'paragraph',
  ])
  expect(await kinds('a\n\n- b\n<div>\n\nText\n> [!NOTE]\n> c\n')).toEqual([
    'paragraph',
    '- b\n<div>',
    'Text\n> [!NOTE]\n> c',
  ])
  expect(await kinds('a $$x_{i}$$ b\n\nA [[Page]]\n\nEnd\n')).toEqual([
    'a $$x_{i}$$ b',
    'A [[Page]]',
    'paragraph',
  ])
})
