// SPDX-License-Identifier: Apache-2.0
// Data-bound content controls (docs/spec/docs-word-fidelity.md, 16).
import { readFieldDate } from '../src/editor/date-field'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Editor } from '@tiptap/core'
import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { parseDocx as parseEngine, saveDocx, type ParsedDocFull } from '@gladoffice/docx-engine'
import { buildDocx } from '../../docx-engine/tests/helpers/build-docx'
import { mainCheckoutParent, OFFICE_CORPUS } from '../../../tools/corpus/corpus.mjs'
import { acceptAllRevisions, rejectAllRevisions } from '../src/editor/revisions'
import { executeTool } from '../src/ai/tools'
import { refreshDataBindings } from '../src/docx-data-binding'
import { writeDataBindings } from '../src/docx-data-binding-write'
import { blocksToPmDoc, pmDocToSavePlan, type PmNode } from '../src/editor/convert'
import { editorExtensions } from '../src/editor/extensions'

const parseDocx = (bytes: Uint8Array) => parseEngine(bytes, { documentPass: refreshDataBindings })
const NB_HYPHEN = String.fromCharCode(0x2011)

const STORE_ID = '{11111111-2222-3333-4444-555555555555}'
const CORE_ID = '{6C3C8BC8-F283-45AE-878A-BAB7291924A1}'

const RELS = (target: string) =>
  `<Relationships><Relationship Id="rId1" Target="${target}" ` +
  'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/customXmlProps"/></Relationships>'
const customParts = (itemXml: string) => [
  { path: 'customXml/item1.xml', xml: itemXml, contentType: 'application/xml' },
  {
    path: 'customXml/itemProps1.xml',
    xml:
      `<ds:datastoreItem ds:itemID="${STORE_ID.toLowerCase()}" ` +
      'xmlns:ds="http://schemas.openxmlformats.org/officeDocument/2006/customXml"/>',
    contentType: 'application/vnd.openxmlformats-officedocument.customXmlProperties+xml',
  },
  {
    path: 'customXml/_rels/item1.xml.rels',
    xml: RELS('itemProps1.xml'),
    contentType: 'application/vnd.openxmlformats-package.relationships+xml',
  },
]
const store = (body: string) => customParts(`<ns0:root xmlns:ns0="urn:x">${body}</ns0:root>`)
/** a package for the passes alone; `written` collects what the save writes */
const pkgOf = (parts: { path: string; xml: string }[], written: string[] | Map<string, string>) => {
  const files = Object.fromEntries(parts.map((p) => [p.path, p.xml]))
  return {
    names: Object.keys(files),
    read: async (name: string) => files[name],
    write: (name: string, xml: string) =>
      Array.isArray(written) ? !!written.push(name) : !!written.set(name, xml),
  }
}

const bound = (xpath: string, content: string, type = '<w:text/>', id = '') =>
  `<w:sdt><w:sdtPr>${id}<w:showingPlcHdr/>` +
  `<w:dataBinding w:prefixMappings="xmlns:ns0='urn:x'" w:xpath="${xpath}" w:storeItemID="${STORE_ID}"/>` +
  `${type}</w:sdtPr><w:sdtContent>${content}</w:sdtContent></w:sdt>`
const path = (name: string) => `/ns0:root[1]/ns0:${name}[1]`
const run = (text: string) => `<w:r><w:t xml:space="preserve">${text}</w:t></w:r>`
const para = (text: string) =>
  `<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>${text}</w:t></w:r><w:r><w:t>more</w:t></w:r></w:p>`

const textOf = (doc: Awaited<ReturnType<typeof parseDocx>>) =>
  doc.blocks
    .filter((b) => b.runs)
    .map((b) => b.runs!.map((r) => r.text).join(''))
    .join('|')

/** open as Docs does, edit through the editor, save as Docs does */
async function open(bytes: Uint8Array) {
  const parsed = await parseDocx(bytes)
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: blocksToPmDoc(parsed.blocks) as object,
  })
  return { parsed, editor }
}
async function save(parsed: ParsedDocFull, editor: Editor) {
  const plan = pmDocToSavePlan(editor.getJSON() as PmNode, parsed.blocks, parsed.extras.elements)
  const bytes = await saveDocx(parsed, plan.saveBlocks, { documentPass: writeDataBindings })
  editor.destroy()
  const files = unzipSync(bytes)
  const part = (name: string) => strFromU8(files[name]!)
  const document = part('word/document.xml')
  return { bytes, part, bindings: document.match(/<w:dataBinding\b/g)?.length ?? 0 }
}
/** the document range of the `n`th occurrence of `text` */
function find(editor: Editor, text: string, n = 0): { from: number; to: number } {
  const hits: number[] = []
  editor.state.doc.descendants((node, pos) => {
    if (!node.isText) return
    for (let i = node.text!.indexOf(text); i >= 0; i = node.text!.indexOf(text, i + 1))
      hits.push(pos + i)
  })
  return { from: hits[n]!, to: hits[n]! + text.length }
}
/** type `text` key by key over the range, as the browser hands it to the editor */
function type(editor: Editor, range: { from: number; to: number }, text: string) {
  let { from, to } = range
  for (const key of text) {
    const view = editor.view
    const handled = view.someProp('handleTextInput', (f) =>
      f(view, from, to, key, () => view.state.tr),
    )
    if (!handled) view.dispatch(view.state.tr.insertText(key, from, to))
    from = to = from + key.length
  }
}

