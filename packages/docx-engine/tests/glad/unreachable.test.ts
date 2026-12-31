// SPDX-License-Identifier: Apache-2.0
// docs/spec/docs-source-roundtrip.md, What was deleted is gone.
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { parseDocx, saveDocx, type SaveBlock, type SaveOptions } from '../../src/index'
import { TINY_PNG_BASE64, buildDocx, type BuildDocxOptions } from '../helpers/build-docx'

const OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const MS = 'http://schemas.microsoft.com/office'
const NS =
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ' +
  `xmlns:r="${OFFICE}" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ` +
  `xmlns:w14="${MS}/word/2010/wordml" xmlns:w15="${MS}/word/2012/wordml" ` +
  `xmlns:w16cid="${MS}/word/2016/wordml/cid" xmlns:w16cex="${MS}/word/2018/wordml/cex"`
const WML = 'application/vnd.openxmlformats-officedocument.wordprocessingml.'

const rel = (id: string, type: string, target: string, external = false) =>
  `<Relationship Id="${id}" Type="${type.includes(':') ? type : `${OFFICE}/${type}`}" ` +
  `Target="${target}"${external ? ' TargetMode="External"' : ''}/>`
const rels = (inner: string) =>
  `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${inner}</Relationships>`
const run = (text: string) => `<w:r><w:t>${text}</w:t></w:r>`
const p = (inner: string) => `<w:p>${inner}</w:p>`
const blip = (id: string) => `<w:r><w:pict><a:blip r:embed="${id}"/></w:pict></w:r>`
const comment = (id: number, author: string, text: string, para: string, more = '') =>
  `<w:comment w:id="${id}" w:author="${author}"><w:p w14:paraId="${para}">${run(text)}${more}</w:p></w:comment>`
const commented = (text: string, ...ids: number[]) =>
  p(
    ids.map((id) => `<w:commentRangeStart w:id="${id}"/>`).join('') +
      run(text) +
      ids
        .map(
          (id) => `<w:commentRangeEnd w:id="${id}"/><w:r><w:commentReference w:id="${id}"/></w:r>`,
        )
        .join(''),
  )

type Part = NonNullable<BuildDocxOptions['extraParts']>[number]
const story = (name: string, tag: string, inner: string): Part => ({
  path: `word/${name}.xml`,
  xml: `<w:${tag} ${NS}>${inner}</w:${tag}>`,
  contentType: `${WML}${name}+xml`,
})
/** the relationships of a part; written as a part, with an override that does no harm */
const relsOf = (part: string, inner: string): Part => ({
  path: `word/_rels/${part}.xml.rels`,
  xml: rels(inner),
  contentType: 'application/vnd.openxmlformats-package.relationships+xml',
})
const extension = (kind: string, tag: string, inner: string): Part => ({
  path: `word/${kind}.xml`,
  xml: `<${tag} ${NS}>${inner}</${tag}>`,
  contentType: `${WML}${kind}+xml`,
})
const picture = (name: string) => ({
  path: `word/media/${name}.png`,
  base64: TINY_PNG_BASE64,
  extension: 'png',
  contentType: 'image/png',
})

const task = (comment: number, title: string) =>
  `<t:Task id="{${comment}}"><t:Anchor><t:Comment id="${comment}"/></t:Anchor><t:History>` +
  `<t:Event id="{1}"><t:Attribution userId="S::${title}" userName="x"/><t:Anchor><t:Comment id="7"/></t:Anchor>` +
  `<t:SetTitle title="${title}"/></t:Event></t:History></t:Task>`

