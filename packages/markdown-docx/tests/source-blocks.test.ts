// SPDX-License-Identifier: Apache-2.0
import type { JSONContent } from '@tiptap/core'
import { marked } from 'marked'
import { describe, expect, it } from 'vitest'
import { htmlToMarkdown, serializeMarkdown, withSource, type SourceBlock } from '../src/index'
import { withEditor, writtenMarkdown } from '../src/editor'
import { runMarkupJob, type MarkdownRead } from '../src/markup-jobs'

const read = async (markdown: string) => {
  const { source, ...document } = (await runMarkupJob({ op: 'tiptap', markdown })) as MarkdownRead
  return withSource(document, source!)
}
/** `markdown` with `edit` on its document, saved */
async function edited(markdown: string, edit: (blocks: JSONContent[]) => void): Promise<string> {
  const was = await read(markdown)
  const document = JSON.parse(JSON.stringify(was)) as JSONContent
  edit(document.content!)
  return serializeMarkdown(document, was)
}
const paragraph = (text: string): JSONContent => ({
  type: 'paragraph',
  content: [{ type: 'text', text }],
})
it('neighbouring numbered lists of an HTML page stay lists of their own', async () => {
  const markdown = await htmlToMarkdown(
    '<ol start="5"><li>a</li></ol><ol start="7"><li>b</li></ol><ol start="9"><li>c</li></ol>',
  )
  expect(markdown.trim()).toBe('5. a\n\n7) b\n\n9. c')
})

/** the first text that has `word`, with `by` in its place */
function change(blocks: JSONContent[], word: string, by: string): boolean {
  return blocks.some((node) => {
    if (!node.text?.includes(word)) return change(node.content ?? [], word, by)
    node.text = node.text.replace(word, by)
    return true
  })
}

/** every block written another way than a save writes it */
const FILE = `Title of _it_
===

A __bold__ line [with][ref] &copy;
  wrapped.  \nForced.
* one
* two *words*
    + deep
    + deeper

      more
* three



3) three
3) three again

- [X] done
-   [ ] open

[ref]: https://x.y/a_b  "T"
> quoted
lazy
>
> - in

| a | b
|:--|--:
| *c* | d
| e | f |

~~~js title="x"
let a
\`\`\`
~~~

    indented

***
Last \\* one`