describe('data-bound content controls', () => {
  it('a plain-text control shows the value of its bound custom XML node', async () => {
    const bytes = await buildDocx({
      bodyXml: bound(path('title'), para('cached')),
      extraParts: store('<ns0:title>Fish &amp; chips</ns0:title>'),
    })
    const doc = await parseDocx(bytes)
    expect(textOf(doc)).toBe('Fish & chips')
    expect(doc.blocks[0].runs?.[0].bold).toBe(true)
  })

  it('a control bound to the core properties shows the document title', async () => {
    const bytes = await buildDocx({
      bodyXml: `<w:p>${run('Title: ')}${bound(
        '/ns0:coreProperties[1]/ns1:title[1]',
        run('Click here'),
      )
        .replace(STORE_ID, CORE_ID)
        .replace(
          "xmlns:ns0='urn:x'",
          "xmlns:ns0='http://schemas.openxmlformats.org/package/2006/metadata/core-properties' " +
            "xmlns:ns1='http://purl.org/dc/elements/1.1/'",
        )}</w:p>`,
      extraParts: [
        {
          path: 'docProps/core.xml',
          xml:
            '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" ' +
            'xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Annual report</dc:title></cp:coreProperties>',
          contentType: 'application/vnd.openxmlformats-package.core-properties+xml',
        },
      ],
    })
    expect(textOf(await parseDocx(bytes))).toBe('Title: Annual report')
  })

  it('a bound control keeps its cached text for a date, a field, an empty node or an unread path', async () => {
    const field =
      '<w:p><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText> PAGE </w:instrText></w:r>' +
      '<w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>c2</w:t></w:r>' +
      '<w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>'
    const bodyXml =
      bound(path('a'), para('c1'), '<w:date/>') +
      bound(path('a'), field) +
      bound(path('e'), para('c3')) +
      bound("/ns0:root[1]/ns0:a[@id='x']", para('c4')) +
      bound(path('a'), para('c5')).replace(STORE_ID, '{00000000-0000-0000-0000-000000000000}') +
      bound(path('p'), para('c6'))
    const extraParts = store('<ns0:a>value</ns0:a><ns0:e/><ns0:p><ns0:q>value</ns0:q></ns0:p>')
    const doc = await parseDocx(await buildDocx({ bodyXml, extraParts }))
    expect(textOf(doc)).toBe('c1more|c2|c3more|c4more|c5more|c6more')
  })

  it('only a multi-line control breaks the bound value into lines, as Word does', async () => {
    const multi = "<w:text w:multiLine='1'/>"
    const bodyXml =
      bound(path('a'), para('c1')) +
      bound(path('a'), para('c2'), multi) +
      bound(path('b'), para('c3')) +
      bound(path('b'), para('c4'), multi)
    const doc = await parseDocx(
      await buildDocx({
        bodyXml,
        extraParts: store('<ns0:a>one\ntwo</ns0:a><ns0:b>one&#13;&#10;two</ns0:b>'),
      }),
    )
    expect(textOf(doc)).toBe('onetwo|one\ntwo|onetwo|one\ntwo')
  })

  it('an edited bound control writes its text into the node and keeps its binding', async () => {
    const bytes = await buildDocx({
      bodyXml:
        bound(path('title'), para('cached')) +
        `<w:p>${run('Name: ')}${bound(path('name'), run('x'))}</w:p>` +
        `<w:p>${run('Again: ')}${bound(path('name'), run('x'))}</w:p>`,
      extraParts: store('<ns0:title>Bound</ns0:title><ns0:name>Ann</ns0:name>'),
    })
    const { parsed, editor } = await open(bytes)
    editor.view.dispatch(editor.state.tr.insertText('X', find(editor, 'Ann').from + 1))
    const saved = await save(parsed, editor)
    expect(saved.bindings).toBe(3)
    expect(saved.part('customXml/item1.xml')).toContain('<ns0:name>AXnn</ns0:name>')
    expect(saved.part('customXml/item1.xml')).toContain('<ns0:title>Bound</ns0:title>')
    // as in Word, every control of the node shows the new value
    expect(textOf(await parseDocx(saved.bytes))).toBe('Bound|Name: AXnn|Again: AXnn')
  })

  it('controls bound to one node keep their binding and value through a deleted neighbour, a format change and a joined paragraph', async () => {
    const bytes = await buildDocx({
      bodyXml:
        `<w:p>${run('One ')}${bound(path('name'), run('x'))}</w:p>` +
        `<w:p>${run('Two ')}${bound(path('name'), run('x'))}</w:p>` +
        `<w:p>${run('Three ')}${bound(path('name'), run('x'))}</w:p>` +
        `<w:p>${bound(path('surname'), run('x'))}${run(' Four')}</w:p>`,
      extraParts: store('<ns0:name>Ann</ns0:name><ns0:surname>Lee</ns0:surname>'),
    })
    const { parsed, editor } = await open(bytes)
    const two = find(editor, 'Two ')
    editor.view.dispatch(editor.state.tr.delete(two.from - 1, find(editor, 'Ann', 1).to + 1))
    const third = find(editor, 'Ann', 1)
    editor.view.dispatch(
      editor.state.tr.addMark(third.from, third.to, editor.schema.marks.bold!.create()),
    )
    // the two controls meet when the paragraphs join
    editor.view.dispatch(editor.state.tr.join(find(editor, 'Lee').from - 1))
    const saved = await save(parsed, editor)
    expect(saved.bindings).toBe(3)
    expect(saved.part('customXml/item1.xml')).toContain(
      '<ns0:name>Ann</ns0:name><ns0:surname>Lee</ns0:surname>',
    )
    expect(textOf(await parseDocx(saved.bytes))).toBe('One Ann|Three AnnLee Four')
  })

  it('a tab, a line break and a no-break hyphen are written as the control shows them', async () => {
    const multi = '<w:text w:multiLine="1"/>'
    const bytes = await buildDocx({
      bodyXml:
        bound(path('a'), `<w:p>${run('x')}</w:p>`, multi) +
        bound(path('b'), `<w:p>${run('x')}</w:p>`),
      extraParts: store('<ns0:a>one\ntwo</ns0:a><ns0:b>left\r\n\tright</ns0:b>'),
    })
    const { parsed, editor } = await open(bytes)
    expect(textOf(parsed)).toBe('one\ntwo|left\tright')
    // a formatting-only edit keeps the value: the tab is the run's w:tab after the save
    const right = find(editor, 'right')
    editor.view.dispatch(
      editor.state.tr.addMark(right.from, right.to, editor.schema.marks.bold!.create()),
    )
    editor.view.dispatch(editor.state.tr.insertText(`${NB_HYPHEN}x\t`, find(editor, 'two').to))
    const saved = await save(parsed, editor)
    expect(saved.part('word/document.xml')).toContain('<w:noBreakHyphen/>')
    expect(saved.bindings).toBe(2)
    const item = saved.part('customXml/item1.xml')
    expect(item).toContain(`<ns0:a>one\ntwo${NB_HYPHEN}x\t</ns0:a>`)
    expect(item).toContain('<ns0:b>left\r\n\tright</ns0:b>')
    expect(textOf(await parseDocx(saved.bytes))).toBe(`one\ntwo${NB_HYPHEN}x\t|left\tright`)
  })

  it('a bound control that cannot be written faithfully drops its binding and keeps its text', async () => {
    const bytes = await buildDocx({
      bodyXml:
        `<w:p>${bound(path('a'), run('x'))}</w:p>` +
        `<w:p>${bound(path('b'), run('x'))}${run(' ')}${bound(path('b'), run('x'))}</w:p>` +
        `<w:p>${bound(path('c'), run('x'))}</w:p>` +
        `<w:p>${bound(path('d'), run('x'))}${run(' ')}${bound(path('d'), run('x'))}</w:p>`,
      extraParts: store('<ns0:a>Ann</ns0:a><ns0:b>Bo</ns0:b><ns0:c>Cy</ns0:c><ns0:d>Dee</ns0:d>'),
    })
    const { parsed, editor } = await open(bytes)
    // a line break in a single-line control; one node's controls edited to different texts,
    // and to a line break and a text
    editor.view.dispatch(editor.state.tr.insertText('\n', find(editor, 'Ann').from + 1))
    editor.view.dispatch(editor.state.tr.insertText('2', find(editor, 'Bo', 1).to - 1))
    editor.view.dispatch(editor.state.tr.insertText('1', find(editor, 'Bo', 0).to - 1))
    editor.view.dispatch(editor.state.tr.insertText('\n', find(editor, 'Dee').from + 1))
    editor.view.dispatch(editor.state.tr.insertText('X', find(editor, 'Dee').from + 1))
    const saved = await save(parsed, editor)
    expect(saved.bindings).toBe(1)
    expect(saved.part('customXml/item1.xml')).toContain(
      '<ns0:a>Ann</ns0:a><ns0:b>Bo</ns0:b><ns0:c>Cy</ns0:c><ns0:d>Dee</ns0:d>',
    )
    expect(textOf(await parseDocx(saved.bytes))).toBe('A\nnn|B1o B2o|Cy|D\nee DXee')
  })

  it('text typed over an empty node placeholder is written; formatting next to a nested or space-padded control writes nothing', async () => {
    const bytes = await buildDocx({
      bodyXml:
        `<w:p>${bound(path('e'), run('Click here'))}</w:p>` +
        `<w:p>${bound(path('full'), run('Ann ') + bound(path('last'), run('Lee')))}${run(' more')}</w:p>` +
        `<w:p>${run('pad')}${bound(path('pad'), '<w:r><w:t> Ann </w:t></w:r>')}</w:p>`,
      extraParts: store(
        '<ns0:e/><ns0:full>Ann Lee</ns0:full><ns0:last>Lee</ns0:last><ns0:pad> Ann </ns0:pad>',
      ),
    })
    const { parsed, editor } = await open(bytes)
    type(editor, find(editor, 'Click here'), 'Bob')
    for (const text of ['more', 'pad']) {
      const at = find(editor, text)
      editor.view.dispatch(
        editor.state.tr.addMark(at.from, at.to, editor.schema.marks.bold!.create()),
      )
    }
    const saved = await save(parsed, editor)
    expect(saved.part('customXml/item1.xml')).toContain(
      '<ns0:e>Bob</ns0:e><ns0:full>Ann Lee</ns0:full><ns0:last>Lee</ns0:last><ns0:pad> Ann </ns0:pad>',
    )
    expect(textOf(await parseDocx(saved.bytes))).toBe('Bob|Ann Lee more|pad Ann ')
  })

  it('a control whose part the save writes from other options drops its binding', async () => {
    const parts = store('<ns0:name>Ann</ns0:name>')
    const xml = (text: string) => `<w:p>${bound(path('name'), run(text))}</w:p>`
    const pkg = { ...pkgOf(parts, []), base: xml('Ann'), write: () => false }
    expect(await writeDataBindings(xml('Bob'), pkg)).not.toContain('w:dataBinding')
    expect(await writeDataBindings(xml('Ann'), pkg)).toBe(xml('Ann'))
  })

  it('a split control across revisions drops its binding and leaves the node', async () => {
    const written: string[] = []
    const base = `<w:p>${bound(path('a'), run('AA'))}${bound(path('b'), run('Bo'))}</w:p>`
    const pkg = { ...pkgOf(store('<ns0:a>AA</ns0:a><ns0:b>Bo</ns0:b>'), written), base }
    // as the editor writes them: a control split around a tracked insertion or deletion, and
    // an edit inside a w:ins after a paragraph mark's own (empty) revision
    const ins = (inner: string) => `<w:ins w:id="1" w:author="x">${inner}</w:ins>`
    const insert =
      `<w:p><w:pPr><w:rPr><w:ins w:id="2" w:author="x"/></w:rPr></w:pPr>${bound(path('a'), run('A'))}` +
      `${ins(bound(path('a'), run('X')))}${bound(path('a'), run('A'))}` +
      `${ins(bound(path('b'), run('Bob')))}</w:p>`
    expect(await writeDataBindings(insert, pkg)).not.toContain('w:dataBinding')
    const deleted = '<w:r><w:delText>A</w:delText></w:r>'
    const tracked =
      `<w:p>${bound(path('a'), run('A'))}<w:del w:id="1" w:author="x">` +
      `${bound(path('a'), deleted)}</w:del>${bound(path('b'), run('Bo'))}</w:p>`
    const out = await writeDataBindings(tracked, pkg)
    expect(out.match(/<w:dataBinding\b/g)).toHaveLength(1)
    expect(out).toContain(`w:xpath="${path('b')}"`)
    expect(await writeDataBindings(base, pkg)).toBe(base)
    expect(written).toEqual([])
  })

  it('the save leaves an id and binding to the first control, and the file its own twins', async () => {
    const id = (n: number) => `<w:id w:val="${n}"/>`
    const line = (ref = '') => `<w:p>${bound(path('a'), run('AA'), '<w:text/>', ref)}</w:p>`
    const plain = (ref: string) =>
      `<w:sdt><w:sdtPr>${ref}<w:text/></w:sdtPr><w:sdtContent>${run('B')}</w:sdtContent></w:sdt>`
    const count = (xml: string) => [
      xml.match(/<w:id w:val="\d+"/g)?.length ?? 0,
      xml.match(/<w:dataBinding /g)?.length ?? 0,
    ]
    const parts = store('<ns0:a>AA</ns0:a>')
    const write = async (base: string, xml: string) =>
      count(await writeDataBindings(xml, { ...pkgOf(parts, []), base }))
    // a title shown twice, with ids and without
    const twins = line(id(1)) + line(id(2))
    expect(await write(twins, twins)).toEqual([2, 2])
    expect(await write(twins, twins + line(id(1)) + line(id(2)))).toEqual([2, 2])
    const nameless = line() + line()
    expect(await write(nameless, nameless)).toEqual([0, 2])
    expect(await write(nameless, nameless + line())).toEqual([0, 2])
    // no binding in the document
    expect(await write(plain(id(3)), plain(id(3)) + plain(id(3)))).toEqual([1, 0])
  })

  it('the save reads a binding however it is spelled and writes only the node it names', async () => {
    const written = new Map<string, string>()
    const pkg = pkgOf(
      [
        {
          path: 'customXml/item1.xml',
          xml: '<a:r xmlns:a="urn:a" xmlns:b="urn:b"><a:v>one</a:v><b:v>two</b:v></a:r><?audit v="2"?>',
        },
        // the relationship, not the file name, names the properties part
        {
          path: 'customXml/metadata.xml',
          xml: `<cx:datastoreItem cx:itemID="${STORE_ID}" xmlns:cx="urn:ds"/>`,
        },
        { path: 'customXml/_rels/item1.xml.rels', xml: RELS('metadata.xml') },
        { path: 'customXml/item2.xml', xml: '<a:r xmlns:a="urn:a"><a:v>wrong</a:v></a:r>' },
        {
          path: 'customXml/itemProps2.xml',
          xml: `<ds:datastoreItem ds:itemID="${STORE_ID}" xmlns:ds="urn:ds"/>`,
        },
      ],
      written,
    )
    const control = (binding: string, text: string, open = '<w:sdtContent>') =>
      `<w:p><w:sdt><w:sdtPr>${binding}<w:text/></w:sdtPr>${open}${run(text)}</w:sdtContent></w:sdt></w:p>`
    // single quotes, a prefix that names the namespace; a closed binding element and a path
    // with `//`, which selects nothing
    const xml = (one: string, two: string) =>
      control(
        `<w:dataBinding w:prefixMappings="xmlns:q='urn:a' xmlns:p='urn:b'" w:xpath='/q:r[1]/p:v[1]' w:storeItemID='${STORE_ID}'/>`,
        one,
      ) +
      control(
        `<w:dataBinding w:prefixMappings="xmlns:p='urn:a'" w:xpath="/p:r[1]//p:v[1]" w:storeItemID="${STORE_ID}"></w:dataBinding>`,
        two,
        '<w:sdtContent >',
      )
    const base = await refreshDataBindings(xml('cached', 'one'), pkg)
    expect(base).toBe(xml('two', 'one'))
    const edited = await writeDataBindings(xml('deux', 'uno'), { ...pkg, base })
    expect(edited.match(/<w:dataBinding\b/g)).toHaveLength(1)
    expect(edited).not.toContain('</w:dataBinding>')
    expect([...written]).toEqual([
      [
        'customXml/item1.xml',
        '<a:r xmlns:a="urn:a" xmlns:b="urn:b"><a:v>one</a:v><b:v>deux</b:v></a:r><?audit v="2"?>',
      ],
    ])
  })

  it('an unprefixed step, a page break, an empty paragraph and a deleted twin read and write as Word does', async () => {
    const written: string[] = []
    const plain = (xpath: string, content: string, type = '<w:text/>') =>
      `<w:sdt><w:sdtPr><w:dataBinding w:xpath="${xpath}" w:storeItemID="${STORE_ID}"/>${type}` +
      `</w:sdtPr><w:sdtContent>${content}</w:sdtContent></w:sdt>`
    const pkg = pkgOf(
      customParts(
        '<root xmlns:p="urn:p"><p:name>Inner</p:name><name>Public</name><v>one\ntwo</v></root>',
      ),
      written,
    )
    const opened = await refreshDataBindings(
      plain('/root[1]/name[1]', `<w:p>${run('x')}</w:p>`) +
        plain('/root[1]/name[1]', `<w:p>${run('x')}<w:r><w:br w:type="page"/></w:r></w:p>`) +
        plain('/root[1]/name[1]', '<w:p/>'),
      pkg,
    )
    expect(opened).toBe(
      plain('/root[1]/name[1]', `<w:p>${run('Public')}</w:p>`) +
        plain('/root[1]/name[1]', `<w:p>${run('x')}<w:r><w:br w:type="page"/></w:r></w:p>`) +
        plain('/root[1]/name[1]', `<w:p>${run('Public')}</w:p>`),
    )
    // two controls of one node without a w:id; deleting the multi-line one leaves the other
    // showing its own value, which is no edit
    const twin = plain('/root[1]/v[1]', run('onetwo'))
    const lines = `<w:r><w:t>one</w:t><w:br/><w:t>two</w:t></w:r>`
    const base = plain('/root[1]/v[1]', lines, "<w:text w:multiLine='1'/>") + twin
    expect(await writeDataBindings(twin, { ...pkg, base })).toBe(twin)
    expect(written).toEqual([])
  })

  it('a value refreshed into a control with no text run takes the control’s run formatting', async () => {
    const pkg = pkgOf(store('<ns0:name>Ann</ns0:name>'), [])
    const bold = '<w:rPr><w:b/></w:rPr>'
    const formatted = (content: string) =>
      bound(path('name'), content, `<w:text/>${bold}`).replace(
        '</w:sdtPr>',
        '</w:sdtPr><w:sdtEndPr><w:rPr><w:i/></w:rPr></w:sdtEndPr>',
      )
    const value = `<w:r>${bold}<w:t xml:space="preserve">Ann</w:t></w:r>`
    const opened = await refreshDataBindings(
      `<w:p>${run('Name: ')}${formatted('')}</w:p>` + formatted('<w:p/>'),
      pkg,
    )
    expect(opened).toBe(
      `<w:p>${run('Name: ')}${formatted(value).replace('<w:showingPlcHdr/>', '')}</w:p>` +
        formatted(`<w:p>${value}</w:p>`).replace('<w:showingPlcHdr/>', ''),
    )
  })

  it('a control run formatting with a tracked format change is copied whole', async () => {
    const rPr =
      '<w:rPr><w:b/><w:rPrChange w:id="7" w:author="A"><w:rPr><w:i/></w:rPr></w:rPrChange></w:rPr>'
    const opened = await refreshDataBindings(
      bound(path('name'), '<w:p/>', `<w:text/>${rPr}`),
      pkgOf(store('<ns0:name>Ann</ns0:name>'), []),
    )
    expect(opened).toContain(`<w:p><w:r>${rPr}<w:t xml:space="preserve">Ann</w:t></w:r></w:p>`)
  })

  it('an edit of an inline control that had no run is written into its node', async () => {
    const bytes = await buildDocx({
      bodyXml: `<w:p>${run('Name: ')}${bound(path('name'), '')}</w:p>`,
      extraParts: store('<ns0:name>Ann</ns0:name>'),
    })
    const { parsed, editor } = await open(bytes)
    expect(textOf(parsed)).toBe('Name: Ann')
    editor.view.dispatch(editor.state.tr.insertText('X', find(editor, 'Ann').from + 1))
    const saved = await save(parsed, editor)
    expect(saved.bindings).toBe(1)
    expect(saved.part('customXml/item1.xml')).toContain('<ns0:name>AXnn</ns0:name>')
    expect(textOf(await parseDocx(saved.bytes))).toBe('Name: AXnn')
  })

  it('an edit through an unprefixed step is written into the unprefixed node', async () => {
    const written = new Map<string, string>()
    const plain = (content: string) =>
      `<w:sdt><w:sdtPr><w:id w:val="7"/><w:dataBinding w:xpath="/root[1]/name[1]" ` +
      `w:storeItemID="${STORE_ID}"/><w:text/></w:sdtPr><w:sdtContent>${content}</w:sdtContent></w:sdt>`
    const pkg = pkgOf(
      customParts('<root xmlns:p="urn:p"><p:name>Inner</p:name><name>Public</name></root>'),
      written,
    )
    const base = await refreshDataBindings(plain(`<w:p>${run('x')}</w:p>`), pkg)
    const edited = plain(`<w:p>${run('Publican')}</w:p>`)
    expect(await writeDataBindings(edited, { ...pkg, base })).toBe(edited)
    expect([...written.values()]).toEqual([
      expect.stringContaining('<p:name>Inner</p:name><name>Publican</name>'),
    ])
  })

  it('typing over the whole value of an inline control keeps the control', async () => {
    const bytes = await buildDocx({
      bodyXml: `<w:p>${run('Hi ')}${bound(path('name'), run('x'))}${run('!')}</w:p>`,
      extraParts: store('<ns0:name>Ann</ns0:name>'),
    })
    const { parsed, editor } = await open(bytes)
    type(editor, find(editor, 'Ann'), 'Bob')
    const saved = await save(parsed, editor)
    expect(saved.bindings).toBe(1)
    expect(saved.part('customXml/item1.xml')).toContain('<ns0:name>Bob</ns0:name>')
    expect(textOf(await parseDocx(saved.bytes))).toBe('Hi Bob!')
  })
})