const COMMENTS: Partial<BuildDocxOptions> = {
  extraRels:
    rel('c1', 'comments', 'comments.xml') +
    rel('c2', `${MS}/2011/relationships/commentsExtended`, 'commentsExtended.xml') +
    rel('c3', `${MS}/2016/09/relationships/commentsIds`, 'commentsIds.xml') +
    rel('c4', `${MS}/2018/08/relationships/commentsExtensible`, 'commentsExtensible.xml') +
    rel('c5', `${MS}/2011/relationships/people`, 'people.xml') +
    rel('c6', `${MS}/2019/05/relationships/documenttasks`, 'documenttasks/documenttasks1.xml'),
  extraParts: [
    {
      path: 'word/documenttasks/documenttasks1.xml',
      xml: `<t:Tasks xmlns:t="${MS}/tasks/2019/documenttasks">${task(0xaaaaaaaa, 'SECRET TASK')}${task(0xcccccccc, 'KEPT TASK')}</t:Tasks>`,
      contentType: 'application/vnd.ms-office.documenttasks+xml',
    },
    story(
      'comments',
      'comments',
      comment(1, 'Ann', 'SECRET', '0000000A', blip('p1')) +
        comment(2, 'Bo', 'REPLY', '0000000B') +
        comment(3, 'Cy', 'KEPT', '0000000C') +
        comment(4, 'Di', 'UNUSED', '0000000D'),
    ),
    relsOf('comments', rel('p1', 'image', 'media/note.png')),
    extension(
      'commentsExtended',
      'w15:commentsEx',
      '<w15:commentEx w15:paraId="0000000A"/><w15:commentEx w15:paraId="0000000B" w15:paraIdParent="0000000A"/>' +
        '<w15:commentEx w15:paraId="0000000C"/>',
    ),
    extension(
      'commentsIds',
      'w16cid:commentsIds',
      '<w16cid:commentId w16cid:paraId="0000000a" w16cid:durableId="AAAAAAAA"/>' +
        '<w16cid:commentId w16cid:paraId="0000000C" w16cid:durableId="CCCCCCCC"/>',
    ),
    extension(
      'commentsExtensible',
      'w16cex:commentsExtensible',
      '<w16cex:commentExtensible w16cex:durableId="AAAAAAAA"/><w16cex:commentExtensible w16cex:durableId="CCCCCCCC"/>',
    ),
    extension(
      'people',
      'w15:people',
      ['Ann', 'Bo', 'Cy', 'Eve'].map((name) => `<w15:person w15:author="${name}"/>`).join(''),
    ),
  ],
  binaryParts: [picture('note')],
}

const notes = (kind: 'footnote' | 'endnote', type = ''): Partial<BuildDocxOptions> => ({
  extraRels: rel('n1', `${kind}s`, `${kind}s.xml`),
  extraParts: [
    story(
      `${kind}s`,
      `${kind}s`,
      `<w:${kind} w:type="separator" w:id="-1"><w:p/></w:${kind}>` +
        `<w:${kind}${type} w:id="1">${p(`${run('SECRET')}<w:hyperlink r:id="h1">${run('x')}</w:hyperlink>${blip('p1')}`)}</w:${kind}>` +
        `<w:${kind} w:id="2">${p(run('KEPT'))}</w:${kind}><w:${kind} w:id="3">${p(run('UNUSED'))}</w:${kind}>`,
    ),
    relsOf(
      `${kind}s`,
      rel('h1', 'hyperlink', 'https://secret.example/', true) +
        rel('p1', 'image', 'media/note.png'),
    ),
  ],
  binaryParts: [picture('note')],
})
const noted = (text: string, kind: string, id: number) =>
  p(`${run(text)}<w:r><w:${kind}Reference w:id="${id}"/></w:r>`)

/** the file without the body blocks at `gone`, as a map of its parts to their text */
async function without(
  built: Uint8Array,
  gone: number[],
  options: SaveOptions = {},
): Promise<Map<string, string>> {
  const parsed = await parseDocx(built)
  const blocks = parsed.blocks
    .filter((block) => !block.hidden && !gone.includes(block.docxIndex!))
    .map((block): SaveBlock => ({ kind: 'original', docxIndex: block.docxIndex! }))
  return textOf(await saveDocx(parsed, blocks, options))
}

async function textOf(bytes: Uint8Array): Promise<Map<string, string>> {
  const zip = await JSZip.loadAsync(bytes)
  const parts = new Map<string, string>()
  for (const [path, file] of Object.entries(zip.files))
    if (!file.dir) parts.set(path, await file.async('string'))
  return parts
}

const all = (parts: Map<string, string>) => [...parts].map((entry) => entry.join('\n')).join('\n')

