// SPDX-License-Identifier: Apache-2.0
// The Office steps of a batch recipe (docs/spec/conversions.md, 10.9).
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { expect, it, vi } from 'vitest'
import { parseDocx } from '@gladoffice/docx-engine'
import { completeStep, type RecipeStep, type StepName } from '@gladoffice/platform/recipes'
import { runOfficeSteps, type OfficeRecipeEnv } from '../src/office-recipe'

const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const PACKAGE = 'http://schemas.openxmlformats.org/package/2006'
const MAIN = 'http://schemas.openxmlformats.org'
const W = `xmlns:w="${MAIN}/wordprocessingml/2006/main" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:a="${MAIN}/drawingml/2006/main" xmlns:r="${R}"`
const X = `xmlns="${MAIN}/spreadsheetml/2006/main" xmlns:r="${R}"`
const P = `xmlns:p="${MAIN}/presentationml/2006/main" xmlns:a="${MAIN}/drawingml/2006/main" xmlns:r="${R}"`

type Links = [id: string, type: string, target: string][]
const rels = (links: Links, more = '') =>
  `<Relationships xmlns="${PACKAGE}/relationships">${links
    .map(
      ([id, type, target]) => `<Relationship Id="${id}" Type="${R}/${type}" Target="${target}"/>`,
    )
    .join('')}${more}</Relationships>`
const TYPES = {
  'word/document.xml': 'wordprocessingml.document.main',
  'xl/workbook.xml': 'spreadsheetml.sheet.main',
  'ppt/presentation.xml': 'presentationml.presentation.main',
}
function pack(main: keyof typeof TYPES, parts: Record<string, string | Uint8Array>): Uint8Array {
  const all = {
    '[Content_Types].xml': `<Types xmlns="${PACKAGE}/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpg" ContentType="image/jpeg"/><Override PartName="/${main}" ContentType="application/vnd.openxmlformats-officedocument.${TYPES[main]}+xml"/></Types>`,
    '_rels/.rels': rels([['r1', 'officeDocument', main]]),
    ...parts,
  }
  return zipSync(
    Object.fromEntries(
      Object.entries(all).map(([name, data]) => [
        name,
        // a picture is stored: these blank ones would deflate to nothing
        typeof data === 'string' ? strToU8(data) : [data, { level: 0 }],
      ]),
    ),
  )
}
const run = (text: string, format = '') =>
  `<w:r>${format && `<w:rPr>${format}</w:rPr>`}<w:t xml:space="preserve">${text}</w:t></w:r>`
const para = (inner: string) => `<w:p>${inner}</w:p>`
const word = (body: string, more: Record<string, string | Uint8Array> = {}) =>
  pack('word/document.xml', {
    'word/document.xml': `<w:document ${W}><w:body>${body}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr></w:body></w:document>`,
    ...more,
  })
const part = (bytes: Uint8Array, name: string) => strFromU8(unzipSync(bytes)[name]!)
const step = (name: StepName, options = {}): RecipeStep => completeStep(name, options)
const replace = (find: string, to: string, more = {}) => [
  step('office-replace', { find, replace: to, ...more }),
]
const env: OfficeRecipeEnv = { picture: async () => undefined }

it("a text is replaced over its runs and keeps the first one's format", async () => {
  const box = para(run('Acme box'))
  const body =
    para(run('By Ac', '<w:b/>') + '<w:proofErr w:type="spellStart"/>' + run('me, Acme & Co')) +
    para(`<w:hyperlink w:anchor="x">${run('ACME')}</w:hyperlink>`) +
    para(
      `<w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:txbxContent>${box}</w:txbxContent></mc:Choice><mc:Fallback><w:pict><w:txbxContent>${box}</w:txbxContent></w:pict></mc:Fallback></mc:AlternateContent></w:r>`,
    )
  const source = word(body.replace('& Co', '&amp; Co'))
  const { bytes, notes } = await runOfficeSteps(source, 'docx', replace('Acme', 'Glad <Ltd>'), env)
  const xml = part(bytes, 'word/document.xml')
  expect(xml).toContain(run('By Glad &lt;Ltd&gt;', '<w:b/>'))
  expect(xml).toContain(run(', Glad &lt;Ltd&gt; &amp; Co'))
  expect(xml).toContain(run('ACME'))
  expect(xml.match(/Glad &lt;Ltd&gt; box/g)).toHaveLength(2)
  expect(notes).toEqual([])

  const any = await runOfficeSteps(source, 'docx', replace('acme', 'Glad', { case: 'ignore' }), env)
  expect(part(any.bytes, 'word/document.xml')).not.toMatch(/acme/i)
  expect(any.notes).toEqual([])
})

