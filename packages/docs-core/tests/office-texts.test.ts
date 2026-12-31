// SPDX-License-Identifier: Apache-2.0
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { buildChartWorkbookXlsxBase64 } from '@gladoffice/docx-engine'
import { officeTexts, writeOfficeTexts } from '../src/office-texts'

const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const NS = [
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"',
  'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"',
  'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"',
  'xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"',
  'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"',
  'xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"',
  'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"',
  'xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart"',
  'xmlns:dgm="http://schemas.openxmlformats.org/drawingml/2006/diagram"',
  `xmlns:r="${R}"`,
].join(' ')

const rels = (...list: [id: string, type: string, target: string][]) =>
  `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list
    .map(
      ([id, type, target]) => `<Relationship Id="${id}" Type="${R}/${type}" Target="${target}"/>`,
    )
    .join('')}</Relationships>`
const pack = (parts: Record<string, string>) =>
  zipSync(
    Object.fromEntries(
      Object.entries({
        '[Content_Types].xml': `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/></Types>`,
        ...parts,
      }).map(([name, xml]) => [name, strToU8(xml)]),
    ),
  )
const word = (
  body: string,
  more: Record<string, string> = {},
  links: [string, string, string][] = [],
) =>
  pack({
    '_rels/.rels': rels(['r1', 'officeDocument', 'word/document.xml']),
    'word/document.xml': `${HEAD}<w:document ${NS}><w:body>${body}<w:sectPr/></w:body></w:document>`,
    'word/_rels/document.xml.rels': rels(...links),
    ...more,
  })
const part = (bytes: Uint8Array, name = 'word/document.xml') => strFromU8(unzipSync(bytes)[name]!)
const run = (text: string, format = '') =>
  `<w:r>${format && `<w:rPr>${format}</w:rPr>`}<w:t xml:space="preserve">${text}</w:t></w:r>`
const control = (inner: string, settings = '') =>
  `<w:sdt><w:sdtPr>${settings}</w:sdtPr><w:sdtContent>${inner}</w:sdtContent></w:sdt>`
const para = (inner: string) => `<w:p>${inner}</w:p>`
const field = (type: string) => `<w:r><w:fldChar w:fldCharType="${type}"/></w:r>`
const code = (text: string) => `<w:r><w:instrText xml:space="preserve">${text}</w:instrText></w:r>`

/** every text in capitals, its marks as they were */
async function shouted(bytes: Uint8Array, lang = 'fr', kind: 'docx' | 'pptx' = 'docx') {
  const { texts } = await officeTexts(bytes, kind)
  const given = Object.fromEntries(texts.map(({ id, text }) => [id, text.toUpperCase()]))
  return writeOfficeTexts(bytes, kind, given, lang)
}
const textsOf = async (bytes: Uint8Array, kind: 'docx' | 'pptx' = 'docx') =>
  (await officeTexts(bytes, kind)).texts.map(({ place, text }) => [place, text])

const box = (text: string) =>
  `<w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing><wp:inline><wp:extent cx="9" cy="9"/><wp:docPr id="7" name="Box" descr="A &quot;box&quot;"/><a:graphic><a:graphicData uri="x"><w:txbxContent>${para(run(text))}</w:txbxContent></a:graphicData></a:graphic></wp:inline></w:drawing></mc:Choice><mc:Fallback><w:pict><w:txbxContent>${para(run(text))}</w:txbxContent></w:pict></mc:Fallback></mc:AlternateContent></w:r>`

const full = () =>
  word(
    para(run('Body')) +
      `<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="9000"/></w:tblGrid><w:tr><w:tc>${para(run('Cell'))}</w:tc></w:tr></w:tbl>` +
      para(run('Around ') + box('In the box')) +
      para(run('2024') + '<w:r><w:drawing><c:chart r:id="c1"/></w:drawing></w:r>'),
    {
      'word/header1.xml': `${HEAD}<w:hdr ${NS}>${para(run('Head'))}</w:hdr>`,
      'word/footnotes.xml': `${HEAD}<w:footnotes ${NS}><w:footnote w:id="2">${para('<w:r><w:footnoteRef/></w:r>' + run(' A note'))}</w:footnote></w:footnotes>`,
      'word/charts/chart1.xml': `${HEAD}<c:chartSpace ${NS}><c:title><c:tx><c:rich><a:p><a:r><a:rPr lang="en-US"/><a:t>Sales</a:t></a:r></a:p></c:rich></c:tx></c:title></c:chartSpace>`,
    },
    [
      ['h1', 'header', 'header1.xml'],
      ['n1', 'footnotes', 'footnotes.xml'],
      ['c1', 'chart', 'charts/chart1.xml'],
    ],
  )

