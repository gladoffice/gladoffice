// SPDX-License-Identifier: Apache-2.0
// Commands of the visual editor on articles with every kind of block (docs/spec/site-content.md, 1 and 4).
import type { Editor } from '@tiptap/core'
import { readRichText, SOURCE, writeRichText } from '@gladoffice/site-content/rich-text'
import { expect, it } from 'vitest'
import { fc } from '../../../../tools/testing/properties'
import { mountVisual } from '../../src/content/visual'

/** written as no writer of ours would, so that a block written anew shows */
const BLOCKS = {
  paragraph: 'Zwei  *kept* __strong__.',
  heading: '## A *b* ##',
  list: '* a\n* b',
  'loose list': '+   a\n\n+   b',
  'numbered list': '1) a\n1) b',
  'task list': '* [ ] a\n* [X] b',
  quote: '>q  *r*\n>s',
  code: '~~~js\nx\n~~~',
  source: '<aside>Mine</aside>',
  note: 'A note[^1] here.',
  picture: '![x](/assets/a.png  "T")',
  'linked picture': '[![x](/assets/a.png)](<https://e.example>)',
  'picture in a line': 'A ![x](/assets/a.png) b',
  'picture in a list': '* ![x](/assets/a.png)\n* b',
  'picture in a task': '* [ ] ![x](/assets/a.png)',
  'picture in a quote': '> ![x](/assets/a.png)',
  'picture in a table': '|a|b|\n|-|-|\n|![x](/assets/a.png)|2|',
  table: '|a|b|\n|-|:-:|\n|1|2|',
  rule: '* * *',
  'line break': 'a  \nb',
  formula: '$$\nx\n$$',
  reference: '[a][B]\n\n[B]:   https://e.example',
}
type Kind = keyof typeof BLOCKS

const COMMANDS: Record<string, (editor: Editor) => unknown> = {
  typing: (editor) => editor.commands.insertContentAt(1, 'Late '),
  deleting: (editor) => editor.commands.deleteRange({ from: 1, to: 2 }),
  Enter: (editor) => editor.commands.splitBlock(),
  heading: (editor) => editor.commands.setHeading({ level: 2 }),
  bold: (editor) => editor.commands.toggleBold(),
  link: (editor) => editor.commands.setLink({ href: 'https://a.example' }),
  bullets: (editor) => editor.commands.toggleBulletList(),
  numbers: (editor) => editor.commands.toggleOrderedList(),
  quote: (editor) => editor.commands.toggleBlockquote(),
  code: (editor) => editor.commands.toggleCodeBlock(),
  table: (editor) => editor.commands.insertTable({ rows: 2, cols: 2 }),
  picture: (editor) => editor.commands.setImage({ src: '/assets/b.png' }),
}
const command = fc.constantFrom(...Object.keys(COMMANDS))
const kinds = fc.shuffledSubarray(Object.keys(BLOCKS) as Kind[], { minLength: 1 })
const bodyOf = (chosen: Kind[]) => `${chosen.map((kind) => BLOCKS[kind]).join('\n\n')}\n`

async function edited(text: string, act: (editor: Editor) => void): Promise<string> {
  const read = await readRichText(text)
  const editor = await mountVisual({
    element: document.createElement('div'),
    document: read.document,
    attributes: {},
    source: { type: SOURCE, label: '' },
    picture: async () => '',
    onchange() {},
  })
  try {
    editor.state.doc.check()
    act(editor)
    editor.state.doc.check()
    return await writeRichText(editor.getJSON(), read)
  } finally {
    editor.destroy()
  }
}

it('an edit of the first paragraph leaves every other block as the file has it', async () => {
  for (const kind of Object.keys(BLOCKS) as Kind[])
    expect(await edited(bodyOf([kind]), () => {}), kind).toBe(bodyOf([kind]))
  await fc.assert(
    fc.asyncProperty(kinds, command, async (chosen, name) => {
      // a list or quote joins one beside it, but for the paragraph between them
      const rest = `\n\nThen  __this__.\n\n${bodyOf(chosen)}`
      const out = await edited(`One.${rest}`, (editor) => {
        editor.commands.setTextSelection({ from: 2, to: 4 })
        COMMANDS[name]!(editor)
      })
      expect(out.slice(-rest.length)).toBe(rest)
      expect(out).not.toBe(`One.${rest}`)
    }),
  )
})

it('a command over any blocks gives a document that can be written, with its sources', async () => {
  await fc.assert(
    fc.asyncProperty(
      kinds,
      fc.array(command, { minLength: 1, maxLength: 3 }),
      fc.nat(),
      async (chosen, names, start) => {
        const out = await edited(`One.\n\n${bodyOf(['source', ...chosen])}`, (editor) => {
          for (const name of names) {
            const from = start % 5 ? 1 : 0
            if (from) editor.commands.setTextSelection({ from, to: editor.state.doc.content.size })
            else editor.commands.selectAll()
            if (!/typing|deleting|Enter|picture|table/.test(name)) COMMANDS[name]!(editor)
          }
        })
        expect(out).toContain('ne.')
        expect(out).toContain(BLOCKS.source)
      },
    ),
  )
})
