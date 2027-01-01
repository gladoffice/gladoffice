// SPDX-License-Identifier: Apache-2.0
import { unzipSync, strFromU8 } from 'fflate'
import { Lexer, marked } from 'marked'
import type { JSONContent } from '@tiptap/core'
import { describe, expect, it, vi } from 'vitest'
import {
  htmlToMarkdown,
  markdownToDocx,
  markdownToHtml,
  parseMarkdown,
  serializeMarkdown,
} from '../src/index'
import { withEditor } from '../src/editor'
import { addressesIn } from '../src/markdown-address'

const documentXml = (bytes: Uint8Array) => strFromU8(unzipSync(bytes)['word/document.xml']!)

/** the texts of a document with the names of their marks */
const marksIn = (node: JSONContent): string[] =>
  node.text
    ? [`${(node.marks ?? []).map((mark) => mark.type).sort()}: ${node.text}`]
    : (node.content ?? []).flatMap(marksIn)

describe('markdown pipeline', () => {
  it('Word keeps separate ordered starts and nested starts', async () => {
    const files = unzipSync(
      await markdownToDocx('4. Sign\n   7. Check\n5. Pay\n\nText\n\n6. Finish'),
    )
    const xml = strFromU8(files['word/numbering.xml']!)
    expect(xml).toContain('<w:startOverride w:val="4"')
    expect(xml).toContain('<w:startOverride w:val="7"')
    expect(xml).toContain('<w:startOverride w:val="6"')
  })
  it('exposes the shared Markdown document without changing conversions', async () => {
    const document = await parseMarkdown('## Shared\n\n**bold** and `code`\n\n7. seventh\n')
    expect(document.type).toBe('doc')
    expect(document.content?.[0]).toMatchObject({ type: 'heading', attrs: { level: 2 } })
    expect(document.content?.[1]?.content).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ text: 'bold', marks: [{ type: 'bold' }] }),
        expect.objectContaining({ text: 'code', marks: [{ type: 'code' }] }),
      ]),
    )
    expect(document.content?.[2]).toMatchObject({ type: 'orderedList', attrs: { start: 7 } })
  })

  it('serializes shared Markdown documents without mounting authored images', async () => {
    const create = document.createElement.bind(document)
    const images: HTMLImageElement[] = []
    const spy = vi.spyOn(document, 'createElement').mockImplementation((tag, options) => {
      const element = create(tag, options)
      if (tag.toLowerCase() === 'img') images.push(element as HTMLImageElement)
      return element
    })
    try {
      const parsed = await parseMarkdown('![external](https://example.com/image.png "Title")')
      expect(await serializeMarkdown(parsed)).toContain(
        '![external](https://example.com/image.png "Title")',
      )
      expect(images).toHaveLength(0)
    } finally {
      spy.mockRestore()
    }
  })
  it('code keeps its fence inside the marks beside it', async () => {
    for (const source of [
      '**`a`**`b` x',
      '`b`**`a`** x',
      '***`a`*** `b` x',
      '**a `b`** `c`',
      '[`a`](https://a.example)`b`',
      '**`` a`b ``**`c`',
      '~~`a`~~**`b` c**',
    ]) {
      const read = await parseMarkdown(source)
      const again = await parseMarkdown(await serializeMarkdown(read))
      expect(marksIn(again), source).toEqual(marksIn(read))
    }
    const code = (text: string) => ({ type: 'text', text, marks: [{ type: 'code' }] })
    const written = await serializeMarkdown({
      type: 'doc',
      content: [
        { type: 'paragraph', content: [code('a '), code('b '), { type: 'text', text: 'c' }] },
      ],
    })
    expect(written.trim()).toBe('`a b` c')
  })
  it('right-to-left text gets its direction in the Word document, each run by its script', async () => {
    const bytes = await markdownToDocx(
      'שלום ABC עולם.\n\n> - פריט **iPhone 15**\n\n| תא X |\n| --- |\n| b |\n\nPlain\n',
    )
    const paragraphs = documentXml(bytes).match(/<w:p[ >].*?<\/w:p>/gs)!
    const latin = paragraphs.map((p) =>
      p
        .match(/<w:r[ >].*?<\/w:r>/gs)!
        .filter((run) => !run.includes('<w:rtl/>'))
        .map((run) => run.replace(/<[^>]*>/g, '')),
    )
    expect(latin).toEqual([['ABC'], ['iPhone 15'], ['X'], ['b'], ['Plain']])
    expect(paragraphs.map((p) => p.includes('<w:bidi/>'))).toEqual([true, true, true, false, false])
  })
  it('an equation in right-to-left text is written once', async () => {
    const xml = documentXml(await markdownToDocx('שלום $\\frac{1}{2}$ עולם\n'))
    expect(xml.match(/<m:oMath>/g)).toHaveLength(1)
  })
  it('turns headings, lists, tables and formulas into a Word document', async () => {
    const bytes = await markdownToDocx(
      '# Report\n\n- one\n- two\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\nEuler: $e^{i\\pi}+1=0$\n\n$$\nx^2+y^2\n$$\n',
    )
    expect([...bytes.subarray(0, 2)]).toEqual([0x50, 0x4b])
    const xml = documentXml(bytes)
    expect(xml).toContain('Report')
    expect(xml).toContain('<w:tbl>')
    expect(xml).toContain('<w:numPr>')
    // display and inline math become Word equations; the inline one stays in its line
    expect(xml).toContain('<m:oMathPara')
    expect(xml).toMatch(/Euler: <\/w:t><\/w:r><m:oMath>/)
    expect(xml).not.toContain('$e^{i\\pi}+1=0$')
    // LaTeX the converter cannot read keeps its source
    const unknown = documentXml(await markdownToDocx('Odd: $\\unknowncommand{x}$\n'))
    expect(unknown).toContain('$\\unknowncommand{x}$')
  })

  it('a | in a table cell is written escaped, in text, code and formulas', async () => {
    const source =
      '| A | B | C | D | E |\n|---|---|---|---|---|\n| a\\|b | `x \\| y` | $\\|x\\|$ | **p\\|q** | keep |\n'
    const markdown = await serializeMarkdown(await parseMarkdown(source))
    expect(markdown).toContain('| a\\|b | `x \\| y` | $\\|x\\|$ | **p\\|q** | keep |')
    // text that is a backslash and a pipe, and the norm sign of a formula, read back the same
    const cell = (content: object) => ({
      type: 'tableCell',
      content: [{ type: 'paragraph', content: [content] }],
    })
    const written = await serializeMarkdown({
      type: 'doc',
      content: [
        {
          type: 'table',
          content: [
            {
              type: 'tableRow',
              content: [
                cell({ type: 'text', text: 'a\\|b' }),
                cell({ type: 'inlineMath', attrs: { latex: '\\|x\\|' } }),
              ],
            },
          ],
        },
      ],
    })
    const again = JSON.stringify(await parseMarkdown(written))
    expect(again).toContain('"text":"a\\\\|b"')
    expect(again).toContain('"latex":"\\\\Vert x\\\\Vert"')
    // the Word export's table: a formula in its cell
    expect(
      await htmlToMarkdown(
        '<table><tr><td>A</td></tr><tr><td>r <span data-type="inline-math" data-latex="\\frac{a}{b}"></span></td></tr></table>',
      ),
    ).toContain('| r $\\frac{a}{b}$ |')
  })

  it('code that holds a backslash and a pipe in a table cell is written as <code>', async () => {
    const code = 'a\\|b *c* `d` & &amp; <e> www.x.y'
    const cell = (text: string) => ({
      type: 'tableCell',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text, marks: [{ type: 'code' }] }] },
      ],
    })
    const written = await serializeMarkdown({
      type: 'doc',
      content: [
        {
          type: 'table',
          content: [{ type: 'tableRow', content: [cell(code), cell('x|y'), cell('x\\\\|y')] }],
        },
      ],
    })
    expect(written).toContain('<code>a&#92;&#124;b &#42;c&#42;')
    // every other cell keeps its backquotes
    expect(written).toContain('| `x\\|y` | `x\\\\\\|y` |')
    const read = [
      ...JSON.stringify(await parseMarkdown(written)).matchAll(
        /"marks":\[\{"type":"code"\}\],"text":("(?:[^"\\]|\\.)*")/g,
      ),
    ].map((match) => JSON.parse(match[1]))
    expect(read).toEqual([code, 'x|y', 'x\\\\|y'])
  })

  it('neighbouring formulas, and a digit after one, are kept apart', async () => {
    const math = (latex: string) => ({ type: 'inlineMath', attrs: { latex } })
    const written = await serializeMarkdown({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [math('x^2'), math('y = 2'), { type: 'text', text: '3, ' }, math('z')],
        },
      ],
    })
    expect(written.trim()).toBe('$x^2$ $y = 2$ 3, $z$')
  })

  it('code that contains backquotes is written between longer fences', async () => {
    const codes = ['a`b', '`a`', 'a``b`c', 'plain']
    const written = await serializeMarkdown({
      type: 'doc',
      content: codes.map((text) => ({
        type: 'paragraph',
        content: [{ type: 'text', text, marks: [{ type: 'code' }] }],
      })),
    })
    expect(written.trim().split(/\n+/)).toEqual(['``a`b``', '`` `a` ``', '```a``b`c```', '`plain`'])
    const read = (await parseMarkdown(written)).content!.map((node) => node.content![0])
    expect(read.map((node) => node.text)).toEqual(codes)
    expect(read.every((node) => node.marks?.[0].type === 'code')).toBe(true)
  })

  it('a character reference in text is read as its character and saves as the same one', async () => {
    const read = async (md: string) =>
      [...JSON.stringify(await parseMarkdown(md)).matchAll(/"text":"((?:[^"\\]|\\.)*)"/g)]
        .map((m) => JSON.parse(`"${m[1]}"`))
        .join('')
    for (const [source, text, saved] of [
      ['a &copy; b &#8212; c&nbsp;d &#x41;', 'a © b — c\u00a0d A', 'a © b — c\u00a0d A'],
      // only once: what spells a reference in the text goes on spelling it
      ['&amp;copy; &amp;amp; &lt;b&gt;', '&copy; &amp; <b>', '&amp;copy; &amp;amp; &lt;b&gt;'],
      ['&#42;a&#42; &#36;x&#36;', '*a* $x$', '\\*a\\* \\$x\\$'],
      // no reference without its semicolon, or of an unknown name
      ['a?x=1&copy=2 &nosuch;', 'a?x=1&copy=2 &nosuch;', 'a?x=1&amp;copy=2 &amp;nosuch;'],
      // a line break by reference is no line of the source: it would end a heading or a row
      ['# a&#10;b', 'a b', '# a b'],
      ['`&copy;` **&copy;**', '&copy; ©', '`&copy;` **©**'],
    ] as const) {
      expect(await read(source), source).toBe(text)
      const written = (await serializeMarkdown(await parseMarkdown(source))).trim()
      expect(written, source).toBe(saved)
      expect(await read(written), source).toBe(text)
    }
    const row = await serializeMarkdown(await parseMarkdown('| A |\n|---|\n| x &#124; y |\n'))
    expect(row).toContain('x \\| y')
  })

  it('a link address, a title and a picture alt are read without references and saved as the same ones', async () => {
    const attrs = async (md: string) => {
      const found: unknown[] = []
      const walk = (node: JSONContent) => {
        if (node.type === 'image') found.push(node.attrs!.src, node.attrs!.alt, node.attrs!.title)
        for (const mark of node.marks ?? [])
          if (mark.type === 'link') found.push(mark.attrs!.href, mark.attrs!.title)
        node.content?.forEach(walk)
      }
      walk(await parseMarkdown(md))
      return found
    }
    const base = 'http://x.y/'
    for (const [source, ...expected] of [
      [`[a](${base}?a=1&amp;b=2 "t &copy; &quot;q&quot;")`, `${base}?a=1&b=2`, 't © "q"'],
      // no semicolon, no reference; one level only
      [`[a](${base}?a=1&copy=2)`, `${base}?a=1&copy=2`, null],
      [`[a](${base}?a=1&amp;copy;=2 "&amp;lt;")`, `${base}?a=1&copy;=2`, '&lt;'],
      [`**[a](<${base}a b>)** x`, `${base}a b`, null],
      [`[a](${base}a&#41;b_(c))`, `${base}a)b_(c)`, null],
      [`![&copy; \\[a\\]](${base}p&#32;q.png "&#92;")`, `${base}p q.png`, '© [a]', '\\'],
      [`x ![&amp;amp;](${base}?a&amp;b)`, `${base}?a&b`, '&amp;', null],
      [`<${base}?a&amp;b>`, `${base}?a&b`, null],
    ] as const) {
      expect(
        (await attrs(source)).map((v) => v ?? null),
        source,
      ).toEqual(expected)
      const written = await serializeMarkdown(await parseMarkdown(source))
      expect(
        (await attrs(written)).map((v) => v ?? null),
        written,
      ).toEqual(expected)
    }
    expect((await serializeMarkdown(await parseMarkdown(`[a](${base}?a=1&b=2_(c))`))).trim()).toBe(
      `[a](${base}?a=1&b=2_(c))`,
    )
    // a tag in one would read as HTML, which Docs refuses to open
    const tags = '![a &lt;main&gt;](p.png "b &lt;i&gt;")'
    expect(await serializeMarkdown(await parseMarkdown(tags))).not.toContain('<')
  })

  it('text that starts like a block saves with an escape and stays a paragraph', async () => {
    const paragraph = (content: JSONContent[]) => ({
      type: 'doc',
      content: [{ type: 'paragraph', content }],
    })
    const written = async (content: JSONContent[]) =>
      (await serializeMarkdown(paragraph(content))).trimEnd()
    const text = (t: string) => ({ type: 'text', text: t })
    for (const [t, md] of [
      ['# x', '\\# x'],
      ['- y', '\\- y'],
      ['1. z', '1\\. z'],
      ['12) z', '12\\) z'],
      ['+ a', '\\+ a'],
      ['---', '\\---'],
      ['| a |', '\\| a |'],
      ['    code', '&#32;   code'],
      ['\tcode', '&#9;code'],
      // and nothing that Markdown does not read as a block
      ['#x -y 1.5 a - b', '#x -y 1.5 a - b'],
      ['-5 | 3', '-5 | 3'],
      ['A. Smith', 'A. Smith'],
    ] as const)
      expect(await written([text(t)])).toBe(md)
    expect(await written([text('a'), { type: 'hardBreak' }, text('- b')])).toBe('a  \n\\- b')
    const cell = '| A |\n| --- |\n| - |\n'
    expect(await serializeMarkdown(await parseMarkdown(cell))).toMatch(/^\| - +\|$/m)

    // any text of these is the same text in one paragraph after a save and a read
    let seed = 20261222
    const next = (n: number) => (seed = (seed * 48271) % 2147483647) % n
    const parts = ['#', '-', '+', '*', '_', '>', '<', '=', '~', '`', '|', ':', '.', ')', '(', '[']
    parts.push(']', '!', '$', '&', ';', '\\', '/', '"', '1', '23', 'a', 'bc', 'é', ' ', ' ', '  ')
    parts.push('~~~', '---', '- ', '# ', '1. ', '&amp;', '\t', '\n')
    await withEditor(paragraph([]), 'html', ({ markdown }) => {
      for (let i = 0; i < 5000; i++) {
        const source = Array.from({ length: 1 + next(10) }, () => parts[next(parts.length)])
          .join('')
          // Markdown has no place for white space at a line's end or an empty line
          .replace(/[ \t]*\n\s*/g, '\n')
          .replace(/^\n+|\s+$/g, '')
        if (!source) continue
        const md = markdown!.serialize(paragraph([text(source)]))
        const read = markdown!
          .parse(md)
          .content!.map((n) => [n.type, n.content!.map((c) => c.text ?? `<${c.type}>`).join('')])
        expect(read, JSON.stringify([source, md])).toEqual([['paragraph', source]])
      }
    })
  }, 120_000)

  it('a read leaves nothing in the shared marked, which would slow each later read', async () => {
    await parseMarkdown('a $b$')
    expect(marked.defaults.extensions?.inline ?? []).toEqual([])
  })

  it('a bare address in text saves without escapes and reads back as the same link', async () => {
    const reader = new Lexer().options.tokenizer!
    const text = (t: string, ...marks: string[]): JSONContent => ({
      type: 'text',
      text: t,
      marks: marks.map((type) => ({ type })),
    })
    const inParagraph = (content: JSONContent[]) => ({ type: 'paragraph', content })
    const document = (block: JSONContent) => ({ type: 'doc', content: [block] })
    const inCell = (content: JSONContent[]) => ({
      type: 'table',
      content: ['tableHeader', 'tableCell'].map((type) => ({
        type: 'tableRow',
        content: [{ type, content: [inParagraph(content)] }],
      })),
    })
    // the text, and what of it is linked where
    const read = (node: JSONContent): [string, [string, string][]] => {
      let all = ''
      const links: [string, string][] = []
      const walk = (n: JSONContent) => {
        all += n.text ?? ''
        const link = n.marks?.find((m) => m.type === 'link')
        if (link) links.push([n.text!, link.attrs!.href])
        n.content?.forEach(walk)
      }
      walk(node)
      return [all, links]
    }
    const x = 'https://x.y/'
    for (const [content, md] of [
      [[text(`see ${x}a_b.`)], `see ${x}a_b.`],
      [
        [text(`(${x}a_(b)) and ${x}~c/*d?e=1&f=2, g_h`)],
        `(${x}a_(b)) and ${x}~c/*d?e=1&f=2, g\\_h`,
      ],
      [[text('www.x.y/a_b c_d@x.y ftp://x.y/a_b')], 'www.x.y/a_b c_d@x.y ftp://x.y/a_b'],
      [[text(`"${x}a" "${x}a_b"`)], `"${x}a" "<${x}a_b>"`],
      [[text(`${x}a&copy;b ${x}[a]`)], `<${x}a&amp;copy;b> <${x}[a]>`],
      [[text(`${x}a_ www.x.y/[a]`)], `<${x}a>\\_ [www.x.y/\\[a\\]](http://www.x.y/[a])`],
      [[text(`${x}a_b`, 'bold')], `**<${x}a_b>**`],
      [[text(`${x}a`, 'bold'), text('.')], `**${x}a**.`],
      [[text(`${x}a`), text('b', 'bold')], `<${x}a>**b**`],
    ] as [JSONContent[], string][])
      expect((await serializeMarkdown(document(inParagraph(content)))).trim()).toBe(md)
    expect(await serializeMarkdown(document(inCell([text(`${x}a_b|c`)])))).toContain(
      `| ${x}a_b\\|c |`,
    )

    let seed = 20261222
    const next = (n: number) => (seed = (seed * 48271) % 2147483647) % n
    const parts =
      'https://x.y http://x.y/ www.x.y/ a_b@x.y _ * ~ [ ] ( ) & | / ?a=1&b=2 &amp; . , ; \\ ` $ < > " a bc 1 ~~ **'
        .split(' ')
        .concat(' ', ' ', ' ')
    await withEditor(document(inParagraph([])), 'html', ({ markdown }) => {
      for (let i = 0; i < 5000; i++) {
        const source = Array.from({ length: 2 + next(10) }, () => parts[next(parts.length)])
          .join('')
          // a table cell keeps no run of spaces
          .replace(/ +/g, ' ')
          // GFM refuses an e-mail address that ends in _, and may take the part before it
          .replace(/(?<=@[\w.]*)_/g, '')
          .trim()
        if (!source) continue
        const links = addressesIn(source, reader).map((a) => [a.text, a.href])
        for (const block of [inParagraph([text(source)]), inCell([text(source)])]) {
          const md = markdown!.serialize(document(block))
          const twice = block.type === 'table'
          expect(read(markdown!.parse(md)), `${source} → ${md}`).toEqual([
            twice ? source + source : source,
            twice ? [...links, ...links] : links,
          ])
        }
      }
    })
  }, 120_000)

  it("a table is as wide as the page's text", async () => {
    const xml = documentXml(await markdownToDocx('| A | B | C |\n|---|---|---|\n| 1 | 2 | 3 |\n'))
    const grid = [...xml.matchAll(/<w:gridCol w:w="(\d+)"/g)].map((match) => Number(match[1]))
    expect(grid).toHaveLength(3)
    // the blank document is A4 (11906 twips) with 1440-twip margins
    const width = grid.reduce((sum, value) => sum + value, 0)
    expect(width).toBeLessThanOrEqual(11906 - 2 * 1440)
    expect(width).toBeGreaterThan(11906 - 2 * 1440 - 3)
    // a span past the engine's limit of 1,000 columns still gets the page's width
    const wide = documentXml(
      await markdownToDocx('<table><tr><td colspan="1001">a</td></tr></table>\n'),
    )
    const cols = [...wide.matchAll(/<w:gridCol w:w="(\d+)"/g)].map((match) => Number(match[1]))
    expect(cols.length).toBe(1000)
    expect(cols.reduce((sum, value) => sum + value, 0)).toBeLessThanOrEqual(11906 - 2 * 1440)
  })

  it('keeps an image it can load and falls back to alt text otherwise', async () => {
    const png = { base64: 'iVBORw0KGgo=', mime: 'image/png', widthPx: 10, heightPx: 10 } as const
    const kept = documentXml(
      await markdownToDocx('![logo](local.png)', async (src) => (src === 'local.png' ? png : null)),
    )
    expect(kept).toContain('<w:drawing>')
    const fallback = documentXml(await markdownToDocx('![The logo](https://example.com/x.png)'))
    expect(fallback).toContain('The logo')
    expect(fallback).not.toContain('<w:drawing>')
  })

  it('diagram fences become pictures when a renderer draws them and stay code otherwise', async () => {
    const png = { base64: 'iVBORw0KGgo=', mime: 'image/png', widthPx: 40, heightPx: 20 } as const
    const markdown =
      '```mermaid\ngraph TD; A-->B\n```\n\n```wavedrom\n{ signal: [] }\n```\n\n```js\nx()\n```\n'
    const drawn: string[] = []
    const xml = documentXml(
      await markdownToDocx(markdown, undefined, async ({ lang, source }) => {
        drawn.push(`${lang}:${source}`)
        return lang === 'mermaid' ? { ...png, svgBase64: btoa('<svg/>') } : null
      }),
    )
    // only diagram fences reach the renderer
    expect(drawn).toEqual(['mermaid:graph TD; A-->B', 'wavedrom:{ signal: [] }'])
    expect(xml.match(/<w:drawing>/g)).toHaveLength(1)
    expect(xml).toContain('svgBlip')
    expect(xml).not.toContain('graph TD; A--&gt;B')
    // the one it could not draw keeps its source, as does ordinary code
    expect(xml).toContain('{ signal: [] }')
    expect(xml).toContain('x()')
    // without a renderer every fence is code
    const plain = documentXml(await markdownToDocx(markdown))
    expect(plain).not.toContain('<w:drawing>')
    expect(plain).toContain('graph TD; A--&gt;B')
  })

  it('prices stay text with their dollars, and text that would read as math saves with \\$', async () => {
    for (const source of ['It costs $5 and $10 later.', 'Save $5 (20% off), now $20.']) {
      const parsed = await parseMarkdown(source)
      expect(JSON.stringify(parsed)).not.toContain('inlineMath')
      const xml = documentXml(await markdownToDocx(source))
      expect(xml).not.toContain('<m:oMath')
      expect(xml).toContain(source)
      expect((await serializeMarkdown(parsed)).trim()).toBe(source)
    }
    const typed = {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Costs $5 and $x$ now' }] }],
    }
    const saved = await serializeMarkdown(typed)
    expect(saved.trim()).toBe('Costs \\$5 and \\$x\\$ now')
    expect(JSON.stringify(await parseMarkdown(saved))).not.toContain('inlineMath')
    // a lone price is written as typed
    const lone = {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Costs $5' }] }],
    }
    expect((await serializeMarkdown(lone)).trim()).toBe('Costs $5')
    // a formula split by formatting is seen in the paragraph's whole text
    const split = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'Price $' },
            { type: 'text', text: 'a', marks: [{ type: 'bold' }] },
            { type: 'text', text: '$ each, and $5 later' },
          ],
        },
      ],
    }
    const splitSaved = await serializeMarkdown(split)
    expect(splitSaved.trim()).toBe('Price \\$**a**\\$ each, and \\$5 later')
    expect(JSON.stringify(await parseMarkdown(splitSaved))).not.toContain('inlineMath')
    // an escaped dollar inside a formula, as the exports write one, belongs to it
    const price = JSON.stringify(await parseMarkdown('Total $\\text{5\\$} + x$ now'))
    expect(price).toContain('"latex":"\\\\text{5\\\\$} + x"')
    // formulas still read as formulas
    const math = JSON.stringify(await parseMarkdown('Inline $x^2$ here\n\n$$\ny^2\n$$\n'))
    expect(math).toContain('"type":"inlineMath","attrs":{"latex":"x^2"}')
    expect(math).toContain('"type":"blockMath","attrs":{"latex":"y^2"}')
  })

  it('a picture keeps the link around it, to Markdown, HTML and Word', async () => {
    const written = async (md: string) => (await serializeMarkdown(await parseMarkdown(md))).trim()
    for (const md of [
      '[![Build](https://ci.example/badge.svg)](https://ci.example/run)',
      'see [![a](a.png "T")](https://example.com/a_(b) "Go \\"on\\"") there',
      '[![a](a.png)](https://a.example) [![b](b.png)](https://b.example)',
      '| [![a](a.png)](https://a.example) |\n| --- |\n| x |',
      '# [![Logo](logo.png)](https://example.com) Title',
      '- [![a](a.png)](https://a.example) in a list',
    ])
      expect(await parseMarkdown(await written(md)), md).toEqual(await parseMarkdown(md))
    expect(await written('[![a](a.png)](https://a.example)')).toBe(
      '[![a](a.png)](https://a.example)',
    )
    // text and picture in one link: each keeps it
    expect(await written('[see ![a](a.png) here](https://a.example)')).toBe(
      '[see](https://a.example) [![a](a.png)](https://a.example) [here](https://a.example)',
    )
    // around emphasis, and from HTML
    expect(await written('[**![a](a.png)**](https://a.example)')).toBe(
      '[![a](a.png)](https://a.example)',
    )
    expect(
      (
        await htmlToMarkdown('<p><a href="https://a.example"><img src="a.png" alt="a"></a></p>')
      ).trim(),
    ).toBe('[![a](a.png)](https://a.example)')
    const linked = await markdownToHtml('[![a](a.png)](https://a.example)', 'x')
    expect(linked).toMatch(/<a [^>]*href="https:\/\/a\.example"[^>]*><img [^>]*><\/a>/)
    // a picture Word cannot get is its alt text, linked
    const files = unzipSync(await markdownToDocx('[![The logo](a.png)](https://a.example/run)'))
    expect(strFromU8(files['word/_rels/document.xml.rels']!)).toContain('https://a.example/run')
    expect(strFromU8(files['word/document.xml']!)).toMatch(
      /<w:hyperlink [^>]*>(?:(?!<\/w:hyperlink>)[\s\S])*The logo/,
    )
  })

  it('a list item keeps its wrapped lines and its code at each save', async () => {
    for (const markdown of [
      '- [ ] do **this\n  and** that\n- [x] done\n  - [ ] in\n    it',
      '1. Run it:\n   ```js\n   let a\n     let b\n   ```',
      '9. nine\n   more\n10. **ten**\n    more',
      '- [ ] do\n\n  this',
      '- [ ] do\n  ```\n  code\n  ```\n- [ ] \n- [x] done',
      '- plain\n\n- [ ] do\n  this',
      '- [ ] do\n  - [x] in\n\n    more\n  - [ ] last',
      '1. one\n   1. in it\n      more',
    ]) {
      const once = await serializeMarkdown(await parseMarkdown(markdown))
      expect(once.trim().replace(/^ +$/gm, '')).toBe(markdown)
    }
    // a numbered item is no task: its box stays text
    expect(await serializeMarkdown(await parseMarkdown('1. [ ] a'))).toBe('1. \\[ \\] a')
    // a fence further in than the text of its item
    expect(
      await serializeMarkdown(await parseMarkdown('1. Run:\n\n    ```sh\n    a\n      b\n    ```')),
    ).toBe('1. Run:\n   ```sh\n   a\n     b\n   ```')
    // under the text of the task, not under its box
    expect(await serializeMarkdown(await parseMarkdown('- [ ] do\n      this'))).toBe(
      '- [ ] do\n  this',
    )
  })

  it('only a box the reader calls one makes a task', async () => {
    const items = async (markdown: string) =>
      (await parseMarkdown(markdown)).content!.flatMap((list) =>
        list.content!.map(({ type, attrs }) => (type === 'taskItem' ? attrs!.checked : type)),
      )
    for (const text of ['`[x]` means done', '**[x]** done', '[[x]](https://a.b) c', '\\[ \\] text'])
      expect(await items(`- ${text}\n`), text).toEqual(['listItem'])
    expect(await items('- [x]\n\n[x]: https://a.b')).toEqual(['listItem'])
    expect(await items('- [ ] a\n- [X] b\n- [ ]\n- [x]\n  c\n- d')).toEqual([
      false,
      true,
      false,
      true,
      'listItem',
    ])
    expect(await items('- [ ] a\n\n- [x] # b\n\n- c\n')).toEqual([false, true, 'listItem'])
    expect(await items('1. [ ] a\n')).toEqual(['listItem'])
  })

  it('a line end inside a paragraph is a space in Word, a forced break stays one', async () => {
    const xml = documentXml(await markdownToDocx('one\n  two  \nthree\n\n- a\n  b\n'))
    expect(xml.match(/<w:br\/>/g)).toHaveLength(1)
    expect(xml).toMatch(/one two/)
    expect(documentXml(await markdownToDocx('one \ntwo'))).toMatch(/one two/)
    expect(xml).toMatch(/a b/)
  })

  describe('footnotes', () => {
    /** the document's text with `{id}` for a note's mark, and the notes' paragraphs by id */
    const converted = async (markdown: string) => {
      const files = unzipSync(await markdownToDocx(markdown))
      const text = (xml: string) =>
        [...xml.matchAll(/<w:p[ >].*?<\/w:p>/gs)].map(([p]) =>
          p
            .replace(/<w:footnoteReference w:id="(\d+)"\/>/g, '{$1}')
            .replace(/<[^>]+>/g, '')
            .trim(),
        )
      const notes = files['word/footnotes.xml'] ? strFromU8(files['word/footnotes.xml']) : ''
      return {
        body: text(strFromU8(files['word/document.xml']!)),
        notes: [...notes.matchAll(/<w:footnote w:id="([1-9]\d*)"[^>]*>(.*?)<\/w:footnote>/gs)].map(
          ([, id, xml]) => [id, ...text(xml!)],
        ),
      }
    }

    it('become notes of Word, numbered by their marks, in a table and a list too', async () => {
      const { body, notes } = await converted(
        'One[^b] and **two**[^a].\n[^a]: First *text*,\nwrapped\n\n    Second [site](https://a.example/)\n\nNext\n\n' +
          '- item[^c]\n\n| A |\n|---|\n| cell[^b] |\n\n[^b]: B <https://b.example/>\n[^c]: `C`\n',
      )
      expect(body).toEqual(['One{1} and two{2}.', 'Next', 'item{3}', 'A', 'cell{4}'])
      expect(notes).toEqual([
        ['1', 'B https://b.example/'],
        ['2', 'First text, wrapped', 'Second site (https://a.example/)'],
        ['3', 'C'],
        ['4', 'B https://b.example/'],
      ])
    })

    const noteOf = async (note: string) => (await converted(`A[^1]\n\n[^1]: ${note}\n\nEnd`)).notes
    it.each([
      ['a year first', '2019. Annual report, p. 4', '2019. Annual report, p. 4'],
      ['the sign of a heading', '# hash', '# hash'],
      [
        'the signs of a list',
        '- dash\n    - more\n\n    1. one\n    2. two',
        '- dash|- more|1. one|2. two',
      ],
      [
        'a link named as its file',
        '[a.pdf](https://a.example/a.pdf)',
        'a.pdf (https://a.example/a.pdf)',
      ],
      ['bare addresses', 'www.a.example, <me@a.example>', 'www.a.example, me@a.example'],
      ['code', 'As\n\n    ```\n    if a:\n        b\n    ```', 'As|if a:|b'],
      ['a task', '[x] done', '[x] done'],
      ['text after an empty line', '\n\n    Later *text*\n\n    More', 'Later text|More'],
      ['a picture alone', '![Alt one](https://a.example/p.png)', '[Alt one]'],
      [
        'a linked picture after words',
        'Seen:\n\n    [![Alt](https://a.example/p.png)](https://a.example/)',
        'Seen:|[Alt] (https://a.example/)',
      ],
    ])('keep all that is written: %s', async (_name, note, lines) => {
      expect(await noteOf(note)).toEqual([['1', ...lines.split('|')]])
    })

    it('go on where a paragraph goes on, and end where it ends', async () => {
      const wrapped = ['*Journal* 5,', '**bold**', '1.5 m'].join('\n')
      const { body, notes } = await converted(`A[^1] b[^2]\n\n[^1]: In\n${wrapped}\n[^2]: Two\n- x`)
      expect(body).toEqual(['A{1} b{2}', 'x'])
      expect(notes).toEqual([
        ['1', 'In Journal 5, bold 1.5 m'],
        ['2', 'Two'],
      ])
    })

    it('are found by the reader: beside an address, in any case, not where escaped', async () => {
      const files = unzipSync(
        await markdownToDocx('See https://a.example/b[^Note] and \\[^note]\n\n[^note]: N\n'),
      )
      expect(strFromU8(files['word/_rels/document.xml.rels']!)).toContain('"https://a.example/b"')
      const { body, notes } = await converted(
        'a[^Note] and \\[^note]\n\n> [^note]: N\n\n[^note]: M',
      )
      expect(body).toEqual(['a{1} and [^note]', '[^note]: M'])
      expect(notes).toEqual([['1', 'N']])
    })

    it('leave alone what is none: a mark without a note, a note without a mark, and code', async () => {
      const { body, notes } = await converted(
        'No note[^x], `code[^y]`\n\n```\n[^z]: in code\n```\n\n[^y]: Unmarked\n',
      )
      expect(body).toEqual(['No note[^x], code[^y]', '[^z]: in code', '[^y]: Unmarked'])
      expect(notes).toEqual([])
    })
  })

  it('converts between Markdown and HTML', async () => {
    expect(await markdownToHtml('# Hi', 'Notes')).toContain('<h1>Hi</h1>')
    expect((await htmlToMarkdown('<h2>Sub</h2><p><strong>bold</strong></p>')).trim()).toBe(
      '## Sub\n\n**bold**',
    )
    // a line break would end the heading in Markdown
    expect((await htmlToMarkdown('<h2>1.3 <br>Outputs</h2><p>a<br>b</p>')).trim()).toBe(
      '## 1.3 Outputs\n\na  \nb',
    )
  })
})