const CORPUS = join(mainCheckoutParent(), OFFICE_CORPUS, 'sources')
const corpusFile = (name: string) => join(CORPUS, name)
const FILES = {
  tdf138093B: 'libreoffice-core/sw/qa/extras/ooxmlexport/data/tdf138093B.docx',
  hyperlink: 'docx4j/docx4j-samples-docx4j/sample-docs/databinding/hyperlink-binding-test.docx',
  tdf81507: 'libreoffice-core/sw/qa/extras/ooxmlexport/data/tdf81507.docx',
  mapped: 'docx4j/docx4j-core-tests/src/test/resources/revisions/core-ts/check34/34a-mapped.docx',
  cell: 'libreoffice-core/sw/qa/extras/ooxmlexport/data/paragraph-sdt.docx',
  cover:
    'open-xml-sdk/test/DocumentFormat.OpenXml.Tests.Assets/assets/TestDataStorage/v2FxTestFiles/bvt/complex2005_12rtm.docx',
}

describe.skipIf(!existsSync(corpusFile(FILES.mapped)))('data-bound controls in Word files', () => {
  const read = (name: keyof typeof FILES) => new Uint8Array(readFileSync(corpusFile(FILES[name])))
  const stores = (part: (name: string) => string) =>
    ['customXml/item1.xml', 'customXml/item2.xml', 'customXml/item3.xml', 'docProps/core.xml'].map(
      // the save stamps the core properties' time and revision
      (name) => (part(name) ?? '').replace(/<(dcterms:modified|cp:revision)[^]*?<\/\1>/g, ''),
    )
  const original = async (name: keyof typeof FILES) => {
    const files = unzipSync(read(name))
    return stores((n) => (files[n] ? strFromU8(files[n]) : ''))
  }

  it("Word's bound-control files keep their bindings and values through edits and a reopen", async () => {
    // tdf138093B: deleting the paragraph of one date control leaves the other bound
    {
      const { parsed, editor } = await open(read('tdf138093B'))
      const at = find(editor, '2017')
      const $at = editor.state.doc.resolve(at.from)
      editor.view.dispatch(editor.state.tr.delete($at.before(1), $at.after(1)))
      const saved = await save(parsed, editor)
      expect(saved.part('word/document.xml')).toContain('2018')
      expect(saved.bindings).toBe(1)
      expect(stores(saved.part)).toEqual(await original('tdf138093B'))
    }
    // hyperlink-binding-test: bold in the last control, whose value has a tab
    {
      const { parsed, editor } = await open(read('hyperlink'))
      const second = find(editor, 'second line')
      editor.view.dispatch(
        editor.state.tr.addMark(second.from, second.to, editor.schema.marks.bold!.create()),
      )
      const saved = await save(parsed, editor)
      expect(saved.bindings).toBe(6)
      expect(stores(saved.part)).toEqual(await original('hyperlink'))
    }
    // tdf81507: a no-break hyphen in the multi-line description is written to the core properties
    {
      const { parsed, editor } = await open(read('tdf81507'))
      editor.view.dispatch(editor.state.tr.insertText(NB_HYPHEN, find(editor, 'asdkjasdk').from))
      const saved = await save(parsed, editor)
      expect(saved.bindings).toBe(4)
      expect(saved.part('docProps/core.xml')).toContain(`${NB_HYPHEN}asdkjasdk`)
      const again = textOf(await parseDocx(saved.bytes))
      expect(again.split(`${NB_HYPHEN}asdkjasdk`)).toHaveLength(5)
    }
    // 34a-mapped: typing over one Ann updates every control of the name
    {
      const { parsed, editor } = await open(read('mapped'))
      const count = (parsed.internal.documentXml.match(/<w:dataBinding\b/g) ?? []).length
      type(editor, find(editor, 'Ann', 1), 'Bob')
      const saved = await save(parsed, editor)
      expect(saved.bindings).toBe(count)
      expect(saved.part('customXml/item1.xml')).toContain('Bob')
      // the first paragraph quotes the custom XML part
      const [, ...cases] = textOf(await parseDocx(saved.bytes)).split('|')
      expect(cases.join('|')).not.toContain('Ann')
    }
    // a control around a table cell and a nested cover-page control write to the core properties
    for (const [name, value] of [
      ['cell', 'Android Security Final Design Report'],
      ['cover', 'Jochen Schlingloff'],
    ] as const) {
      const { parsed, editor } = await open(read(name))
      const count = (parsed.internal.documentXml.match(/<w:dataBinding\b/g) ?? []).length
      editor.view.dispatch(editor.state.tr.insertText('REVIEWED ', find(editor, value).from))
      const saved = await save(parsed, editor)
      expect(saved.bindings).toBe(count)
      expect(saved.part('docProps/core.xml')).toContain(`REVIEWED ${value}`)
      const again = (await parseDocx(saved.bytes)).internal.documentXml
      expect(again.match(/REVIEWED/g)).toHaveLength(1)
    }
  }, 120_000)

  // A bold save rebuilds every paragraph and must keep every content control (controls in table
  // cells, nested in another control, docs-source-roundtrip.md). The pass drops a binding only
  // on the empty part of a control the editor splits around a tracked change.
  const EDITOR_CHANGED = ['34b-tracked.docx (bold): 10 -> 9']
  const count = (xml: string) => xml.match(/<w:dataBinding\b/g)?.length ?? 0
  const controlIds = (xml: string) =>
    new Set(
      [...xml.matchAll(/<w:sdtPr\b[^>]*>(?:(?!<\/w:sdtPr>)[^])*?<w:id w:val="(-?\d+)"/g)].map(
        (m) => m[1],
      ),
    )

  it('an unedited save, and one that bolds everything, of each corpus file with bindings keeps every content control, writes no store and drops no binding', async () => {
    const names = readdirSync(CORPUS, { recursive: true, encoding: 'utf8' }).filter((name) =>
      name.endsWith('.docx'),
    )
    const changed: string[] = []
    let bound = 0
    for (const name of names) {
      const bytes = new Uint8Array(readFileSync(join(CORPUS, name)))
      if (!Buffer.from(bytes).includes('customXml')) continue
      let files: Record<string, Uint8Array> = {}
      try {
        files = unzipSync(bytes)
      } catch {
        continue
      }
      const before = (part: string) => (files[part] ? strFromU8(files[part]) : '')
      if (!before('word/document.xml').includes('<w:dataBinding')) continue
      bound++
      for (const bold of [false, true]) {
        const { parsed, editor } = await open(bytes)
        if (bold) {
          const all = editor.schema.marks.bold!.create()
          editor.view.dispatch(editor.state.tr.addMark(0, editor.state.doc.content.size, all))
        }
        const json = editor.getJSON() as PmNode
        editor.destroy()
        const plan = pmDocToSavePlan(json, parsed.blocks, parsed.extras.elements)
        const written: string[] = []
        const saved = await saveDocx(parsed, plan.saveBlocks, {
          documentPass: (xml, pkg) =>
            writeDataBindings(xml, { ...pkg, write: (p) => !!written.push(p) }),
        })
        const after = strFromU8(unzipSync(saved)['word/document.xml']!)
        const passed = count(after)
        const expected = count(parsed.internal.documentXml)
        const line = `${name.split('/').pop()}${bold ? ' (bold)' : ''}: ${expected} -> ${passed}`
        const kept = controlIds(after)
        const lost = [...controlIds(parsed.internal.documentXml)].filter((id) => !kept.has(id))
        if (
          (passed !== expected && !EDITOR_CHANGED.includes(line)) ||
          written.length > 0 ||
          lost.length > 0
        )
          changed.push(`${line} ${written} lost ${lost.length}`)
      }
    }
    expect(bound).toBeGreaterThanOrEqual(87)
    expect(changed).toEqual([])
  }, 600_000)
})