describe('the source text of blocks', () => {
  it('a document that was not changed is written as the file has it', async () => {
    for (const markdown of [
      FILE,
      `\n\n${FILE}\n\n\n`,
      '[//]: # (a)\nb\n\n[//]: # (c)',
      '- a\n\n[x]: y\n',
      '[x]: y\n\n# [x]\n\n',
    ])
      expect(await edited(markdown, () => {})).toBe(markdown)
  })

  it('the texts of the blocks join up to the file, whatever marked takes for its own', async () => {
    for (const quote of [
      '> - point\nwrapped by hand\n> - second',
      '> - a\nlazy\n> - b\nlazy\n> - c\nlazy\n> - d',
      '> Ann wrote:\n>\n> > can we meet\non Tuesday?\n> yes',
      'a\n\n[//]: # (one)\n[//]: # (two)\nb\n\n[//]: # (three)',
    ]) {
      const file = `Intro\n\n${quote}\n\nMiddle\n`
      expect(await edited(file, (blocks) => change(blocks, 'Intro', 'Intros'))).toBe(
        file.replace('Intro', 'Intros'),
      )
    }
    let seed = 7
    const next = (n: number) => (seed = (seed * 48271) % 2147483647) % n
    const lines =
      '> - a|> b|lazy|- c|  - d|  > e|> > f|> 1. g||||x \\| y|--\\|--|a \\| b|    i|\t- t|```|> ```|# h|>|- > q|[r]: x|***|$$|- [ ] k|-|e  '
        .split(/(?<!\\)\|/)
        .map((line) => line.replace(/\\/g, ''))
    for (let i = 0; i < 500; i++) {
      const file = Array.from({ length: 3 + next(8) }, () => lines[next(lines.length)]).join('\n')
      const job = (await runMarkupJob({ op: 'tiptap', markdown: file })) as MarkdownRead | null
      const blocks = job?.source?.content ?? []
      const joined = blocks.map(({ lead = '', raw, gap }) => `${lead}${raw}${gap}`).join('')
      if (job) expect(joined, file).toBe(file)
    }
  }, 60_000)

  it('one changed word changes its line only', async () => {
    for (const [word, line, changed] of [
      ['one', '* one', '* ONE'],
      ['deep', '    + deep', '    + DEEP'],
      ['more', '      more', '      MORE'],
      ['again', '3) three again', '3) three AGAIN'],
      ['open', '-   [ ] open', '-   [ ] OPEN'],
      ['d', '| *c* | d', '| *c* | D |'],
      ['let', 'let a', 'LET a'],
      ['Last', 'Last \\* one', 'LAST \\* one'],
    ] as const) {
      const saved = await edited(FILE, (blocks) => {
        const at = blocks.findIndex(({ type }) => type === (word === 'd' ? 'table' : ''))
        change(blocks.slice(Math.max(at, word === 'one' ? 2 : 0)), word, word.toUpperCase())
      })
      const lines = saved.split('\n').map((text) => text.replace(/ +(?=\|)/g, ' '))
      expect(lines.join('\n'), word).toBe(FILE.replace(`\n${line}`, `\n${changed}`))
    }
  })

  it('a block keeps its source where it goes, and a new one stands between blank lines', async () => {
    const file = '# A\ntext\n* a\n* b\n\n__c__ [r]\n\n[r]: https://r.example\n'
    // moved to the front
    expect(await edited(file, (blocks) => blocks.unshift(blocks.pop()!))).toBe(
      '__c__ [r]\n\n# A\ntext\n* a\n* b\n\n[r]: https://r.example\n',
    )
    // copied, inserted, deleted
    expect(await edited(file, (blocks) => blocks.push(blocks[3]!))).toBe(
      '# A\ntext\n* a\n* b\n\n__c__ [r]\n\n__c__ [r]\n\n[r]: https://r.example\n',
    )
    expect(await edited(file, (blocks) => blocks.splice(1, 0, paragraph('new')))).toBe(
      file.replace('# A\n', '# A\n\nnew\n\n'),
    )
    expect(await edited(file, (blocks) => blocks.splice(1, 2))).toBe(
      '# A\n\n__c__ [r]\n\n[r]: https://r.example\n',
    )
    // a definition goes with the last link to it
    expect(await edited(file, (blocks) => blocks.pop())).toBe('# A\ntext\n* a\n* b\n')
    // under a list, an indent would belong to its last item: the file is written whole
    expect(
      await edited('  a\n\n- b\n\nc\n\n    d\n', (b) =>
        b.push(...b.splice(0, 1), b.splice(1, 1)[0]!),
      ),
    ).toBe('- b\n\n```\nd\n```\n\n&#32; a\n\nc\n')
  })

  it('every attribute and mark a file can show is saved when it changes', async () => {
    const file =
      '# h\n\nplain **b** *i* ~~s~~ `c` [l](https://a.b "t") $x$ ![p](q.png "r")\n\n$$\ny\n$$\n\n' +
      '```js\nz\n```\n\n3. n\n\n- [ ] k\n\n| a |\n|---|\n| **e** |\n'
    const was = await read(file)
    const values: Record<string, unknown> = {
      level: 3,
      href: 'https://new.example',
      title: 'new',
      latex: 'new',
      src: 'new.png',
      alt: 'new',
      language: 'new',
      start: 7,
      checked: true,
      align: 'right',
    }
    const seen = new Set<string>()
    const visit = async (at: (root: JSONContent) => JSONContent): Promise<void> => {
      const change = async (name: string, to: (node: JSONContent) => void) => {
        seen.add(name)
        const document = JSON.parse(JSON.stringify(was)) as JSONContent
        to(at(document))
        const saved = await serializeMarkdown(document, was)
        expect(saved === file, name).toBe(false)
        const again = await serializeMarkdown(await read(saved))
        expect(again, name).toBe(await serializeMarkdown(document))
      }
      const node = at(was)
      for (const name of Object.keys(node.attrs ?? {}))
        if (name in values)
          await change(`${node.type}.${name}`, (each) => (each.attrs![name] = values[name]))
      for (const [i, mark] of (node.marks ?? []).entries()) {
        await change(mark.type, (each) => each.marks!.splice(i, 1))
        for (const name of ['href', 'title'])
          if (mark.attrs && name in mark.attrs)
            await change(`link.${name}`, (each) => (each.marks![i]!.attrs![name] = values[name]))
      }
      for (const i of (node.content ?? []).keys()) await visit((root) => at(root).content![i]!)
    }
    await visit((root) => root)
    expect([...seen].sort()).toEqual(
      [
        ...['blockMath.latex', 'bold', 'code', 'codeBlock.language', 'heading.level', 'image.alt'],
        ...['image.src', 'image.title', 'inlineMath.latex', 'italic', 'link', 'link.href'],
        ...['link.title', 'orderedList.start', 'strike', 'tableCell.align', 'tableHeader.align'],
        'taskItem.checked',
      ].sort(),
    )
  })

  it('a definition stays where it is, and goes only with the last link to it', async () => {
    const file = 'A\n\n[//]: # (one)\n\nB [r]\n\n[r]: x\n[//]: # (two)\n\nC\n'
    const added = (at: number) => edited(file, (blocks) => blocks.splice(at, 0, paragraph('new')))
    expect(await added(0)).toBe(`new\n\n${file}`)
    expect(await added(1)).toBe(file.replace('B', 'new\n\nB'))
    expect(await added(2)).toBe(file.replace('C', 'new\n\nC'))
    expect(await added(3)).toBe(`${file}\nnew\n`)
    expect(await edited(file, (blocks) => blocks.shift())).toBe(file.slice(3))
    expect(await edited(file, (blocks) => blocks.pop())).toBe(file.slice(0, -3))
    expect(await edited('a [r]\n\nb\n\n[r]: x\n', (blocks) => blocks.shift())).toBe('b\n\n[r]: x\n')
    expect(await edited('b\n\na [r]\n\n[r]: x\n', (blocks) => blocks.pop())).toBe('b\n')
  })

  it('a definition of several lines is kept with all of them where its place is gone', async () => {
    for (const definition of [
      '[//]: # (first line\nsecond line)',
      '[u]:\n  docs/a.md',
      '[u]: http://u.u\n"Title"',
    ]) {
      const around = `A\n\nB\n\n${definition}\n\nC\n\nD\n`
      expect(await edited(around, (blocks) => blocks.splice(0, 3)), definition).toBe(
        `D\n\n${definition}\n`,
      )
      // an item emptied right under a line: no source proves right
      const list = `Items:\n- aa\n- __b__\n\n${definition}\n\nC\n`
      expect(await edited(list, (b) => (b[1]!.content![0]!.content![0]!.content = []))).toBe(
        `Items:\n\n-\n- **b**\n\nC\n\n${definition}\n`,
      )
    }
  })

  it('a definition whose line also stands in a code block is kept', async () => {
    const file = 'Items:\n- aa\n- b\n\n```\n[//]: # (note)\n```\n\n[//]: # (note)\n\nC\n'
    expect(await edited(file, (b) => (b[1]!.content![0]!.content![0]!.content = []))).toBe(
      'Items:\n\n-\n- b\n\n```\n[//]: # (note)\n```\n\nC\n\n[//]: # (note)\n',
    )
  })

  it('the note marks of a Word document are written, in code too', async () => {
    const text = (text: string) => ({ type: 'text', text })
    const mark = (label: string) => ({ type: 'noteRef', attrs: { label } })
    const content = [
      { type: 'paragraph', content: [text('a'), mark('1')] },
      { type: 'codeBlock', content: [mark('2'), text('b\n'), mark('i'), text('c')] },
    ]
    expect(await serializeMarkdown({ type: 'doc', content })).toBe(
      'a[^1]\n\n```\n[^2]b\n[^i]c\n```',
    )
  })

  it('tabs stay in the items and code that did not change', async () => {
    const file = '- __a__\n\t- b\n-\t__e__\n\n\tf\n\n1. __g__\n\t- h\n'
    expect(await edited(file, (blocks) => change(blocks, 'f', 'X'))).toBe(
      '- __a__\n\t- b\n- __e__\n\n  X\n\n1. __g__\n\t- h\n',
    )
    const code = '```yaml\nx:\n\tone: 1\n\ttwo: 2\n```\n'
    expect(await edited(code, (blocks) => change(blocks, '\tone', '    one'))).toBe(
      code.replace('\tone', '    one'),
    )
  })

  it('a list that marked reads into the quote before it is not joined to its text', async () => {
    const list = '1. Do a\n> Note: careful\n2. Do b\n'
    expect(await edited(list, (blocks) => change(blocks, 'careful', 'be careful'))).toBe(
      '1. Do a\n> Note: be careful\n>\n> 2. Do b\n',
    )
    const quote = '> quoted\n2. item\n3. item b\n'
    expect(await edited(quote, (blocks) => change(blocks, 'quoted', 'Xquoted'))).toBe(
      '> Xquoted\n>\n> 2. item\n> 3. item b\n',
    )
  })

  it('where no source proves right the file is written whole, with its definitions once', async () => {
    const was = await read('__A__\n\n[//]: # (one)\n\nB [r]\n\n[//]: # (two)\n[r]: x\n')
    const document = JSON.parse(JSON.stringify(was)) as JSONContent
    change(document.content!, 'B', 'C')
    was.content![0]!.raw = '__A'
    expect(await serializeMarkdown(document, was)).toBe(
      '**A**\n\nC [r](x)\n\n[//]: # (one)\n[//]: # (two)\n[r]: x\n',
    )
  })

  it('a list or quote split by a paragraph keeps the source of both halves', async () => {
    const split = (blocks: JSONContent[]) => {
      const [first] = blocks
      const rest = { ...first, content: first!.content!.splice(1) }
      blocks.splice(1, 0, paragraph('new'), rest)
    }
    expect(await edited('*   __a__\n*   __b__\n*   c\n\nend\n', split)).toBe(
      '*   __a__\n\nnew\n\n*   __b__\n*   c\n\nend\n',
    )
    expect(await edited('>__a__\n>\n>__b__\n\nend\n', split)).toBe(
      '> __a__\n\nnew\n\n> __b__\n\nend\n',
    )
    // an empty one came from none
    const empty = { type: 'blockquote', content: [] }
    expect(await edited('a\n', (blocks) => blocks.unshift(empty))).toBe('>\n\na\n')
  })

  it('the items of a numbered list keep counting', async () => {
    const item = (text: string) => ({ type: 'listItem', content: [paragraph(text)] })
    const insert = (blocks: JSONContent[]) => blocks[0]!.content!.splice(1, 0, item('new'))
    expect(await edited('8. a\n9. b\n   more\n\n   - in\n', insert)).toBe(
      '8. a\n9. new\n10. b\n    more\n\n    - in\n',
    )
    expect(await edited('1. a\n1. b\n', insert)).toBe('1. a\n1. new\n1. b\n')
    expect(await edited('0. a\n1. b\n', insert)).toBe('0. a\n1. new\n2. b\n')
  })

  it('any edits of a file read back as what was edited, wherever its cuts are', async () => {
    let seed = 20261224
    const next = (n: number) => (seed = (seed * 48271) % 2147483647) % n
    const texts = ['new', '- x', '1. y', '[ ] z', '    w', '===', '| p |', '[ref]', 'a\nb', '```']
    const made = (): JSONContent => {
      const text = paragraph(texts[next(texts.length)]!)
      const kind = next(6)
      if (kind === 1)
        return { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'h' }] }
      if (kind === 2)
        return { type: 'bulletList', content: [{ type: 'listItem', content: [text] }] }
      if (kind === 3) return { type: 'codeBlock', content: text.content }
      if (kind === 4) return { type: 'blockquote', content: [text] }
      return text
    }
    const containers = /^(?:doc|bulletList|orderedList|taskList|listItem|taskItem|blockquote)$/
    function edit(node: JSONContent): void {
      const content = node.content!
      const at = next(content.length)
      const child = content[at]!
      if (next(3) && containers.test(child.type!)) return edit(child)
      const action = next(6)
      // an item starts with its text
      const fixed = /Item$/.test(node.type!) && at === 0
      const own = /List$/.test(node.type!) ? JSON.parse(JSON.stringify(child)) : made()
      if (action === 0) content.splice(at + 1, 0, own)
      else if (action === 1 && content.length > 1 && !fixed) content.splice(at, 1)
      else if (action === 2 && !fixed) {
        const [moved] = content.splice(at, 1)
        content.splice(fixed ? at : content.length && 1 + next(content.length), 0, moved!)
      } else if (action === 3 && child.type === 'paragraph')
        child.content = paragraph(texts[next(texts.length)]!).content
      else if (action === 4 && child.type === 'paragraph') child.content = []
      else change([child], 'e', 'E')
    }
    // what a reader sees: neighbouring lists are one, and empty lines are nothing
    const shape = (node: JSONContent): unknown => {
      const parts: unknown[][] = []
      for (const child of node.content ?? []) {
        if (child.type === 'paragraph' && !child.content?.length) continue
        if (child.type === 'text') {
          const marks = JSON.stringify(child.marks?.map((mark) => mark.type).sort() ?? [])
          if (parts.at(-1)?.[0] === marks) parts.at(-1)![1] += child.text!
          else parts.push([marks, child.text])
          continue
        }
        const { level, checked, latex } = child.attrs ?? {}
        const own = [child.type, level, checked, latex, shape(child) as unknown[]]
        const last = parts.at(-1)
        if (/List$/.test(child.type!) && last?.[0] === child.type)
          (last![4] as unknown[]).push(...(own[4] as unknown[]))
        else parts.push(own)
      }
      return parts
    }
    const kept = ['[//]: # (kept\nby hand)', '[u]:\nhttp://u.u\n"T"', '[//]: # (kept too)']
    const files = [
      FILE,
      'a\n- b\n- c\n# d\ne\n> f\n\n1. g\n\n   h\n\n       i\n2. j\n\nk [ref]\n\n[ref]: l',
      `# a\n\n${kept[0]}\n\n* __b__\n* c\n\n  > d\n  > e\n\n${kept[1]}\n${kept[2]}\n\nf\n\n` +
        `\`\`\`\n${kept[2]}\n\`\`\`\n\ng\n`,
    ]
    const inputs = await Promise.all(files.map(read))
    // one cut between two blocks a few letters too early
    function move({ content = [] }: SourceBlock): void {
      const at = next(content.length)
      const [block, after] = [content[at], content[at + 1]]
      if (block?.content?.[0]?.raw !== undefined && (!after || next(2))) return move(block)
      if (!after) return
      const text = block!.raw! + block!.gap!
      const to = Math.max(text.length - 1 - next(4), 0)
      block!.raw = text.slice(0, to)
      block!.gap = ''
      after.raw = text.slice(to) + after.raw
    }
    const saves: [SourceBlock, string][] = []
    for (let i = 0; i < 600; i++) {
      const was = JSON.parse(JSON.stringify(inputs[i % files.length])) as SourceBlock
      const document = JSON.parse(JSON.stringify(was)) as JSONContent
      for (let edits = 1 + next(4); edits > 0; edits--) edit(document)
      if (i % 2) move(was)
      await withEditor(document, 'html', (editor) => {
        const saved = writtenMarkdown(editor, was)
        const outside = saved.replace(/^ *(`{3,})[^]*?^ *\1$/gm, '')
        if (i % files.length === 2)
          for (const each of kept) expect(outside.split(each), saved).toHaveLength(2)
        const [again, wanted] = [editor.markdown!.parse(saved), editor.getJSON()]
        expect(shape(again), saved).toEqual(shape(wanted))
        saves.push([wanted, saved])
      })
    }
    // and to another reader too, but for the space between items and lists
    const html = (markdown: string) =>
      (marked.parse(markdown) as string)
        .replace(/<\/?p>|\s+|&nbsp;/g, '')
        .replace(/&copy;/g, '©')
        .replace(/<\/([uo]l)><\1[^>]*>/g, '')
    for (const [document, saved] of saves)
      expect(html(saved), saved).toBe(html(await serializeMarkdown(document)))
  }, 120_000)
})