describe('untrusted Markdown (security review 2026-11-13)', () => {
  it('Markdown to HTML keeps a remote picture as its author wrote it (a deliberate exception), and nothing that runs', async () => {
    const html = await markdownToHtml(
      [
        '![remote](https://pictures.example/a.png)',
        '[js](javascript:alert(1)) <img src=x onerror=alert(2)> <script>alert(3)</script>',
        '<iframe srcdoc="<script>alert(4)</script>"></iframe>',
      ].join('\n\n'),
      'doc',
    )
    const dom = new DOMParser().parseFromString(html, 'text/html')
    // the one remote load allowed: the picture the Markdown names (docs/spec/quality.md)
    expect([...dom.querySelectorAll('img')].map((i) => i.getAttribute('src'))).toContain(
      'https://pictures.example/a.png',
    )
    expect(dom.querySelectorAll('script, iframe, object, embed').length).toBe(0)
    for (const el of dom.querySelectorAll('*'))
      for (const a of el.attributes) {
        expect(a.name).not.toMatch(/^on/i)
        expect(a.value).not.toMatch(/^\s*javascript:/i)
      }
  })

  it('a .docx made from Markdown links only to http, https, mailto and bookmarks', async () => {
    const md = [
      '[a](javascript:alert(1)) [b](data:text/html,<script>alert(2)</script>)',
      '[c](vbscript:msgbox(3)) [d](file:///etc/passwd) [e][r]',
      '[ok](https://example.com/) [mail](mailto:a@example.com)',
      '',
      '[r]: javascript:alert(4)',
      '',
      '[f](&#106;avascript:alert(5)) [g](java&Tab;script:alert(6)) [h](javascript&colon;alert(7))',
    ].join('\n')
    expect(await markdownToHtml(md, 'Links')).not.toMatch(/href="(?!https:\/\/example|mailto:|")/)
    const files = unzipSync(await markdownToDocx(md))
    const rels = strFromU8(files['word/_rels/document.xml.rels']!)
    const targets = [
      ...rels.matchAll(
        /Type="[^"]*hyperlink"[^>]*Target="([^"]*)"|Target="([^"]*)"[^>]*Type="[^"]*hyperlink"/g,
      ),
    ].map((m) => m[1] ?? m[2])
    expect(targets.sort()).toEqual(['https://example.com/', 'mailto:a@example.com'])
    // the text of the refused links stays
    const xml = strFromU8(files['word/document.xml']!)
    for (const t of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']) expect(xml).toContain(`>${t}<`)
  })
})

it('Markdown keeps the table header row in Word', async () => {
  const xml = documentXml(await markdownToDocx('| City | District |\n|---|---|\n| Oslo | West |'))
  const rows = xml.match(/<w:tr\b.*?<\/w:tr>/gs)!
  expect(rows.map((row) => row.includes('<w:tblHeader'))).toEqual([true, false])
})

it('a Markdown table keeps the alignment of its columns in Word', async () => {
  const xml = documentXml(await markdownToDocx('| Item | Cost |\n|---|---:|\n| Rent | 12 |'))
  const cells = xml.match(/<w:tc>.*?<\/w:tc>/gs)!
  expect(cells.map((cell) => /<w:jc w:val="(\w+)"/.exec(cell)?.[1])).toEqual([
    undefined,
    'right',
    undefined,
    'right',
  ])
})

it('drops the empty Markdown heading when a table has no header', async () => {
  const md = await htmlToMarkdown('<table><tr><td>A</td><td>B</td></tr></table>')
  expect(md).toMatch(/\| +\| +\|/)
  expect(documentXml(await markdownToDocx(md)).match(/<w:tr\b/g)).toHaveLength(1)
})