const italic = { op: 'setFont', target: { blockIndexes: [0] }, italic: true }
const center = { op: 'setParagraphFormat', target: italic.target, align: 'center' }
const replace = { op: 'findReplace', find: 'Eric', replace: 'Alex' }
const rewrite = { startBlockIndex: 0, endBlockIndex: 0, html: '<p>Alex White</p>' }
async function edit(
  bytes: Uint8Array,
  op: typeof center | typeof italic | typeof replace | typeof rewrite,
  track?: { author: string },
) {
  const { parsed, editor } = await open(bytes)
  const result = await executeTool(
    editor,
    'op' in op
      ? { id: '1', name: 'apply_ops', input: { ops: [op] } }
      : { id: '1', name: 'replace_blocks', input: op },
    { bullet: null, ordered: null },
    track,
  )
  expect(result.mutated, result.output).toBe(true)
  return save(parsed, editor)
}
const nameRun = run('Eric White')
it.each([replace, italic])('Docs edits write through a package-relative binding', async (op) => {
  const extraParts = store('<ns0:name>Eric White</ns0:name>').map((part) => ({
    ...part,
    path: part.path.replace('customXml', 'customXML'),
  }))
  extraParts[2]!.xml = RELS('/customXML/itemProps1.xml')
  const bytes = await buildDocx({
    bodyXml: bound(path('name'), `<w:p>${nameRun}</w:p>`),
    extraParts,
  })
  const { part, bindings } = await edit(bytes, op)
  const value = op === italic ? 'Eric White' : 'Alex White'
  expect(part('word/document.xml')).toContain(value)
  expect(bindings).toBe(1)
  expect(part('customXML/item1.xml')).toContain(`<ns0:name>${value}</ns0:name>`)
  if (op === italic) expect(part('word/document.xml')).toContain('<w:i/')
})
it.each([italic, replace, center])(
  'Docs edits keep symbols inside and outside check boxes',
  async (op) => {
    const sym = '<w:sym w:font="Symbol" w:char="F0D6"/>'
    const box = `<w:sdt><w:sdtPr><w14:checkbox><w14:checked w14:val="1"/><w14:checkedState w14:val="00D6" w14:font="Symbol"/></w14:checkbox></w:sdtPr><w:sdtContent><w:r>${sym}</w:r></w:sdtContent></w:sdt>`
    const bytes = await buildDocx({ bodyXml: `<w:p>${nameRun}<w:r>${sym}</w:r>${box}</w:p>` })
    const xml = (await edit(bytes, op)).part('word/document.xml')
    expect(xml).toContain(
      op === italic ? '<w:i/' : op === center ? '<w:jc w:val="center"' : 'Alex White',
    )
    expect(xml.split(sym)).toHaveLength(3)
    expect(xml.split('<w:sdtContent>')[1]).toContain(sym)
    expect(xml).toContain('<w14:checked w14:val="1"')
  },
)