it('what is computed or bound stays and is counted', async () => {
  const field = (type: string) => `<w:r><w:fldChar w:fldCharType="${type}"/></w:r>`
  const code = (text: string) => `<w:r><w:instrText>${text}</w:instrText></w:r>`
  const control = (settings: string) =>
    `<w:sdt><w:sdtPr>${settings}</w:sdtPr><w:sdtContent>${run('Acme locked')}</w:sdtContent></w:sdt>`
  const body =
    para(run('Acme body')) +
    para(field('begin') + code(' TOC \\o ') + field('separate') + run('Acme in the contents')) +
    para(run('Acme too') + field('end')) +
    para(
      field('begin') + code(' AUTHOR ') + field('separate') + run('Acme author') + field('end'),
    ) +
    para(control('<w:lock w:val="contentLocked"/>')) +
    para('<w:del w:id="1"><w:r><w:delText>Acme deleted</w:delText></w:r></w:del>')
  const { bytes, notes } = await runOfficeSteps(word(body), 'docx', replace('Acme', 'Glad'), env)
  const xml = part(bytes, 'word/document.xml')
  for (const text of ['Glad body', 'Glad in the contents', 'Glad too']) expect(xml).toContain(text)
  for (const text of ['Acme author', 'Acme locked', 'Acme deleted']) expect(xml).toContain(text)
  expect(notes).toEqual([{ code: 'left', find: 'Acme', n: 3 }])
})

it("a workbook's texts change, its column names and numbers do not", async () => {
  const strings = ['Acme 2025', 'Acme name', 'plain']
  const source = pack('xl/workbook.xml', {
    'xl/workbook.xml': `<workbook ${X}><sheets><sheet name="S" sheetId="1" r:id="r1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': rels([
      ['r1', 'worksheet', 'worksheets/sheet1.xml'],
      ['r2', 'sharedStrings', 'sharedStrings.xml'],
    ]),
    'xl/sharedStrings.xml': `<sst ${X}>${strings.map((text) => `<si><t>${text}</t></si>`).join('')}<si><r><t>Ac</t></r><r><rPr><b/></rPr><t>me rich</t></r><rPh sb="0" eb="1"><t>reading</t></rPh></si></sst>`,
    'xl/worksheets/sheet1.xml': `<worksheet ${X}><sheetData><row r="1"><c r="A1" t="s"><v>1</v></c><c r="B1" t="s"><v>0</v></c><c r="C1" t="str"><f>"Acme "&amp;B2</f><v>Acme 7</v></c><c r="D1" t="inlineStr"><is><t>Acme inline</t></is></c><c r="E1"><v>2025</v></c></row><row r="2"><c r="A2" t="s"><v>3</v></c></row></sheetData><tableParts count="1"><tablePart r:id="r1"/></tableParts></worksheet>`,
    'xl/worksheets/_rels/sheet1.xml.rels': rels([['r1', 'table', '../tables/table1.xml']]),
    'xl/tables/table1.xml': `<table ${X} id="1" name="T" displayName="T" ref="A1:A2"><tableColumns count="1"><tableColumn id="1" name="Acme name"/></tableColumns></table>`,
  })
  const { bytes, notes } = await runOfficeSteps(source, 'xlsx', replace('Acme', 'Glad'), env)
  const texts = part(bytes, 'xl/sharedStrings.xml')
  expect(texts).toContain('Glad 2025')
  expect(texts).toContain('<t>Acme name</t>')
  expect(texts).toMatch(/<t>Glad<\/t>.*<b\/>.*<t[^>]*> rich<\/t>/)
  expect(texts).not.toContain('reading')
  const sheet = part(bytes, 'xl/worksheets/sheet1.xml')
  expect(sheet).toContain('<v>Glad 7</v>')
  expect(sheet).toContain('Glad inline')
  expect(sheet).toContain('<f>"Acme "&amp;B2</f>')
  expect(part(bytes, 'xl/workbook.xml')).toContain('fullCalcOnLoad="1"')
  // the column's name and the formula
  expect(notes).toEqual([{ code: 'left', find: 'Acme', n: 2 }])

  const year = await runOfficeSteps(source, 'xlsx', replace('2025', '2026'), env)
  expect(part(year.bytes, 'xl/worksheets/sheet1.xml')).toContain('<v>2025</v>')
  expect(year.notes).toEqual([{ code: 'left', find: '2025', n: 1 }])
})

it('a column name with a line break is known, and notes keep their spaces', async () => {
  const note = (author: number, ...texts: string[]) =>
    `<comment ref="A1" authorId="${author}"><text>${texts.map((text) => `<r><t>${text}</t></r>`).join('')}</text></comment>`
  const thread = 'http://schemas.microsoft.com/office/spreadsheetml/2018/threadedcomments'
  const source = pack('xl/workbook.xml', {
    'xl/workbook.xml': `<workbook ${X}><sheets><sheet name="S" sheetId="1" r:id="r1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': rels([
      ['r1', 'worksheet', 'worksheets/sheet1.xml'],
      ['r2', 'sharedStrings', 'sharedStrings.xml'],
    ]),
    'xl/sharedStrings.xml': `<sst ${X}><si><t>Acme\nname</t></si><si><t>Acme</t></si></sst>`,
    'xl/worksheets/sheet1.xml': `<worksheet ${X}><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c></row><row r="2"><c r="A2" t="s"><v>1</v></c></row></sheetData><tableParts count="1"><tablePart r:id="r1"/></tableParts></worksheet>`,
    'xl/worksheets/_rels/sheet1.xml.rels': rels(
      [
        ['r1', 'table', '../tables/table1.xml'],
        ['r2', 'comments', '../comments1.xml'],
      ],
      '<Relationship Id="r3" Type="http://schemas.microsoft.com/office/2017/10/relationships/threadedComment" Target="../threadedComments/threadedComment1.xml"/>',
    ),
    'xl/tables/table1.xml': `<table ${X} id="1" name="T" displayName="T" ref="A1:A2"><tableColumns count="1"><tableColumn id="1" name="Acme_x000a_name"/></tableColumns></table>`,
    'xl/comments1.xml': `<comments ${X}><authors><author>A</author><author>tc={1F}</author><author>tc={2F}</author></authors><commentList>${note(0, 'By Ac', 'me here')}${note(1, 'Copy: Acme thread')}${note(2, 'Copy: Acme first, @Jo Acme')}</commentList></comments>`,
    'xl/threadedComments/threadedComment1.xml': `<ThreadedComments xmlns="${thread}"><threadedComment ref="A1" id="{1F}"><text>Acme thread</text></threadedComment><threadedComment ref="A2" id="{2F}"><text>First</text></threadedComment><threadedComment ref="A2" id="{3F}" parentId="{2F}"><text>@Jo Acme</text><mentions><mention startIndex="0" length="3"/></mentions></threadedComment></ThreadedComments>`,
  })
  const { bytes, notes } = await runOfficeSteps(source, 'xlsx', replace('Acme', 'Glad'), env)
  expect(part(bytes, 'xl/sharedStrings.xml')).toMatch(/Acme\nname.*<t>Glad<\/t>/s)
  const comments = part(bytes, 'xl/comments1.xml')
  expect(comments).toContain('By Glad')
  expect(comments).toContain('<t xml:space="preserve"> here</t>')
  expect(comments).toContain('Copy: Glad thread')
  expect(comments).toContain('Copy: Acme first, @Jo Acme')
  const threads = part(bytes, 'xl/threadedComments/threadedComment1.xml')
  expect(threads).toContain('Glad thread')
  expect(threads).toContain('@Jo Acme')
  // the column's name, the comment that mentions somebody and twice in its thread's old copy
  expect(notes).toEqual([{ code: 'left', find: 'Acme', n: 4 }])
})

