// SPDX-License-Identifier: Apache-2.0
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { jpegMetadata } from '@gladoffice/ooxml-repair/jpeg'
import { dataUrlBytes } from '@gladoffice/platform/base64'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { expect, it } from 'vitest'
import { run, tempDir } from './helpers'

it('links Word endnotes to their lowercase Roman labels in HTML', async () => {
  const input = join(__dirname, '../../../fixtures/docs/12-footnotes-endnotes.docx')
  const out = join(tempDir(), 'notes.html')
  const result = await run(['convert', input, '--to', 'html', '--out', out, '--json'])
  expect(result.code).toBe(0)
  const html = readFileSync(out, 'utf8')
  for (const label of ['i', 'ii', 'iii']) {
    expect(html).toContain(`<sup id="ref-${label}"><a href="#note-${label}">${label}</a></sup>`)
    expect(html).toContain(`<li id="note-${label}">`)
  }
  // the mark in a table cell stands in its cell
  expect(html).toContain('Cell with a footnote<sup id="ref-6"><a href="#note-6">6</a></sup>')
})

it('HTML names its language and keeps the alternative text of pictures; a chart left out is told', async () => {
  const dir = tempDir()
  const html = async (input: string) => {
    const out = join(dir, 'out.html')
    const r = await run(['convert', input, '--to', 'html', '--out', out, '--force', '--json'])
    expect(r.code, r.stdout + r.stderr).toBe(0)
    const warnings = ((r.json().warnings ?? []) as { code: string }[]).map((w) => w.code)
    return { text: readFileSync(out, 'utf8'), warnings }
  }
  const fixture = (name: string) => join(__dirname, '../../../fixtures/docs', name)
  const pictures = await html(fixture('06-images-inline.docx'))
  expect(pictures.text).toContain('<html lang="en">')
  expect(pictures.text).toContain('<img ')
  expect(pictures.text).not.toContain('alt=""')
  expect((await html(fixture('30-charts.docx'))).warnings).toContain('charts_as_text')
  const md = join(dir, 'de.md')
  writeFileSync(
    md,
    '# Bericht\n\nDie Kosten sind in diesem Jahr nicht gestiegen, und das ist gut.\n',
  )
  expect((await html(md)).text).toContain('<html lang="de">')
  // hidden text does not reach the page, so it does not name its language
  writeFileSync(
    md,
    `${'Die Kosten sind in diesem Jahr nicht gestiegen, und das ist gut. '.repeat(3)}\n\nThe costs of the year.\n`,
  )
  const docx = join(dir, 'hidden.docx')
  expect((await run(['convert', md, '--to', 'docx', '--out', docx])).code).toBe(0)
  const parts = unzipSync(readFileSync(docx))
  const xml = strFromU8(parts['word/document.xml']!)
  const hidden = xml.replace(/<w:r>(?:<w:rPr>.*?<\/w:rPr>)?/, '<w:r><w:rPr><w:vanish/></w:rPr>')
  expect(hidden).not.toBe(xml)
  writeFileSync(docx, zipSync({ ...parts, 'word/document.xml': strToU8(hidden) }))
  const shown = (await html(docx)).text
  expect(shown).not.toContain('Kosten')
  expect(shown).toContain('<html lang="en">')
})

it('a fenced block of Markdown comes back from Word as it was, indentation too', async () => {
  const at = (name: string) => join(dir, name)
  const dir = tempDir()
  const code = 'def f():\n    if a < b:\n\n\n        return "x"'
  writeFileSync(at('in.md'), `Before\n\n\`\`\`python\n${code}\n\`\`\`\n\nAfter\n`)
  for (const [from, to] of [
    ['in.md', 'a.docx'],
    ['a.docx', 'out.md'],
  ] as const)
    expect(
      (await run(['convert', at(from), '--to', to.split('.')[1]!, '--out', at(to)])).code,
    ).toBe(0)
  // Word has no place for the language
  expect(readFileSync(at('out.md'), 'utf8')).toBe(`Before\n\n\`\`\`\n${code}\n\`\`\`\n\nAfter\n`)
})