it.each([true, false])(
  'a paragraph rewrite keeps a control around the whole line (inline %s)',
  async (inline) => {
    const bodyXml = inline
      ? `<w:p>${bound(path('name'), nameRun)}</w:p>`
      : bound(path('name'), `<w:p>${nameRun}</w:p>`)
    const { bindings, part } = await edit(
      await buildDocx({ bodyXml, extraParts: store('<ns0:name>Eric White</ns0:name>') }),
      rewrite,
    )
    expect(bindings).toBe(1)
    expect(part('customXml/item1.xml')).toContain('Alex White')
  },
)

it('Docs edits keep special characters and fields in controls', async () => {
  const ptab = '<w:ptab w:alignment="right" w:relativeTo="margin" w:leader="none"/>'
  const field = '<w:fldSimple w:instr=" PAGE "><w:r><w:t>1</w:t></w:r></w:fldSimple>'
  const bodyXml = `<w:p>${nameRun}<w:r><w:noBreakHyphen/>${ptab}<w:cr/></w:r><w:sdt><w:sdtPr><w:id w:val="7"/></w:sdtPr><w:sdtContent>${field}</w:sdtContent></w:sdt></w:p>`
  const xml = (await edit(await buildDocx({ bodyXml }), italic)).part('word/document.xml')
  expect(xml).toContain('<w:noBreakHyphen/>')
  expect(xml).toContain(ptab)
  expect(xml).toContain('<w:cr/>')
  expect(xml.split('<w:sdtContent>')[1]?.split('</w:sdtContent>')[0]).toContain('PAGE')
})