describe('a Word file', () => {
  it("a Word file's texts come from the body, tables, headers, notes, text boxes and alt text", async () => {
    expect(await textsOf(full())).toEqual([
      ['text', 'Body'],
      ['table', 'Cell'],
      ['text', 'Around'],
      ['textBox', 'In the box'],
      ['chart', 'Sales'],
      ['header', 'Head'],
      ['footnote', 'A note'],
      ['altText', 'A "box"'],
    ])
    const out = await shouted(full())
    expect((await textsOf(out)).map(([, text]) => text)).toEqual(
      (await textsOf(full())).map(([, text]) => text!.toUpperCase()),
    )
    expect(part(out)).toContain('descr="A &quot;BOX&quot;"')
    expect(part(out)).toContain('<w:t xml:space="preserve">2024</w:t>')
  })

  it('bold, links, note marks, fields, equations and comment anchors survive a translation', async () => {
    const line = para(
      run('Read ', '<w:lang w:val="en-US"/>') +
        run('this ') +
        run('now', '<w:b/>') +
        '<w:commentRangeStart w:id="1"/>' +
        `<w:hyperlink r:id="x">${run('here', '<w:color w:val="0000FF"/>')}</w:hyperlink>` +
        '<w:commentRangeEnd w:id="1"/><w:r><w:commentReference w:id="1"/></w:r>' +
        '<w:r><w:footnoteReference w:id="2"/></w:r>' +
        run(' page ') +
        field('begin') +
        code(' PAGE ') +
        field('separate') +
        run('3') +
        field('end') +
        run(' is ') +
        '<m:oMath><m:r><m:t>x</m:t></m:r></m:oMath>' +
        field('begin') +
        code(' HYPERLINK "http://a.b" ') +
        field('separate') +
        run('site') +
        field('end') +
        run('.'),
    )
    const file = word(line)
    const { texts } = await officeTexts(file, 'docx')
    expect(texts[0]!.text).toBe(
      '<1>Read this </1><2>now</2><3/><4>here</4><5/><6/><7/><8> page </8><9/><10> is </10><11/><12>site</12><13>.</13>',
    )
    const moved =
      '<12>le site</12> <2>vite</2><1> lire </1><3/><4>ici</4><5/><6/><7/><8> page </8><9/><10> est </10><11/><13>.</13>'
    const xml = part(await writeOfficeTexts(file, 'docx', { [texts[0]!.id]: moved }, 'fr'))
    for (const kept of [
      '<w:rPr><w:b/></w:rPr><w:t xml:space="preserve">vite</w:t>',
      '<w:hyperlink r:id="x"><w:r><w:rPr><w:color w:val="0000FF"/></w:rPr><w:t xml:space="preserve">ici</w:t></w:r></w:hyperlink><w:commentRangeEnd',
      '<w:r><w:footnoteReference w:id="2"/></w:r>',
      `${code(' PAGE ')}${field('separate')}${run('3')}${field('end')}`,
      '<m:oMath><m:r><m:t>x</m:t></m:r></m:oMath>',
      `${code(' HYPERLINK "http://a.b" ')}${field('separate')}${run('le site ')}${field('end')}`,
    ])
      expect(xml).toContain(kept)
    expect(xml.indexOf('HYPERLINK')).toBeLessThan(xml.indexOf('vite'))
  })

  it('tracked insertions stay insertions and deleted text is not offered', async () => {
    const file = word(
      para(
        run('Old ') +
          '<w:del w:id="1" w:author="A"><w:r><w:delText>gone</w:delText></w:r></w:del>' +
          `<w:ins w:id="2" w:author="A">${run('new')}</w:ins>`,
      ),
    )
    expect(await textsOf(file)).toEqual([['text', '<1>Old </1><2/><3>new</3>']])
    const xml = part(await shouted(file))
    expect(xml).toContain(`<w:ins w:id="2" w:author="A">${run('NEW')}</w:ins>`)
    expect(xml).toContain('<w:delText>gone</w:delText>')
  })

  it('a table of contents reads as its headings', async () => {
    const entry = (text: string, before = '', after = '') =>
      para(
        before +
          `<w:hyperlink w:anchor="a">${run(text)}<w:r><w:tab/></w:r>${field('begin')}${code('PAGEREF a')}${field('separate')}${run('1')}${field('end')}</w:hyperlink>` +
          after,
      )
    const file = word(
      entry('One', field('begin') + code('TOC \\o') + field('separate')) +
        entry('Two') +
        para(field('end')) +
        para(run('One')),
    )
    expect(await textsOf(file)).toEqual([
      ['text', 'One'],
      ['text', 'Two'],
      ['text', 'One'],
    ])
    const xml = part(await shouted(file))
    expect(xml.match(/fldCharType="begin"/g)).toHaveLength(3)
    expect(xml).toContain(`${run('TWO')}<w:r><w:tab/></w:r>${field('begin')}`)
  })

  it('the copy of a text box for older versions of Word gets the same text', async () => {
    const xml = part(await shouted(full()))
    expect(xml.match(/IN THE BOX/g)).toHaveLength(2)
    expect(xml).toContain('AROUND ')
    expect(xml).not.toContain('In the box')
  })

  it('a copy follows its original only, and a body text like it leaves it alone', async () => {
    const file = word(para(run('Bank')) + para(box('Bank')))
    const { texts } = await officeTexts(file, 'docx')
    const body = texts.find(({ place }) => place === 'text')!
    const xml = part(await writeOfficeTexts(file, 'docx', { [body.id]: 'Banque' }, 'fr'))
    expect(xml.match(/Banque/g)).toHaveLength(1)
    expect(xml.match(/>Bank</g)).toHaveLength(2)
  })

  it('a text box deleted with Track Changes, and a field over two paragraphs, stay', async () => {
    const file = word(
      para(run('Kept') + `<w:del w:id="1">${box('Redacted')}</w:del>`) +
        para(field('begin') + code('REF a') + field('separate') + run('First')) +
        para(run('Second') + field('end') + run('after')),
    )
    expect(await textsOf(file)).toEqual([
      ['text', 'Kept'],
      ['text', 'after'],
    ])
  })

  it('a content control in a line is translated in its place', async () => {
    const file = word(
      para(run('Name: ') + control(run('first ') + run('name'), '<w:id w:val="9"/><w:text/>')) +
        para(control(run('Whole line'))),
    )
    expect(await textsOf(file)).toEqual([
      ['text', '<1>Name: </1><2>first name</2>'],
      ['text', 'Whole line'],
    ])
    expect((await officeTexts(file, 'docx')).controls).toBe(false)
    const xml = part(
      await writeOfficeTexts(file, 'docx', { 'document/1': '<2>Vorname</2><1>: Name</1>' }, 'de'),
    )
    expect(xml).toContain(
      '<w:sdt><w:sdtPr><w:id w:val="9"/><w:text/></w:sdtPr><w:sdtContent><w:r><w:t xml:space="preserve">Vorname</w:t></w:r></w:sdtContent></w:sdt><w:r>',
    )
    await expect(
      writeOfficeTexts(file, 'docx', { 'document/1': '<1>Name</1><2></2>' }, 'de'),
    ).rejects.toThrow(/marks/)
  })

  it('words put apart from a content control stand beside it, not in a second one', async () => {
    const file = word(
      para(control(run('Ada'), '<w:id w:val="9"/>') + '<w:r><w:tab/></w:r>' + run('Signed')),
    )
    const [text] = (await officeTexts(file, 'docx')).texts
    expect(text!.text).toBe('<1>Ada</1><2/><3>Signed</3>')
    const xml = part(
      await writeOfficeTexts(file, 'docx', { [text!.id]: '<1>Ada</1><2/> <3>Signé</3>' }, 'fr'),
    )
    expect(xml.match(/<w:sdt>/g)).toHaveLength(1)
    expect(xml).toMatch(/<w:tab\/>.*> <.*Signé/)
  })

  it('comments are translated, their authors and ids kept', async () => {
    const comments = `${HEAD}<w:comments ${NS}><w:comment w:id="3" w:author="Ada">${para('<w:r><w:annotationRef/></w:r>' + run('Too long'))}</w:comment></w:comments>`
    const file = word(para(run('Body')), { 'word/comments.xml': comments }, [
      ['c', 'comments', 'comments.xml'],
    ])
    expect(await textsOf(file)).toEqual([
      ['text', 'Body'],
      ['comment', 'Too long'],
    ])
    const out = part(await shouted(file), 'word/comments.xml')
    expect(out).toContain('w:id="3" w:author="Ada"')
    expect(out).toMatch(/<w:annotationRef\/>.*TOO LONG/)
  })

  it("a chart's categories and series names go into the chart and its workbook", async () => {
    const text = (f: string, ...values: string[]) =>
      `<c:strRef><c:f>${f}</c:f><c:strCache><c:ptCount val="${values.length}"/>${values
        .map((value, i) => `<c:pt idx="${i}"><c:v>${value}</c:v></c:pt>`)
        .join('')}</c:strCache></c:strRef>`
    const ser = (i: number, name: string, column: string) =>
      `<c:ser><c:idx val="${i}"/><c:order val="${i}"/><c:tx>${text(`Sheet1!$${column}$1`, name)}</c:tx><c:cat>${text('Sheet1!$A$2:$A$3', 'North &amp; co', '2024')}</c:cat><c:val><c:numRef><c:f>Sheet1!$${column}$2:$${column}$3</c:f><c:numCache><c:ptCount val="2"/><c:pt idx="0"><c:v>1</c:v></c:pt><c:pt idx="1"><c:v>2</c:v></c:pt></c:numCache></c:numRef></c:val></c:ser>`
    const chart = (series: string) =>
      `${HEAD}<c:chartSpace ${NS}><c:chart><c:plotArea>${series}</c:plotArea></c:chart><c:externalData r:id="b1"/></c:chartSpace>`
    const book = await buildChartWorkbookXlsxBase64(
      ['North & co', '2024'],
      [
        { name: 'Sales', values: [1, 2] },
        { name: 'Costs', values: [1, 2] },
      ],
    )
    const withChart = (series: string) => {
      const parts = unzipSync(
        word(
          para('<w:r><w:drawing><c:chart r:id="c1"/></w:drawing></w:r>'),
          {
            'word/charts/chart1.xml': chart(series),
            'word/charts/_rels/chart1.xml.rels': rels(['b1', 'package', '../embeddings/book.xlsx']),
          },
          [['c1', 'chart', 'charts/chart1.xml']],
        ),
      )
      parts['word/embeddings/book.xlsx'] = Uint8Array.from(atob(book), (c) => c.charCodeAt(0))
      return zipSync(parts)
    }
    const file = withChart(
      `<c:barChart>${ser(0, 'Sales', 'B')}${ser(1, 'Costs', 'C')}</c:barChart>`,
    )
    expect(await textsOf(file)).toEqual([
      ['chart', 'North & co'],
      ['chart', 'Sales'],
      ['chart', 'Costs'],
    ])
    expect((await officeTexts(file, 'docx')).labels).toBe(false)
    const out = await shouted(file)
    const now = part(out, 'word/charts/chart1.xml')
    expect(now.match(/NORTH &amp; CO/g)).toHaveLength(2)
    expect(now).toContain('<c:v>SALES</c:v>')
    const inBook = Object.values(unzipSync(unzipSync(out)['word/embeddings/book.xlsx']!))
      .map((bytes) => strFromU8(bytes))
      .join('')
    for (const words of ['NORTH &amp; CO', 'SALES', 'COSTS']) expect(inBook).toContain(words)
    expect(inBook).not.toContain('Sales')

    // the table there takes a name once: both places get the same
    const same = await writeOfficeTexts(
      file,
      'docx',
      Object.fromEntries(
        (await officeTexts(file, 'docx')).texts
          .filter(({ text }) => /Sales|Costs/.test(text))
          .map(({ id }) => [id, 'Total']),
      ),
      'fr',
    )
    expect(part(same, 'word/charts/chart1.xml')).toMatch(/Total<.*Total2</)

    const parts = unzipSync(file)
    const sheets = unzipSync(parts['word/embeddings/book.xlsx']!)
    const path = 'xl/worksheets/sheet1.xml'
    sheets[path] = strToU8(
      strFromU8(sheets[path]!).replace(
        /<c r="A2"[^>]*>.*?<\/c>/,
        '<c r="A2" t="str"><f>D2&amp;" &amp; co"</f><v>North &amp; co</v></c>',
      ),
    )
    parts['word/embeddings/book.xlsx'] = zipSync(sheets)
    const kept = unzipSync(await shouted(zipSync(parts)))
    expect(strFromU8(kept['word/charts/chart1.xml']!)).toContain('NORTH &amp; CO')
    const after = Object.values(unzipSync(kept['word/embeddings/book.xlsx']!)).map((bytes) =>
      strFromU8(bytes),
    )
    expect(after.join('')).toContain('<f>D2&amp;" &amp; co"</f>')
    expect(after.join('')).toContain('SALES')

    const two = withChart(
      `<c:barChart>${ser(0, 'Sales', 'B')}</c:barChart><c:lineChart>${ser(1, 'Costs', 'C')}</c:lineChart>`,
    )
    expect(await officeTexts(two, 'docx')).toMatchObject({ texts: [], labels: true })
  })

  it('a content control that shows data or holds a choice stays and is named', async () => {
    const file = word(
      para(run('Due: ') + control(run('Monday'), '<w:date/>')) +
        control(para(run('Bound')), '<w:dataBinding w:xpath="/a"/>') +
        control(para(run('Free'))),
    )
    expect(await textsOf(file)).toEqual([
      ['text', 'Due:'],
      ['text', 'Free'],
    ])
    expect((await officeTexts(file, 'docx')).controls).toBe(true)
    expect((await officeTexts(full(), 'docx')).controls).toBe(false)
    expect(part(await shouted(file))).toContain('Bound')
  })

  it('Arabic sets the direction of paragraphs, runs and tables, and English takes it back', async () => {
    const styles = {
      'word/styles.xml': `${HEAD}<w:styles ${NS}><w:docDefaults><w:rPrDefault><w:rPr><w:lang w:val="en-US"/></w:rPr></w:rPrDefault></w:docDefaults></w:styles>`,
    }
    const file = word(
      para('<w:pPr><w:jc w:val="center"/></w:pPr>' + run('Hi', '<w:b/><w:sz w:val="40"/>')) +
        `<w:tbl><w:tblPr/><w:tr><w:tc>${para('')}</w:tc></w:tr></w:tbl>`,
      styles,
      [['s', 'styles', 'styles.xml']],
    )
    const arabic = await writeOfficeTexts(file, 'docx', { 'document/1': 'مرحبا' }, 'ar')
    const xml = part(arabic)
    expect(xml).toContain('<w:pPr><w:bidi/><w:jc w:val="center"/></w:pPr>')
    for (const piece of ['<w:bCs/>', '<w:szCs w:val="40"/>', '<w:rtl/>', '<w:bidiVisual/>'])
      expect(xml).toContain(piece)
    expect(part(arabic, 'word/styles.xml')).toContain('w:bidi="ar"')
    const english = part(await writeOfficeTexts(arabic, 'docx', { 'document/1': 'Hi' }, 'en'))
    expect(english).not.toMatch(/<w:(bidi|rtl|bidiVisual)\b/)
  })

  it("a file written back with its own texts keeps every part's content", async () => {
    const { texts } = await officeTexts(full(), 'docx')
    const same = await writeOfficeTexts(
      full(),
      'docx',
      Object.fromEntries(texts.map(({ id, text }) => [id, text])),
      'en',
    )
    const plain = (xml: string) => xml.replace(/ lang="[^"]*"/g, '')
    for (const [name, bytes] of Object.entries(unzipSync(full())))
      if (name !== '[Content_Types].xml')
        expect(plain(part(same, name)), name).toBe(plain(strFromU8(bytes)))
  })

  it('wrong marks and unknown ids are refused, and nothing is written', async () => {
    const file = word(para(run('a ') + run('b', '<w:b/>')))
    await expect(writeOfficeTexts(file, 'docx', { 'document/1': 'x' }, 'fr')).rejects.toThrow(
      /in document\/1/,
    )
    await expect(writeOfficeTexts(file, 'docx', { 'document/9': 'x' }, 'fr')).rejects.toThrow(
      /no text has the id document\/9/,
    )
  })
})

