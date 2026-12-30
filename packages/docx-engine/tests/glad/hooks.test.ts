// SPDX-License-Identifier: Apache-2.0
// What a call of ours in upstream's files gives a person, where no other test turns red when an
// update of the engine takes that call away (UPSTREAM.md).
import { describe, expect, it } from 'vitest'
import { inlineEqFieldResults } from '../../src/eq-field'
import { generateTableModelXml, patchTableCellTexts, patchTextboxParas } from '../../src/generate'
import { LINKED_PICTURE_PLACEHOLDER, parseDocx, readSections } from '../../src/index'
import { buildDocx, IMAGE_PARAGRAPH_XML, type BuildDocxOptions } from '../helpers/build-docx'

const OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006'
const open = async (options: BuildDocxOptions) => parseDocx(await buildDocx(options))
const p = (text: string) => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`

describe('tracked changes', () => {
  it('a paragraph another program wrapped whole in an insertion is text that can be edited', async () => {
    const { blocks } = await open({
      bodyXml: `<w:ins w:id="1" w:author="A">${p('new')}</w:ins>${p('old')}`,
    })
    expect(blocks[0]!.runs).toMatchObject([{ text: 'new', ins: { author: 'A' } }])
    expect(blocks[0]!.blockRevision).toBeUndefined()
    expect(blocks[1]!.runs![0]!.ins).toBeUndefined()
  })

  it('a new table keeps the deletion of a cell paragraph’s mark', () => {
    const richParas = [{ runs: [{ text: 'one' }], paraMarkDel: { author: 'A' } }, { runs: [] }]
    const xml = generateTableModelXml({ rows: [[{ paras: ['one'], richParas }]] })
    expect(xml).toMatch(/<w:p><w:pPr><w:rPr><w:del [^>]*w:author="A"/)
  })

  it('a table whose look was changed knows the look it had', async () => {
    const shade = (fill: string) => `<w:shd w:val="clear" w:color="auto" w:fill="${fill}"/>`
    const change = `<w:tcPrChange w:id="1" w:author="A"><w:tcPr>${shade('00FF00')}</w:tcPr></w:tcPrChange>`
    const { blocks } = await open({
      bodyXml: `<w:tbl><w:tr><w:tc><w:tcPr>${shade('FF0000')}${change}</w:tcPr>${p('a')}</w:tc></w:tr></w:tbl>`,
    })
    const { rows, before } = blocks[0]!.table!
    expect([rows, before?.rows].map((look) => look?.[0]![0]!.fill)).toEqual(['FF0000', '00FF00'])
  })

  it('a section that was continuous before a change starts on a new page now', async () => {
    const change =
      '<w:sectPrChange w:id="1" w:author="A"><w:sectPr><w:type w:val="continuous"/></w:sectPr></w:sectPrChange>'
    const parsed = await open({
      bodyXml: `<w:p><w:pPr><w:sectPr>${change}</w:sectPr></w:pPr></w:p>${p('a')}`,
    })
    expect(readSections(parsed)[0]!.startType).toBe('nextPage')
  })

  it('a paragraph taken off its list knows that it had no list indent before a change', async () => {
    const old =
      '<w:pPr><w:pStyle w:val="ListParagraph"/><w:numPr><w:numId w:val="0"/></w:numPr></w:pPr>'
    const { blocks } = await open({
      bodyXml: `<w:p><w:pPr><w:pPrChange w:id="1" w:author="A">${old}</w:pPrChange></w:pPr><w:r><w:t>a</w:t></w:r></w:p>`,
    })
    expect(blocks[0]!.pPrChangeInfo!.old).toMatchObject({ indentLeft: 0, indentFirstLine: 0 })
  })

  it('the text of an equation field keeps the format it has, not half of an older one', () => {
    const rPr =
      '<w:rPr><w:b/><w:rPrChange w:id="1" w:author="A"><w:rPr><w:i/></w:rPr></w:rPrChange></w:rPr>'
    const run = (xml: string) => `<w:r>${rPr}${xml}</w:r>`
    const field =
      run('<w:fldChar w:fldCharType="begin"/>') +
      run('<w:instrText>EQ \\f(1,2)</w:instrText>') +
      run('<w:fldChar w:fldCharType="end"/>')
    expect(inlineEqFieldResults(field)).toMatch(
      new RegExp(`^<w:r>${rPr}<w:t[^>]*>[^<]+</w:t></w:r>$`),
    )
  })
})

it('a picture in a paragraph taken off its list stands at the margin', async () => {
  const style =
    '<w:style w:type="paragraph" w:styleId="In"><w:name w:val="In"/><w:pPr><w:ind w:left="720"/></w:pPr></w:style>'
  const picture = (numPr: string) =>
    IMAGE_PARAGRAPH_XML.replace('<w:p>', `<w:p><w:pPr><w:pStyle w:val="In"/>${numPr}</w:pPr>`)
  const { blocks } = await open({
    bodyXml: picture('') + picture('<w:numPr><w:numId w:val="0"/></w:numPr>'),
    extraStylesXml: style,
    withImage: true,
  })
  expect(blocks.slice(0, 2).map((block) => block.imageParagraphIndentLeft)).toEqual([
    720,
    undefined,
  ])
})

describe('a table cell that is written again keeps', () => {
  const char = (type: string) => `<w:r><w:fldChar w:fldCharType="${type}"/></w:r>`
  const code = (text: string) =>
    `<w:r><w:instrText xml:space="preserve"> ${text} </w:instrText></w:r>`
  const text = (t: string) => `<w:r><w:t>${t}</w:t></w:r>`
  /** the paragraphs of a cell as the model writes them */
  const again = async (...paras: string[]) => {
    const cell = paras.map((runs) => `<w:p>${runs}</w:p>`).join('')
    const { blocks } = await open({
      bodyXml: `<w:tbl><w:tblGrid><w:gridCol w:w="4000"/></w:tblGrid><w:tr><w:tc>${cell}</w:tc></w:tr></w:tbl>`,
    })
    return generateTableModelXml(blocks[0]!.table!)
  }
  const fieldOf = (xml: string) =>
    [
      ...xml.matchAll(
        /fldCharType="(\w+)"|<w:instrText[^>]*> ?([^<]*?) ?<|<w:t[ >][^<]*?>?([^<>]+)<\/w:t>/g,
      ),
    ].map((m) => m[1] ?? m[2] ?? m[3])

  it('a field that has no result', async () => {
    const xml = await again(text('a') + char('begin') + code('EQ \\z') + char('end') + text('b'))
    expect(fieldOf(xml)).toEqual(['a', 'begin', 'EQ \\z', 'end', 'b'])
  })

  it('a field whose result, or whose code, runs on into the next paragraph', async () => {
    const result = await again(
      text('a') + char('begin') + code('FORMTEXT') + char('separate') + text('b'),
      text('c') + char('end'),
    )
    expect(fieldOf(result)).toEqual(['a', 'begin', 'FORMTEXT', 'separate', 'b', 'c', 'end'])
    const inCode = await again(text('a') + char('begin') + code('IF x'), char('end'))
    expect(fieldOf(inCode)).toEqual(['a', 'begin', 'IF x', 'end'])
  })

  it('the format of the code of a citation', async () => {
    const bold =
      '<w:r><w:rPr><w:b/></w:rPr><w:instrText xml:space="preserve"> CITATION x </w:instrText></w:r>'
    const xml = await again(char('begin') + bold + char('separate') + text('(X)') + char('end'))
    expect(xml).toContain(bold)
  })

  it('a reference without a result, as one that shows no words', async () => {
    const ref = '<w:fldSimple w:instr=" REF hidden "/>'
    const { blocks } = await open({ bodyXml: `<w:p>${text('a')}${ref}</w:p>` })
    expect(blocks[0]!.runs!.map((run) => run.text)).toEqual(['a', ''])
    expect(await again(text('a') + ref)).toContain(ref)
  })

  it('a footnote that stands in the result of a field', async () => {
    const note = '<w:r><w:footnoteReference w:id="2"/></w:r>'
    const xml = await again(
      char('begin') + code('QUOTE x') + char('separate') + text('b') + note + char('end'),
    )
    expect(xml).toContain('<w:footnoteReference w:id="2"/>')
  })
})

it('a row left alone keeps its bytes when its table is written again', () => {
  const row = (text: string) =>
    `<w:tr w:rsidR="00A1B2C3"><w:tc><w:tcPr><w:tcW w:w="4000" w:type="dxa"/></w:tcPr>${p(text)}</w:tc></w:tr>`
  const grid = '<w:tblPr/><w:tblGrid><w:gridCol w:w="4000"/></w:tblGrid>'
  const xml = generateTableModelXml(
    { rows: [[{ paras: ['new'] }], [{ paras: ['b'] }]], keepRows: [null, 1] },
    `<w:tbl>${grid}${row('a')}${row('b')}</w:tbl>`,
  )
  expect(xml).toContain('new')
  expect(xml).toContain(row('b'))
  expect(xml).not.toContain(row('a'))
})

it('a cell written without the paragraphs it had takes a new style and a tracked paragraph mark', () => {
  const xml = patchTableCellTexts(`<w:tbl><w:tr><w:tc>${p('a')}</w:tc></w:tr></w:tbl>`, [
    [
      [
        {
          runs: [{ text: 'b' }],
          format: { styleId: 'Quote' },
          original: {},
          marks: { del: { author: 'A' } },
        },
      ],
    ],
  ])
  expect(xml).toContain('<w:pStyle w:val="Quote"/>')
  expect(xml).toMatch(/<w:rPr><w:del [^>]*w:author="A"/)
})

it('an edit in one of two text boxes of a drawing changes the copy of that box for old readers only', () => {
  const box = (text: string) => `<w:txbxContent>${p(text)}</w:txbxContent>`
  const both = (...texts: string[]) => texts.map(box).join('')
  const drawing = (choice: string, copy: string) =>
    `<mc:AlternateContent><mc:Choice>${choice}</mc:Choice><mc:Fallback>${copy}</mc:Fallback></mc:AlternateContent>`
  const now = patchTextboxParas(drawing(both('one', 'two'), both('one', 'two')), {
    byIndex: [null, [{ runs: [{ text: 'new' }] }]],
  })
  expect(now.match(/one|two|new/g)).toEqual(['one', 'new', 'one', 'new'])
})

it('an edit in a text box that also holds a table changes that paragraph only', () => {
  const table = `<w:tbl><w:tr><w:tc>${p('cell')}</w:tc></w:tr></w:tbl>`
  const box = (...parts: string[]) => `<w:txbxContent>${parts.join('')}</w:txbxContent>`
  const now = patchTextboxParas(box(table, p('first'), p('second')), {
    byIndex: [[null, { runs: [{ text: 'new' }] }]],
  })
  expect(now.match(/(?<=<w:t[ >][^<]*?>?)[a-z]+(?=<\/w:t>)/g)).toEqual(['cell', 'first', 'new'])
  expect(now.startsWith(box(table, p('first')).replace('</w:txbxContent>', ''))).toBe(true)
})

it('the hidden words of a field over two paragraphs are known, so that an export leaves them out', async () => {
  const char = (type: string) => `<w:r><w:fldChar w:fldCharType="${type}"/></w:r>`
  const code = (text: string) =>
    `<w:r><w:instrText xml:space="preserve">${text}</w:instrText></w:r>`
  const hidden = '<w:r><w:rPr><w:vanish/></w:rPr><w:t>SECRET</w:t></w:r>'
  const { blocks } = await open({
    bodyXml:
      `<w:p>${hidden}${char('begin')}${code(' ADDIN one ')}</w:p>` +
      `<w:p>${code('two ')}${char('separate')}<w:r><w:t>seen</w:t></w:r>${char('end')}</w:p>`,
  })
  expect(blocks[1]!.previewText).toBe('SECRETseen')
  expect(blocks[1]!.leftOut).toMatchObject([{ text: 'SECRET', hidden: true }])
})

it('a header with only a floating picture shows it', async () => {
  const offset = '<wp:posOffset>0</wp:posOffset>'
  const { hfParts } = await open({
    bodyXml: p('a'),
    headerXml: IMAGE_PARAGRAPH_XML.replace(
      '<wp:inline>',
      `<wp:anchor><wp:positionV relativeFrom="paragraph">${offset}</wp:positionV>`,
    ).replace('</wp:inline>', '</wp:anchor>'),
    headerRelsXml: `<Relationship Id="rId10" Type="${OFFICE}/relationships/image" Target="media/image1.png"/>`,
    withImage: true,
  })
  const [line] = Object.values(hfParts!)[0]!.paras
  expect(line!.anchors![0]!.image!.dataUrl).toMatch(/^data:image\/png;base64,/)
})

it('a text box in a table row of a header stands at that row', async () => {
  const box =
    '<w:r><w:drawing><wp:anchor><wp:positionH relativeFrom="column"><wp:posOffset>0</wp:posOffset></wp:positionH>' +
    '<wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV><wp:extent cx="952500" cy="190500"/><wp:wrapNone/>' +
    '<a:graphic><a:graphicData><wps:wsp><wps:spPr/><wps:txbx><w:txbxContent>' +
    `${p('box')}</w:txbxContent></wps:txbx><wps:bodyPr/></wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r>`
  const row = (cell: string) => `<w:tr><w:tc>${cell}</w:tc></w:tr>`
  const { hfParts } = await open({
    bodyXml: p('a'),
    headerXml: `${p('first')}<w:tbl>${row(p('one'))}${row(`<w:p>${box}</w:p>`)}</w:tbl>${p('last')}`,
  })
  const paras = Object.values(hfParts!)[0]!.paras
  expect(paras.find((para) => para.box)!.box!.anchorPara).toBe(2)
})

it('the hidden words of a note are known, so that an export leaves them out', async () => {
  const note = '<w:r><w:t>seen</w:t></w:r><w:r><w:rPr><w:vanish/></w:rPr><w:t>SECRET</w:t></w:r>'
  const { footnotes } = await open({
    bodyXml: '<w:p><w:r><w:footnoteReference w:id="2"/></w:r></w:p>',
    extraRels: `<Relationship Id="rId40" Type="${OFFICE}/relationships/footnotes" Target="footnotes.xml"/>`,
    extraParts: [
      {
        path: 'word/footnotes.xml',
        xml:
          '<w:footnotes xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
          `<w:footnote w:id="2"><w:p>${note}</w:p></w:footnote></w:footnotes>`,
        contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml',
      },
    ],
  })
  expect(footnotes![0]!.leftOut).toMatchObject([{ text: 'SECRET', hidden: true }])
})

it('a linked picture beside text, in a cell or in a header shows a stand-in and never its address', async () => {
  const link = (id: string) =>
    `<Relationship Id="${id}" Type="${OFFICE}/relationships/image" Target="https://example.com/seen.png" TargetMode="External"/>`
  const rel = link('rId10') + link('rId11')
  const beside = IMAGE_PARAGRAPH_XML.replace('<w:p>', '<w:p><w:r><w:t>text</w:t></w:r>')
  const cell = `<w:tbl><w:tr><w:tc>${beside}</w:tc></w:tr></w:tbl>`
  const { blocks, hfParts } = await open({
    bodyXml: beside.replace('rId10', 'rId11') + cell,
    extraRels: rel,
    headerXml: cell,
    headerRelsXml: rel,
  })
  const places = [blocks[0]!.runs, blocks[1]!.table, Object.values(hfParts!)[0]!.paras]
  for (const place of places) {
    expect(JSON.stringify(place)).toContain(LINKED_PICTURE_PLACEHOLDER)
    expect(JSON.stringify(place)).not.toContain('example.com')
  }
})

describe('a picture of Word 97 to 2003 that stands in a rectangle and is sized in inches', () => {
  const rect = '<v:rect style="width:1in;height:.5in"><v:imagedata r:id="rId10"/></v:rect>'
  const picture = `<w:r><w:pict>${rect}</w:pict></w:r>`
  const object = `<w:r><w:object>${rect}<o:OLEObject Type="Embed" ProgID="Excel.Sheet.12" r:id="rId11"/></w:object></w:r>`
  const rel =
    '<Relationship Id="rId10" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image1.png"/>'

  it('has its size as the picture of an object, beside text and in a header', async () => {
    const doc = await open({
      bodyXml: `<w:p>${object}</w:p><w:p><w:r><w:t>text</w:t></w:r>${picture}</w:p>`,
      withImage: true,
      headerXml: `<w:p>${picture}</w:p>`,
      headerRelsXml: rel,
    })
    const [alone, beside] = doc.blocks
    expect(alone).toMatchObject({ imageWidthPx: 96, imageHeightPx: 48 })
    const inline = beside!.runs!.find((run) => run.image)!.image
    expect(inline).toMatchObject({ widthPx: 96, heightPx: 48 })
    expect(Object.values(doc.hfParts!)[0]!.images).toMatchObject([{ widthPx: 96, heightPx: 48 }])
  })
})