it('replacing a check mark updates the bound attribute', async () => {
  const box = bound(
    path('VAT') + '/@applies',
    run('☒'),
    '<w14:checkbox><w14:checked w14:val="1"/></w14:checkbox>',
  )
  const bytes = await buildDocx({
    bodyXml: '<w:p>' + box + '</w:p>',
    extraParts: store('<ns0:VAT applies="true"/>'),
  })
  const {
    part,
    bindings,
    bytes: unchecked,
  } = await edit(bytes, { ...replace, find: '☒', replace: '☐' })
  expect(part('word/document.xml')).toContain('w14:checked w14:val="0"')
  expect(part('word/document.xml')).toContain('☐')
  expect(part('customXml/item1.xml')).toContain('applies="false"')
  expect(bindings).toBe(1)
  const checked = await edit(unchecked, { ...replace, find: '☐', replace: '☒' })
  expect(checked.part('customXml/item1.xml')).toContain('applies="true"')
  expect(checked.part('word/document.xml')).toContain('w14:checked w14:val="1"')
})

it('replacing a date updates its metadata and mapped value', async () => {
  const date =
    '<w:date w:fullDate="2015-01-29T00:00:00Z"><w:dateFormat w:val="d MMMM yyyy"/><w:lid w:val="fr-FR"/><w:storeMappedDataAs w:val="dateTime"/></w:date>'
  const find = '29 janvier 2015'
  const bytes = await buildDocx({
    bodyXml: bound(path('date'), '<w:p>' + run(find) + '</w:p>', date),
    extraParts: store('<ns0:date>2015-01-29T00:00:00</ns0:date>'),
  })
  for (const value of ['28 février 2015', '29 février 2015']) {
    const { part, bindings } = await edit(bytes, { ...replace, find, replace: value })
    const xml = part('word/document.xml')
    expect(xml).toContain(value)
    if (value.startsWith('28')) expect(xml).toContain('w:fullDate="2015-02-28T00:00:00Z"')
    else expect(xml).not.toContain('w:fullDate')
    expect(part('customXml/item1.xml')).toContain(
      value.startsWith('28') ? '2015-02-28T00:00:00' : value,
    )
    expect(bindings).toBe(1)
  }
})