describe('a deleted paragraph takes with it', () => {
  it('its comment with the replies, their picture, entries and authors', async () => {
    const built = await buildDocx({
      bodyXml: p(run('stays')) + commented('gone', 1, 2) + commented('other', 3),
      ...COMMENTS,
    })
    const parts = await without(built, [1])
    const text = all(parts)
    for (const word of ['SECRET', 'REPLY', '0000000A', '0000000B', 'AAAAAAAA', '"Ann"', '"Bo"'])
      expect(text).not.toContain(word)
    for (const word of [
      'UNUSED',
      '0000000C',
      'CCCCCCCC',
      '"Cy"',
      '"Eve"',
      task(0xcccccccc, 'KEPT TASK'),
    ])
      expect(text).toContain(word)
    expect([...parts.keys()]).not.toContain('word/media/note.png')
    const none = await without(built, [1, 2])
    expect(all(none)).not.toContain('documenttasks')
  })

  it('nothing else, but a comment deleted by itself takes its entries and its task too', async () => {
    const built = await buildDocx({
      bodyXml: p(run('one')) + commented('two', 3),
      ...COMMENTS,
    })
    const { comments } = await parseDocx(built)
    const kept = comments.filter((comment) => comment.author !== 'Ann' && comment.author !== 'Bo')
    const text = all(await without(built, [], { comments: kept }))
    for (const word of ['SECRET', '0000000A', '0000000B', 'AAAAAAAA'])
      expect(text).not.toContain(word)
    for (const word of ['0000000C', 'CCCCCCCC', task(0xcccccccc, 'KEPT TASK')])
      expect(text).toContain(word)
  })

  it('a reply that has no anchor of its own, and one stays with its comment', async () => {
    const built = await buildDocx({
      bodyXml: p(run('stays')) + commented('one', 1) + commented('other', 3),
      ...COMMENTS,
    })
    expect(all(await without(built, [1]))).not.toContain('REPLY')
    expect(all(await without(built, [2]))).toContain('REPLY')
  })

  it('a comment of this session that the caller still lists', async () => {
    const built = await buildDocx({ bodyXml: p(run('stays')) + p(run('gone')) })
    const comments = [{ id: '1', author: 'Ann', text: 'SECRET' }]
    expect(all(await without(built, [1], { comments }))).not.toContain('SECRET')
  })

  it('the people its comment only mentions or gives a task, unless another place names them', async () => {
    const person = (name: string, address: string) =>
      `<w15:person w15:author="${name}"><w15:presenceInfo w15:providerId="AD" w15:userId="S::${address}::1"/></w15:person>`
    const mention = (id: string, text: string) =>
      `<w:hyperlink r:id="${id}"><w:r><w:rPr><w:rStyle w:val="Mention"/></w:rPr><w:t>${text}</w:t></w:r></w:hyperlink>`
    const field = `<w:r><w:instrText> HYPERLINK "mailto:Gus@x.example" </w:instrText></w:r>${run('@Gus')}`
    const extraParts = COMMENTS.extraParts!.filter(
      ({ path }) => !/people|\/comments\.xml/.test(path),
    )
    const built = await buildDocx({
      bodyXml: p(run('stays')) + commented('gone', 1) + commented('other', 3),
      extraRels: COMMENTS.extraRels,
      extraParts: [
        ...extraParts,
        story(
          'comments',
          'comments',
          comment(
            1,
            'Ann',
            'x',
            '0000000A',
            mention('m1', '@Fay O&apos;Hara') + mention('m2', '@Hal') + field,
          ) +
            comment(
              3,
              'Cy',
              'y',
              '0000000C',
              mention('m3', '@Hal') +
                run(' @Anna ') +
                '<w:fldSimple w:instr=" HYPERLINK &quot;mailto:kim%2Bteam@x.example&quot; "><w:r><w:t>@Kim</w:t></w:r></w:fldSimple>',
            ),
        ),
        relsOf(
          'comments',
          rel('m1', 'hyperlink', 'mailto:fay@x.example', true) +
            rel('m2', 'hyperlink', 'mailto:hal@x.example', true) +
            rel('m3', 'hyperlink', 'mailto:hal@x.example', true),
        ),
        extension(
          'people',
          'w15:people',
          person("Fay O'Hara", 'fay@x.example') +
            person('Gus Long', 'gus@x.example') +
            person('Hal Long', 'hal@x.example') +
            person('Ida', 'ida@x.example') +
            person('Ann', 'ann@x.example') +
            '<w15:person w15:author="Kim Long"><w15:presenceInfo w15:providerId="AD" w15:userId="i:0#.f|membership|kim+team@x.example"/></w15:person>' +
            '<w15:person w15:author="Jo"><w15:presenceInfo w15:providerId="AD" w15:userId="S::SECRET TASK"/></w15:person>',
        ),
      ],
    })
    const people = (await without(built, [1])).get('word/people.xml')!
    for (const word of ['fay@', 'gus@', '"Jo"', 'ann@']) expect(people).not.toContain(word)
    for (const word of ['hal@', 'ida@', 'kim+']) expect(people).toContain(word)
    expect((await without(built, [0])).get('word/people.xml')).toContain('fay@')
  })

  it.each([
    ['link', '<w:hyperlink r:id="m1"><w:r><w:t>@Fay</w:t></w:r></w:hyperlink>'],
    [
      'field',
      '<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText> HYPERLINK "mailto:fay@x.example" </w:instrText></w:r>' +
        '<w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>@Fay</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>',
    ],
  ])('a mention deleted from the words of a comment, as a %s', async (form, mention) => {
    const people =
      '<w15:person w15:author="Fay Long"><w15:presenceInfo w15:providerId="AD" w15:userId="S::fay@x.example::1"/></w15:person>'
    const built = await buildDocx({
      bodyXml: commented('text', 1),
      extraRels: COMMENTS.extraRels,
      extraParts: [
        story('comments', 'comments', comment(1, 'Cy', 'ask ', '0000000A', mention)),
        relsOf(
          'comments',
          form === 'link' ? rel('m1', 'hyperlink', 'mailto:fay@x.example', true) : '',
        ),
        extension('people', 'w15:people', people),
      ],
    })
    const { comments } = await parseDocx(built)
    expect(comments[0]!.text).toBe('ask @Fay')
    const text = all(await without(built, [], { comments: [{ ...comments[0]!, text: 'ask' }] }))
    expect(text).not.toContain('fay@')
    expect(text).toContain('ask')
  })

  it.each(['footnote', 'endnote'] as const)('its %s, with address and picture', async (kind) => {
    const built = await buildDocx({
      bodyXml: p(run('stays')) + noted('gone', kind, 1) + noted('other', kind, 2),
      ...notes(kind),
    })
    const parts = await without(built, [1])
    const text = all(parts)
    expect(text).not.toContain('SECRET')
    expect(text).not.toContain('secret.example')
    expect([...parts.keys()]).not.toContain('word/media/note.png')
    for (const word of ['KEPT', 'UNUSED', 'separator']) expect(text).toContain(word)
  })

  it('deleting a paragraph removes its explicitly normal footnote and picture', async () => {
    const built = await buildDocx({
      bodyXml: p(run('stays')) + noted('gone', 'footnote', 1),
      ...notes('footnote', ' w:type="normal"'),
    })
    const parts = await without(built, [1])
    expect(all(parts)).not.toContain('SECRET')
    expect([...parts.keys()]).not.toContain('word/media/note.png')
  })

  it('the header of its section, with the picture in it', async () => {
    const built = await buildDocx({
      bodyXml:
        p('<w:pPr><w:sectPr><w:headerReference w:type="default" r:id="h2"/></w:sectPr></w:pPr>') +
        p(run('stays')),
      extraRels: rel('h2', 'header', 'header2.xml'),
      extraParts: [
        story('header2', 'hdr', p(run('SECRET') + blip('p1'))),
        relsOf('header2', rel('p1', 'image', 'media/note.png')),
      ],
      binaryParts: [picture('note')],
    })
    const names = [...(await without(built, [0])).keys()]
    expect(names.filter((name) => /header2|note/.test(name))).toEqual([])
  })

  it.each([
    ['an embedded workbook', 'package', 'embeddings/book.xml'],
    ['an inserted HTML block', 'aFChunk', 'chunk1.xml'],
    ['a 3D model', `${MS}/2017/06/relationships/model3d`, 'media/model3d1.xml'],
    ['a new-style chart', `${MS}/2014/relationships/chartEx`, 'charts/chartEx1.xml'],
    ['a form control', 'control', 'activeX/activeX1.xml'],
    ['ink', 'customXml', 'ink/ink1.xml'],
    ['the printer settings of its section', 'printerSettings', 'printerSettings1.xml'],
  ])('%s', async (_name, type, target) => {
    const built = await buildDocx({
      bodyXml: p(run('stays')) + p(`<w:r><w:object><w:x r:id="x1"/></w:object></w:r>`),
      extraRels: rel('x1', type, target),
      extraParts: [{ path: `word/${target}`, xml: '<x>SECRET</x>', contentType: 'x/y' }],
    })
    const text = all(await without(built, [1]))
    expect(text).not.toContain('SECRET')
    expect(text).not.toContain(target)
  })
})