it('a file that compressing would enlarge stays as it is', async () => {
  // deflated in the source; the package's own writer stores a PNG
  const picture = new Uint8Array(60_000)
  picture.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  const stored = word(para(run('Body')), {
    'word/_rels/document.xml.rels': rels([['p1', 'image', 'media/a.png']]),
    'word/media/a.png': picture,
  })
  const source = zipSync(unzipSync(stored))
  const steps = [step('office-compress')]
  const change = vi.fn(async () => picture.slice(0, 50_000))
  const { bytes } = await runOfficeSteps(source, 'docx', steps, { picture: change })
  expect(change).toHaveBeenCalledTimes(1)
  expect(bytes).toBe(source)
})

it('a text that is not there leaves the bytes', async () => {
  const source = word(para(run('Nothing')))
  const { bytes, notes } = await runOfficeSteps(source, 'docx', replace('.*', 'x'), env)
  expect(bytes).toBe(source)
  expect(notes).toEqual([{ code: 'notFound', find: '.*' }])
})

it('large pictures are made smaller, turned, tiled and small ones stay', async () => {
  const picture = (...head: number[]) => {
    const bytes = new Uint8Array(60_000)
    bytes.set(head)
    return bytes
  }
  // an Exif orientation of 6: the photo is stored on its side
  const exif = [0xff, 0xe1, 0, 34, ...strToU8('Exif\0\0MM\0*'), 0, 0, 0, 8, 0, 1]
  const turned = picture(
    0xff,
    0xd8,
    ...exif,
    1,
    0x12,
    0,
    3,
    0,
    0,
    0,
    1,
    0,
    6,
    ...[0, 0, 0, 0, 0, 0],
    0xff,
    0xda,
    0,
    2,
  )
  const blip = (id: string, fill: string) =>
    `<p:blipFill><a:blip r:embed="${id}"/>${fill}</p:blipFill>`
  const names = [
    'big.jpg',
    'big.png',
    'photo.png', // a JPEG by its bytes
    'turned.jpg',
    'tiled.png',
    'small.png',
    'same.jpg',
  ]
  const source = pack('ppt/presentation.xml', {
    'ppt/presentation.xml': `<p:presentation ${P}/>`,
    'ppt/_rels/presentation.xml.rels': rels([['r1', 'slide', 'slides/slide1.xml']]),
    'ppt/slides/slide1.xml': `<p:sld ${P}><p:cSld><p:spTree>${names.map((name, i) => blip(`p${i}`, name === 'tiled.png' ? '<a:tile/>' : '<a:stretch/>')).join('')}</p:spTree></p:cSld></p:sld>`,
    'ppt/slides/_rels/slide1.xml.rels': rels(
      names.map((name, i) => [`p${i}`, 'image', `../media/${name}`]),
    ),
    ...Object.fromEntries(
      names.map((name) => [
        `ppt/media/${name}`,
        name === 'turned.jpg'
          ? turned
          : name === 'small.png'
            ? picture(0x89).slice(0, 900)
            : name.endsWith('png') && name !== 'photo.png'
              ? picture(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)
              : picture(0xff, 0xd8, 0xff),
      ]),
    ),
  })
  const change = vi.fn(async (bytes: Uint8Array, name: string) =>
    name === 'same.jpg' ? bytes : bytes.slice(0, 1000),
  )
  const steps = [step('office-compress', { size: 800, quality: 60 })]
  const { bytes } = await runOfficeSteps(source, 'pptx', steps, { picture: change })
  expect(change.mock.calls.map(([, name]) => name)).toEqual([
    'big.jpg',
    'big.png',
    'photo.jpg',
    'same.jpg',
  ])
  expect(change.mock.calls[0]!.slice(2)).toEqual([
    [
      step('image-resize', { mode: 'fit', width: 800, height: 800 }),
      step('image-compress', { quality: 60 }),
    ],
    'jpg',
  ])
  const sizes = Object.entries(unzipSync(bytes)).flatMap(([name, data]) =>
    name.includes('/media/') ? [[name.replace('ppt/media/', ''), data.length]] : [],
  )
  expect(Object.fromEntries(sizes)).toEqual({
    'big.jpg': 1000,
    'big.png': 1000,
    'photo.png': 1000,
    'turned.jpg': 60_000,
    'tiled.png': 60_000,
    'small.png': 900,
    'same.jpg': 60_000,
  })
})