it('edited rich text loses its binding, whose stored text Word would show again', async () => {
  const rich = (name: string, content: string, type: string) =>
    bound(path(name), content, type).replace('<w:dataBinding', '<w15:dataBinding')
  const bytes = await buildDocx({
    bodyXml: rich(
      'notes',
      rich('terms', para('Eric White'), '<w:richText/>') + rich('other', para('Kept'), ''),
      '<w15:repeatingSection/>',
    ),
    extraParts: store('<ns0:terms>Eric White</ns0:terms>'),
  })
  const xml = (await edit(bytes, replace)).part('word/document.xml')
  expect(xml).toContain('Alex White')
  expect(xml).not.toContain(path('terms'))
  expect(xml).toContain(path('other'))
  expect(xml).toContain(path('notes'))
})

it('rich text stored as XML is neither shown nor overwritten, whether its control names its type or not', async () => {
  const stored = '&lt;pkg:package&gt;Eric White&lt;/pkg:package&gt;'
  for (const type of ['<w:richText/>', '']) {
    const bytes = await buildDocx({
      bodyXml:
        bound(path('terms'), '<w:p>' + run('Eric White') + '</w:p>', type).replace(
          '<w:dataBinding',
          '<w15:dataBinding',
        ) + bound(path('name'), '<w:p>' + run('cached') + '</w:p>'),
      extraParts: store(`<ns0:terms>${stored}</ns0:terms><ns0:name>Plain</ns0:name>`),
    })
    expect(textOf(await parseDocx(bytes))).toBe('Eric White|Plain')
    const { part } = await edit(bytes, replace)
    expect(part('word/document.xml')).toContain('Alex White')
    expect(part('word/document.xml')).not.toContain(path('terms'))
    expect(part('word/document.xml')).toContain(path('name'))
    expect(part('customXml/item1.xml')).toContain(stored)
  }
})