it('Word to Markdown says that raised and lowered text becomes plain', async () => {
  const dir = tempDir()
  const at = (name: string) => join(dir, name)
  const codes = async () => {
    const r = await run([
      'convert',
      at('a.docx'),
      '--to',
      'md',
      '--out',
      at('out.md'),
      '--force',
      '--json',
    ])
    expect(r.code).toBe(0)
    return ((r.json().warnings ?? []) as { code: string }[]).map((w) => w.code)
  }
  writeFileSync(at('in.md'), 'Area[^1]\n\n[^1]: A note\n')
  expect((await run(['convert', at('in.md'), '--to', 'docx', '--out', at('a.docx')])).code).toBe(0)
  expect(await codes()).not.toContain('raised_text_flattened')
  const op = { op: 'insertContent', html: '<p>10<sup>2</sup> m</p>', afterBlockIndex: 0 }
  writeFileSync(at('ops.json'), JSON.stringify([op]))
  expect((await run(['docs', 'apply', at('a.docx'), '--ops', at('ops.json')])).code).toBe(0)
  expect(await codes()).toContain('raised_text_flattened')
  const html = at('out.html')
  expect((await run(['convert', at('a.docx'), '--to', 'html', '--out', html])).code).toBe(0)
  expect(readFileSync(html, 'utf8')).toContain('10<sup>2</sup> m')
})

it('the footnotes of Markdown come back from Word as they were', async () => {
  const dir = tempDir()
  const at = (name: string) => join(dir, name)
  const text =
    'See[^1] the *plan*[^2].\n\nEnd\n\n[^1]: 2019\\. First\n\n    \\- Second\n[^2]: https://example.com/a\n'
  writeFileSync(at('in.md'), text)
  expect((await run(['convert', at('in.md'), '--to', 'docx', '--out', at('a.docx')])).code).toBe(0)
  expect((await run(['convert', at('a.docx'), '--to', 'md', '--out', at('out.md')])).code).toBe(0)
  expect(readFileSync(at('out.md'), 'utf8')).toBe(text)
})

/** The notes fixture with note 1's mark deleted by Track Changes, note 3's hidden, and hidden text. */
function reviewed(): string {
  const zip = unzipSync(
    readFileSync(join(__dirname, '../../../fixtures/docs/12-footnotes-endnotes.docx')),
  )
  let xml = strFromU8(zip['word/document.xml']!)
  const mark = (id: number, rPr = '') =>
    `<w:r><w:rPr><w:rStyle w:val="FootnoteReference"/>${rPr}</w:rPr><w:footnoteReference w:id="${id}"/></w:r>`
  const swap = (from: string, to: string) => {
    expect(xml).toContain(from)
    xml = xml.replace(from, to)
  }
  swap(mark(1), `<w:del w:id="950" w:author="Ann">${mark(1)}</w:del>`)
  swap(
    mark(3),
    mark(3, '<w:vanish/>') + '<w:r><w:rPr><w:vanish/></w:rPr><w:t>HIDDENTEXT</w:t></w:r>',
  )
  const field = (type: string) => `<w:r><w:fldChar w:fldCharType="${type}"/></w:r>`
  const nested =
    '<w:tbl><w:tblGrid><w:gridCol w:w="900"/></w:tblGrid><w:tr><w:tc><w:p><w:r><w:t>Nested cell</w:t></w:r></w:p></w:tc></w:tr></w:tbl>'
  swap(
    '<w:tbl>',
    `<w:p>${field('begin')}<w:r><w:instrText> SEQ Figure </w:instrText></w:r>${field('separate')}<w:r><w:t>7</w:t></w:r>${field('end')}<w:r><w:t xml:space="preserve"> Caption kept</w:t></w:r><w:r><w:rPr><w:vanish/></w:rPr><w:t>HIDDENCAPTION</w:t></w:r><w:moveFrom w:id="951" w:author="Ann"><w:r><w:t>HIDDENMOVE</w:t></w:r></w:moveFrom></w:p><w:tbl>`,
  )
  const cellAt = xml.indexOf('>Plain cell</w:t>')
  const paraAt = Math.max(xml.lastIndexOf('<w:p>', cellAt), xml.lastIndexOf('<w:p ', cellAt))
  xml = xml.slice(0, paraAt) + nested + xml.slice(paraAt)
  swap(
    '>Plain cell</w:t></w:r>',
    '>Plain cell</w:t></w:r><w:r><w:rPr><w:vanish/></w:rPr><w:t>HIDDENCELL</w:t></w:r>',
  )
  zip['word/document.xml'] = strToU8(xml)
  xml = strFromU8(zip['word/footnotes.xml']!)
  swap(
    'supplier’s calorific value.</w:t></w:r>',
    'supplier’s calorific value.</w:t></w:r><w:r><w:rPr><w:vanish/></w:rPr><w:t>HIDDENNOTE</w:t></w:r>',
  )
  zip['word/footnotes.xml'] = strToU8(xml)
  const path = join(tempDir(), 'reviewed.docx')
  writeFileSync(path, zipSync(zip))
  return path
}