it('a Word file gets a watermark in place of its own', async () => {
  const source = word(para(run('Body')))
  const mark = (options: object) => [step('word-watermark', options)]
  const first = await runOfficeSteps(source, 'docx', mark({ text: 'DRAFT' }), env)
  expect((await parseDocx(first.bytes)).watermarkText).toBe('DRAFT')
  const second = await runOfficeSteps(first.bytes, 'docx', mark({ text: 'FINAL' }), env)
  expect((await parseDocx(second.bytes)).watermarkText).toBe('FINAL')
  expect(part(second.bytes, 'word/document.xml')).toContain('Body')

  const png =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
  const picture = vi.fn(async () => Uint8Array.from(atob(png), (c) => c.charCodeAt(0)))
  const logo = mark({ mark: 'logo', logo: 'data:image/webp;base64,AAAA' })
  const third = await runOfficeSteps(second.bytes, 'docx', logo, { picture })
  expect(picture).toHaveBeenCalledTimes(1)
  const names = Object.keys(unzipSync(third.bytes))
  expect(names.filter((name) => /^word\/media\/.*\.png$/.test(name))).toHaveLength(1)
  expect(names.map((name) => part(third.bytes, name)).join('')).not.toContain('FINAL')
})

it('a Word file without section properties gets its watermark too', async () => {
  const source = pack('word/document.xml', {
    'word/document.xml': `<w:document ${W}><w:body>${para(run('Body'))}</w:body></w:document>`,
  })
  const steps = [step('word-watermark', { text: 'DRAFT' })]
  const { bytes } = await runOfficeSteps(source, 'docx', steps, env)
  expect((await parseDocx(bytes)).watermarkText).toBe('DRAFT')
})

it('a signature that goes is said', async () => {
  const source = word(para(run('Acme')), { '_xmlsignatures/sig1.xml': '<Signature/>' })
  const changed = await runOfficeSteps(source, 'docx', replace('Acme', 'Glad'), env)
  expect(changed.notes).toEqual([{ code: 'signature' }])
  expect(Object.keys(unzipSync(changed.bytes))).not.toContain('_xmlsignatures/sig1.xml')
  const same = await runOfficeSteps(source, 'docx', replace('Other', 'Glad'), env)
  expect(same.notes).toEqual([{ code: 'notFound', find: 'Other' }])
})