it("a presentation's texts come from its slides, notes, charts and SmartArt", async () => {
  const slideRun = (text: string, format = '') =>
    `<a:r><a:rPr lang='en-US' dirty="0"${format}/><a:t>${text}</a:t></a:r>`
  const shape = (type: string, inner: string) =>
    `<p:sp><p:nvSpPr><p:cNvPr id="2" name="t"/><p:cNvSpPr/><p:nvPr><p:ph${type}/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/>${inner}</p:txBody></p:sp>`
  const slide = (inner: string) =>
    `${HEAD}<p:sld ${NS}><p:cSld><p:spTree>${inner}</p:spTree></p:cSld></p:sld>`
  const file = pack({
    '_rels/.rels': rels(['r1', 'officeDocument', 'ppt/presentation.xml']),
    'ppt/presentation.xml': `${HEAD}<p:presentation ${NS}><p:sldIdLst><p:sldId id="257" r:id="b"/><p:sldId id="256" r:id="a"/></p:sldIdLst></p:presentation>`,
    'ppt/_rels/presentation.xml.rels': rels(
      ['a', 'slide', 'slides/slide1.xml'],
      ['b', 'slide', 'slides/slide2.xml'],
    ),
    'ppt/slides/slide1.xml': slide(shape('', `<a:p>${slideRun('Second')}</a:p>`)),
    'ppt/slides/slide2.xml': slide(
      shape(
        ' type="title"',
        `<a:p>${slideRun('First ')}${slideRun('bold', ' b="1"')}<a:br/><a:fld id="{1}" type="slidenum"><a:t>1</a:t></a:fld><a:endParaRPr lang="en-US"/></a:p>`,
      ) +
        shape(' type="body"', `<a:p><a:pPr algn="r"/>${slideRun('Side')}</a:p>`) +
        '<p:graphicFrame><dgm:relIds r:dm="d"/></p:graphicFrame>',
    ),
    'ppt/slides/_rels/slide2.xml.rels': rels(
      ['n', 'notesSlide', '../notesSlides/notesSlide1.xml'],
      ['d', 'diagramData', '../diagrams/data1.xml'],
      ['e', 'diagramDrawing', '../diagrams/drawing1.xml'],
    ),
    'ppt/notesSlides/notesSlide1.xml': `${HEAD}<p:notes ${NS}>${shape(' type="body"', `<a:p>${slideRun('Say it')}</a:p>`)}</p:notes>`,
    'ppt/diagrams/data1.xml': `${HEAD}<dgm:dataModel ${NS} x="e"><dgm:t><a:p>${slideRun('Step')}</a:p></dgm:t></dgm:dataModel>`,
    'ppt/diagrams/drawing1.xml': `${HEAD}<dgm:drawing ${NS}><a:p>${slideRun('Step')}</a:p></dgm:drawing>`,
  })
  const { texts } = await officeTexts(file, 'pptx')
  expect(texts.map(({ page, place, text }) => [page, place, text])).toEqual([
    [1, 'text', '<1>First </1><2>bold</2>'],
    [1, 'text', 'Side'],
    [1, 'diagram', 'Step'],
    [1, 'notes', 'Say it'],
    [2, 'text', 'Second'],
  ])
  const out = await shouted(file, 'he', 'pptx')
  const xml = part(out, 'ppt/slides/slide2.xml')
  expect(xml).toContain('<a:rPr lang="he" b="1"/><a:t>BOLD</a:t></a:r><a:br/><a:fld')
  expect(xml).toMatch(/<\/a:fld><a:endParaRPr lang="en-US"\/><\/a:p>/)
  expect(xml).toContain('<a:pPr rtl="1"/>')
  expect(xml).toContain('<a:pPr algn="l" rtl="1"/>')
  expect(part(out, 'ppt/diagrams/drawing1.xml')).toContain('STEP')
})