/** The notes fixture with marks where the editor keeps a block whole, in code and in a citation. */
function markedEverywhere(): string {
  const zip = unzipSync(
    readFileSync(join(__dirname, '../../../fixtures/docs/12-footnotes-endnotes.docx')),
  )
  const text = (words: string) => `<w:r><w:t xml:space="preserve">${words}</w:t></w:r>`
  const mark = (id: number) => `<w:r><w:footnoteReference w:id="${id}"/></w:r>`
  const start = (id: number, name: string) =>
    `<w:bookmarkStart w:id="${id}" w:name="${name}"/><w:bookmarkEnd w:id="${id}"/>`
  const link = (name: string) =>
    `<w:hyperlink w:anchor="${name}">${text(`to ${name} `)}</w:hyperlink>`
  const field = (code: string, result: string) => {
    const char = (type: string) => `<w:r><w:fldChar w:fldCharType="${type}"/></w:r>`
    const instr = `<w:r><w:instrText xml:space="preserve"> ${code} </w:instrText></w:r>`
    return char('begin') + instr + char('separate') + result + char('end')
  }
  const box =
    '<w:r><w:pict xmlns:v="urn:schemas-microsoft-com:vml"><v:shape style="width:120pt;height:60pt">' +
    `<v:textbox><w:txbxContent><w:p>${text('Boxed')}${mark(6)}</w:p></w:txbxContent></v:textbox></v:shape></w:pict></w:r>`
  const added = [
    text('Figure ') +
      field('SEQ Figure', text('1')) +
      start(901, '_Ref1') +
      text(' site') +
      mark(5),
    box,
    '<w:pPr><w:shd w:val="clear" w:color="auto" w:fill="F5F5F5"/></w:pPr>' + text('Said') + mark(6),
    text('As ') +
      field('ADDIN ZOTERO_ITEM CSL_CITATION {}', text('(Doe') + mark(4) + text(' 2020)')) +
      text(' end'),
    text('See https://example.com/a') + mark(4),
    text('News!') + mark(4) + text(' [x](y)'),
    link('_Toc1') + link('_Ref1') + link('_Tab1'),
    start(902, '_Toc1') + start(903, '_Hlk1') + text('Target'),
  ]
  const xml = strFromU8(zip['word/document.xml']!)
  const body = /<w:body>/.exec(xml)!
  const at = body.index + body[0].length
  zip['word/document.xml'] = strToU8(
    xml.slice(0, at) +
      added.map((para) => `<w:p>${para}</w:p>`).join('') +
      xml.slice(at).replace('<w:tbl>', `${start(904, '_Tab1')}<w:tbl>`),
  )
  const path = join(tempDir(), 'marked.docx')
  writeFileSync(path, zipSync(zip))
  return path
}

const NOTE = {
  complaints: 'Customer complaints are counted per delivery',
  table: 'A footnote referenced from inside a table cell',
  agency: 'Agency costs include the agency margin',
}

it('Word to Markdown and text keep the notes marked in a caption, a text box and a citation', async () => {
  const input = markedEverywhere()
  const out = join(tempDir(), 'marked.md')
  expect((await run(['convert', input, '--to', 'md', '--out', out])).code).toBe(0)
  const markdown = readFileSync(out, 'utf8')
  const text = await plainText(input)
  for (const [written, mark, list] of [
    [markdown, (n: number) => `[^${n}]`, (n: number) => `[^${n}]: `],
    [text, (n: number) => `[${n}]`, (n: number) => `[${n}] `],
  ] as const) {
    expect(written).toContain(`Figure 1 site${mark(1)}\n`)
    expect(written).toContain(`Boxed${mark(2)}\n`)
    expect(written).toContain(`As (Doe 2020)${mark(3)} end\n`)
    expect(written).toContain(list(1) + NOTE.complaints)
    expect(written).toContain(list(2) + NOTE.table)
    expect(written).toContain(list(3) + NOTE.agency)
    expect(written).not.toMatch(/data-note/)
  }
  expect(markdown).toContain('See <https://example.com/a>[^3]')
  expect(markdown).toContain('News![^3] \\[x\\](y)')
})