describe('what stays', () => {
  it('the theme, where a deleted picture has the same relationship id', async () => {
    const built = await buildDocx({
      bodyXml: p(run('stays')) + p(blip('p1')),
      extraRels: rel('p1', 'theme', 'theme/theme9.xml') + rel('p1', 'image', 'media/note.png'),
      extraParts: [{ path: 'word/theme/theme9.xml', xml: '<x/>', contentType: 'x/y' }],
      binaryParts: [picture('note')],
    })
    const names = [...(await without(built, [1])).keys()]
    expect(names).toContain('word/theme/theme9.xml')
    expect(names).not.toContain('word/media/note.png')
  })

  it.each([
    ['a percent-encoded target', 'media/no%74e.png', 'media/note.png', 'media/note.png'],
    ['a percent-encoded part name', 'media/a%20b.png', 'media/a%20b.png', 'media/a%20b.png'],
    ['a target in another case', 'Media/NOTE.png', 'media/note.png', 'media/other.png'],
    ['a second relationship to the part', 'media/note.png', 'media/note.png', 'media/note.png'],
  ])('a picture still shown, with %s', async (_name, target, path, deleted) => {
    const built = await buildDocx({
      bodyXml: p(run('gone') + blip('p1')) + p(blip('p2')),
      extraRels: rel('p1', 'image', deleted) + rel('p2', 'image', target),
      binaryParts: [{ ...picture('note'), path: `word/${path}` }],
    })
    const parts = await without(built, [0])
    expect([...parts.keys()]).toContain(`word/${path}`)
    expect(parts.get('word/_rels/document.xml.rels')).toContain(`Target="${target}"`)
    expect(parts.get('word/_rels/document.xml.rels')).not.toContain('Id="p1"')
  })

  it('a comment and a note whose anchor stands in a tracked deletion', async () => {
    const del = (inner: string) => `<w:del w:id="9" w:author="Ann">${inner}</w:del>`
    const built = await buildDocx({
      bodyXml:
        p(run('gone')) +
        p(
          `<w:commentRangeStart w:id="1"/>${del('<w:r><w:delText>x</w:delText></w:r>')}<w:commentRangeEnd w:id="1"/>` +
            del('<w:r><w:commentReference w:id="1"/></w:r>'),
        ),
      ...COMMENTS,
    })
    expect(all(await without(built, [0]))).toContain('SECRET')
  })

  it('a picture that another paragraph shows too', async () => {
    const built = await buildDocx({
      bodyXml: p(blip('p1')) + p(blip('p1')),
      extraRels: rel('p1', 'image', 'media/note.png'),
      binaryParts: [picture('note')],
    })
    expect([...(await without(built, [0])).keys()]).toContain('word/media/note.png')
    expect([...(await without(built, [0, 1])).keys()]).not.toContain('word/media/note.png')
  })

  it('every part, when only a word changed, the unused ones too', async () => {
    const built = await buildDocx({
      bodyXml: p(run('one')) + commented('two', 1, 2) + commented('other', 3),
      ...COMMENTS,
    })
    const parsed = await parseDocx(built)
    const saved = await textOf(
      await saveDocx(parsed, [
        { kind: 'generated', block: { type: 'paragraph', runs: [{ text: 'changed' }] } },
        { kind: 'original', docxIndex: 1 },
        { kind: 'original', docxIndex: 2 },
      ]),
    )
    const before = await textOf(built)
    for (const [path, text] of before)
      if (/comments|people/.test(path)) expect(saved.get(path)).toBe(text)
    expect([...before.keys()].filter((path) => !saved.has(path))).toEqual([])
  })
})

it('the open document is not changed: the next save with the paragraph has its comment again', async () => {
  const parsed = await parseDocx(
    await buildDocx({ bodyXml: p(run('stays')) + commented('gone', 1, 2), ...COMMENTS }),
  )
  const blocks = [0, 1].map((docxIndex): SaveBlock => ({ kind: 'original', docxIndex }))
  const opened = all(await textOf(parsed.internal.originalBytes))
  const save = async (list: SaveBlock[]) => all(await textOf(await saveDocx(parsed, list)))
  expect(await save(blocks.slice(0, 1))).not.toContain('SECRET')
  expect(await save(blocks)).toBe(opened)
  expect(await save(blocks.slice(0, 1))).not.toContain('SECRET')
})