it('Accept and Reject keep the binding and save the resolved inline value', async () => {
  for (const [type, oldText, newText, oldValue, newValue] of [
    ['<w14:checkbox><w14:checked w14:val="1"/></w14:checkbox>', '☒', '☐', 'true', 'false'],
    [
      '<w:date w:fullDate="2015-01-29T00:00:00Z"><w:dateFormat w:val="d MMMM yyyy"/><w:lid w:val="fr-FR"/><w:storeMappedDataAs w:val="date"/></w:date>',
      '29 janvier 2015',
      '28 février 2015',
      '2015-01-29',
      '2015-02-28',
    ],
    ['<w:text/>', 'Eric', 'Alex', 'Eric', 'Alex'],
  ] as const) {
    const bytes = await buildDocx({
      bodyXml: '<w:p>' + bound(path('value'), run(oldText), type) + '</w:p>',
      extraParts: store(`<ns0:value>${oldValue}</ns0:value>`),
    })
    const pending = await edit(
      bytes,
      { ...replace, find: oldText, replace: newText },
      { author: 'Lee' },
    )
    expect(pending.bindings).toBe(1)
    const change = `<w:del w:id="1" w:author="Lee"><w:r><w:delText>${oldText}</w:delText></w:r></w:del><w:ins w:id="2" w:author="Lee">${run(newText)}</w:ins>`
    const imported = await buildDocx({
      bodyXml: '<w:p>' + bound(path('value'), change, type) + '</w:p>',
      extraParts: store(`<ns0:value>${oldValue}</ns0:value>`),
    })
    for (const input of [imported, pending.bytes])
      for (const accept of [true, false]) {
        const { parsed, editor } = await open(input)
        if (accept) acceptAllRevisions(editor)
        else rejectAllRevisions(editor)
        const { part, bindings } = await save(parsed, editor)
        const xml = part('word/document.xml')
        if (type.includes('checkbox'))
          expect(xml).toContain(`w14:checked w14:val="${accept ? 0 : 1}"`)
        if (type.includes('fullDate'))
          expect(xml).toContain(`w:fullDate="${accept ? newValue : oldValue}T00:00:00Z"`)
        expect(xml).toContain(accept ? newText : oldText)
        expect(xml).not.toMatch(/<w:(ins|del) /)
        expect(bindings, xml).toBe(1)
        expect(part('customXml/item1.xml')).toContain(
          `<ns0:value>${accept ? newValue : oldValue}</ns0:value>`,
        )
      }
  }
})

it('tracked replacement writes the accepted text and Reject restores the bound value', async () => {
  const bytes = await buildDocx({
    bodyXml: '<w:p>' + bound(path('name'), nameRun) + '</w:p>',
    extraParts: store('<ns0:name>Eric White</ns0:name>'),
  })
  const saved = await edit(bytes, replace, { author: 'Lee' })
  expect(saved.bindings).toBe(1)
  expect(saved.part('customXml/item1.xml')).toContain('Alex White')
  const { parsed, editor } = await open(saved.bytes)
  rejectAllRevisions(editor)
  const rejected = await save(parsed, editor)
  expect(rejected.bindings).toBe(1)
  expect(rejected.part('customXml/item1.xml')).toContain('Eric White')
  expect(textOf(await parseDocx(rejected.bytes))).toBe('Eric White')
})

it('filling a paragraph placeholder clears its flag and style', async () => {
  const bodyXml =
    '<w:sdt><w:sdtPr><w:id w:val="5"/><w:showingPlcHdr/><w:text/></w:sdtPr><w:sdtContent><w:p><w:r><w:rPr><w:rStyle w:val="PlaceholderText"/></w:rPr><w:t>[Company]</w:t></w:r></w:p></w:sdtContent></w:sdt>'
  const { part } = await edit(await buildDocx({ bodyXml }), {
    ...replace,
    find: '[Company]',
    replace: 'Acme',
  })
  const xml = part('word/document.xml')
  expect(xml).toContain('Acme')
  expect(xml).not.toMatch(/showingPlcHdr|PlaceholderText/)
})

it('a date of two-digit years is read as Windows reads it', () => {
  const read = (text: string) => readFieldDate(text, 'M/d/yy', 'en-US')?.getFullYear()
  expect([read('3/5/99'), read('3/5/50'), read('3/5/49'), read('2/30/20')]).toEqual([
    1999,
    1950,
    2049,
    undefined,
  ])
})