it.each(['html', 'epub'])(
  'Word to %s links every note mark, one id a note, and links to internal bookmarks arrive',
  async (to) => {
    const out = join(tempDir(), `marked.${to}`)
    expect((await run(['convert', markedEverywhere(), '--to', to, '--out', out])).code).toBe(0)
    const bytes = readFileSync(out)
    const parts =
      to === 'html'
        ? [bytes.toString('utf8')]
        : Object.entries(unzipSync(bytes))
            .filter(([name]) => name.endsWith('.xhtml') && !name.endsWith('nav.xhtml'))
            .map(([, part]) => strFromU8(part))
    const html = parts.join('')
    const ids = [...html.matchAll(/ id="([^"]+)"/g)].map((match) => match[1]!)
    expect(new Set(ids).size).toBe(ids.length)
    for (const name of ['_Toc1', '_Ref1', '_Tab1']) {
      expect(ids).toContain(name)
      expect(html).toMatch(new RegExp(`href="[^"#]*#${name}"`))
    }
    expect(ids).not.toContain('_Hlk1')
    for (const n of [1, 2, 3]) expect(ids).toContain(`ref-${n}`)
    // cited in the citation and after the address, which it does not join
    expect(html.match(/href="[^"]*#note-3"/g)!.length).toBeGreaterThan(1)
    for (const words of Object.values(NOTE)) expect(html).toContain(words)
    expect(html).not.toMatch(/data-note/)
  },
)

const plainText = async (docx: string): Promise<string> => {
  const out = join(tempDir(), 'out.txt')
  expect((await run(['convert', docx, '--to', 'txt', '--out', out])).code).toBe(0)
  return readFileSync(out, 'utf8')
}

it('Word to text keeps paragraphs with text boxes, captions, form lines and notes', async () => {
  const fixture = (name: string) => plainText(join(__dirname, '../../../fixtures/docs', name))
  const boxes = await fixture('08-textboxes-shapes.docx')
  for (const words of ['The regional operations review covers', 'New!', 'Sidebar', 'CONFIDENTIAL'])
    expect(boxes).toContain(words)
  const fields = await fixture('28-fields-captions.docx')
  for (const words of ['Figure 1. The Leeds site at dusk', 'Table 1. Cost breakdown'])
    expect(fields).toContain(words)
  const forms = await fixture('29-content-controls-forms.docx')
  for (const words of ['Anna Kowalski', 'REF-2026-0419']) expect(forms).toContain(words)
  const notes = await fixture('12-footnotes-endnotes.docx')
  expect(notes).toContain('Cell with a footnote[6]')
  expect(notes).toMatch(/^\[1\] .*Output figures are net of rejects/m)
  expect(notes).toMatch(/^\[i\] /m)
})

it('Word to text leaves out a table deleted with Track Changes', async () => {
  const input = join(__dirname, '../../../fixtures/docs/12-footnotes-endnotes.docx')
  expect(await plainText(input)).toContain('Plain cell')
  const ops = join(tempDir(), 'ops.json')
  const out = join(tempDir(), 'tracked.docx')
  writeFileSync(ops, JSON.stringify([{ op: 'deleteBlocks', target: { nodeType: 'table' } }]))
  const args = ['docs', 'apply', input, '--ops', ops, '--track', '--author', 'Ann', '--out', out]
  expect((await run(args)).code).toBe(0)
  const text = await plainText(out)
  expect(text).toContain('Energy includes electricity')
  expect(text).not.toContain('Plain cell')
})

it.each(['html', 'md', 'txt', 'epub'])(
  'Word to %s leaves out hidden text and the notes whose marks are deleted or hidden, and warns',
  async (to) => {
    const out = join(tempDir(), `reviewed.${to}`)
    const result = await run(['convert', reviewed(), '--to', to, '--out', out, '--json'])
    expect(result.code).toBe(0)
    const bytes = readFileSync(out)
    const text =
      to === 'epub'
        ? Object.entries(unzipSync(bytes))
            .filter(([name]) => name.endsWith('.xhtml'))
            .map(([, part]) => strFromU8(part))
            .join('')
        : bytes.toString('utf8')
    expect(text).toContain('Plain cell')
    expect(text).toContain('7 Caption kept')
    expect(text).toContain('Nested cell')
    expect(text).not.toContain('HIDDEN')
    expect(text).not.toContain('Output figures are net of rejects')
    expect(text).not.toContain('Group Reporting Manual')
    expect(text).toContain('Energy includes electricity')
    expect(result.json().warnings).toContainEqual(
      expect.objectContaining({
        code: 'formatting_dropped',
        message: expect.stringContaining('hidden text'),
      }),
    )
  },
)

it('Word to EPUB writes its equations as MathML', async () => {
  const input = join(__dirname, '../../../fixtures/docs/16-equations.docx')
  const out = join(tempDir(), 'equations.epub')
  expect((await run(['convert', input, '--to', 'epub', '--out', out, '--json'])).code).toBe(0)
  const zip = unzipSync(readFileSync(out))
  // the text before the first Heading 1 is a chapter without equations
  expect(strFromU8(zip['OEBPS/chapter-2.xhtml']!)).toContain('<math')
  expect(strFromU8(zip['OEBPS/content.opf']!)).toMatch(/chapter-2\.xhtml"[^>]*properties="mathml"/)
})

it("a photo's camera data stays out of the HTML", async () => {
  const input = join(__dirname, '../../ooxml-repair/tests/fixtures/hidden-data.docx')
  const out = join(tempDir(), 'photo.html')
  const result = await run(['convert', input, '--to', 'html', '--out', out, '--json'])
  expect(result.code, result.stdout).toBe(0)
  const url = /data:image\/jpeg;base64,[\w+/=]+/.exec(readFileSync(out, 'utf8'))![0]
  expect(jpegMetadata(dataUrlBytes(url))).toBeNull()
})

async function linkedWord(name: string, part: string, change: (xml: string) => string) {
  const zip = unzipSync(readFileSync(join(__dirname, '../../../fixtures/docs', name + '.docx')))
  const rels = 'word/_rels/' + part + '.xml.rels'
  const xml = 'word/' + part + '.xml'
  zip[xml] = strToU8(change(strFromU8(zip[xml]!)))
  zip[rels] = strToU8(
    strFromU8(zip[rels]!)
      .replace(/\/>$/, '></Relationships>')
      .replace(
        '</Relationships>',
        '<Relationship Id="click" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://example.org/ref" TargetMode="External"/></Relationships>',
      ),
  )
  const input = join(tempDir(), 'links.docx')
  writeFileSync(input, zipSync(zip))
  const result: Record<string, string> = {}
  for (const to of ['html', 'md', 'epub']) {
    const out = input + '.' + to
    expect((await run(['convert', input, '--to', to, '--out', out])).code).toBe(0)
    result[to] =
      to === 'epub'
        ? Object.entries(unzipSync(readFileSync(out)))
            .filter(([key]) => key.endsWith('.xhtml'))
            .map(([, bytes]) => strFromU8(bytes))
            .join('')
        : readFileSync(out, 'utf8')
  }
  return result
}
it('exports links and emphasis across note paragraphs', async () => {
  for (const kind of ['footnote', 'endnote']) {
    const result = await linkedWord('12-footnotes-endnotes', kind + 's', (xml) =>
      xml.replace(
        new RegExp('(<w:' + kind + ' w:id="1"[^>]*>)[\\s\\S]*?</w:' + kind + '>'),
        '$1<w:p><w:hyperlink r:id="click"><w:r><w:rPr><w:b/></w:rPr><w:t>Example</w:t></w:r></w:hyperlink></w:p><w:p><w:r><w:rPr><w:i/></w:rPr><w:t>Mo</w:t></w:r><w:r><w:rPr><w:i/></w:rPr><w:t xml:space="preserve">re </w:t></w:r><w:r><w:t>words</w:t></w:r></w:p></w:' +
          kind +
          '>',
      ),
    )
    for (const html of [result.html!, result.epub!])
      expect(html.match(/href="https:\/\/example.org\/ref"[^>]*>.*?More/s)?.[0]).toMatch(
        /<strong>Example<\/strong>.*<br.*<em>More/s,
      )
    expect(result.md).toContain('[**Example**](https://example.org/ref)\n\n    *More* words')
  }
})
it('exports clickable Word pictures', async () => {
  for (const [name, tag] of [
    ['06-images-inline', 'wp:docPr'],
    ['07-images-floating', 'pic:cNvPr'],
    ['06-images-inline', ''],
  ] as const) {
    const result = await linkedWord(name, 'document', (xml) =>
      tag
        ? xml.replace(
            new RegExp('(<' + tag + ' [^>]*)/>'),
            '$1><a:hlinkClick r:id="click"/></' + tag + '>',
          )
        : xml.replace(
            /<w:r>(?:(?!<\/w:r>)[\s\S])*?<w:drawing>[\s\S]*?<\/w:r>/,
            '<w:hyperlink r:id="click">$&</w:hyperlink>',
          ),
    )
    for (const html of [result.html!, result.epub!])
      expect(html.match(/<a [^>]*href="https:\/\/example.org\/ref"[^>]*><img/)?.[0]).toContain(
        'target="_blank" rel="noopener noreferrer"',
      )
    expect(result.md?.includes('](https://example.org/ref)')).toBe(true)
  }
})

it('exports Word grid positions, field links and direction', async () => {
  const para = (text: string) => `<w:p><w:pPr><w:bidi/></w:pPr><w:r><w:t>${text}</w:t></w:r></w:p>`
  const cell = (text: string, props = '') => `<w:tc><w:tcPr>${props}</w:tcPr>${para(text)}</w:tc>`
  const field = (href: string) =>
    `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText> HYPERLINK &quot;${href}&quot; </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>Invoice</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>`
  const result = await linkedWord('12-footnotes-endnotes', 'document', (xml) =>
    xml.replace(
      /<w:body>[\s\S]*?<\/w:body>/,
      `<w:body>${para('Intro')}<w:tbl><w:tblPr><w:bidiVisual/></w:tblPr>
  <w:tblGrid>${'<w:gridCol w:w="2000"/>'.repeat(3)}</w:tblGrid>
  <w:tr>${cell('A', '<w:gridSpan w:val="2"/><w:vMerge w:val="restart"/>')}${cell('100')}</w:tr>
  <w:tr>${cell('', '<w:gridSpan w:val="2"/><w:vMerge/>')}${cell('300')}</w:tr>
  <w:tr><w:trPr><w:gridBefore w:val="2"/></w:trPr>${cell('400')}</w:tr>
  <w:tr><w:tc><w:p>${field('https://example.org/file')}${field('javascript:bad')}</w:p></w:tc>${cell('B')}${cell('C')}</w:tr></w:tbl></w:body>`,
    ),
  )
  for (const html of [result.html!, result.epub!]) {
    for (const attr of [
      'colspan="2"',
      'rowspan="2"',
      '<table dir="rtl"',
      '<p dir="rtl"',
      'href="https://example.org/file"',
    ])
      expect.soft(html.includes(attr), attr).toBe(true)
    expect.soft(html).toMatch(/<td[^>]*dir="rtl"/)
  }
  for (const text of Object.values(result)) expect(text).not.toContain('javascript:')
  expect.soft(result.md).toContain('[Invoice](https://example.org/file)')
  for (const n of ['300', '400']) expect.soft(result.md).toMatch(new RegExp('\\| *\\| *\\| *' + n))
})

async function throughWord(source: string) {
  const dir = tempDir()
  const input = join(dir, 'input.md')
  const word = join(dir, 'draft.docx')
  const output = join(dir, 'output.md')
  writeFileSync(input, source)
  expect((await run(['convert', input, '--to', 'docx', '--out', word])).code).toBe(0)
  expect((await run(['convert', word, '--to', 'md', '--out', output])).code).toBe(0)
  return readFileSync(output, 'utf8').trim()
}

it('table links and badge destinations survive Word', async () => {
  const text = await throughWord(
    '| [![Meter](https://meter.example/icon.svg)](https://meter.example/live) |\n| --- |\n| [Manual](https://meter.example/help) |',
  )
  expect(text).toContain('Meter')
  expect(text).toContain('](https://meter.example/live)')
  expect(text).toContain('[Manual](https://meter.example/help)')
})

it('inline code keeps its text and enclosing link through Word', async () => {
  const text = 'Try `a_b` or [`x<y`](https://meter.example/api) and **`z`**.'
  expect(await throughWord(text)).toBe(text)
})
