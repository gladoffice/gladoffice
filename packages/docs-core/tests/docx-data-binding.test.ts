// SPDX-License-Identifier: Apache-2.0
// Data-bound content controls (docs/spec/docs-word-fidelity.md, 16).
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Editor } from '@tiptap/core'
import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { parseDocx as parseEngine, saveDocx, type ParsedDocFull } from '@gladoffice/docx-engine'
import { buildDocx } from '../../docx-engine/tests/helpers/build-docx'
import { mainCheckoutParent, OFFICE_CORPUS } from '../../../tools/corpus/corpus.mjs'
import { refreshDataBindings, writeDataBindings } from '../src/docx-data-binding'
import { blocksToPmDoc, pmDocToSavePlan, type PmNode } from '../src/editor/convert'
import { editorExtensions } from '../src/editor/extensions'

const parseDocx = (bytes: Uint8Array) => parseEngine(bytes, { documentPass: refreshDataBindings })
const NB_HYPHEN = String.fromCharCode(0x2011)

const STORE_ID = '{11111111-2222-3333-4444-555555555555}'
const CORE_ID = '{6C3C8BC8-F283-45AE-878A-BAB7291924A1}'

const customParts = (itemXml: string) => [
  { path: 'customXml/item1.xml', xml: itemXml, contentType: 'application/xml' },
  {
    path: 'customXml/itemProps1.xml',
    xml:
      `<ds:datastoreItem ds:itemID="${STORE_ID.toLowerCase()}" ` +
      'xmlns:ds="http://schemas.openxmlformats.org/officeDocument/2006/customXml"/>',
    contentType: 'application/vnd.openxmlformats-officedocument.customXmlProperties+xml',
  },
]
const store = (body: string) => customParts(`<ns0:root xmlns:ns0="urn:x">${body}</ns0:root>`)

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
        `<w:p>${bound(path('c'), run('x'))}</w:p>`,
      extraParts: store('<ns0:a>Ann</ns0:a><ns0:b>Bo</ns0:b><ns0:c>Cy</ns0:c>'),
    })
    const { parsed, editor } = await open(bytes)
    // a line break in a single-line control; one node's controls edited to different texts
    editor.view.dispatch(editor.state.tr.insertText('\n', find(editor, 'Ann').from + 1))
    editor.view.dispatch(editor.state.tr.insertText('2', find(editor, 'Bo', 1).to - 1))
    editor.view.dispatch(editor.state.tr.insertText('1', find(editor, 'Bo', 0).to - 1))
    const saved = await save(parsed, editor)
    expect(saved.bindings).toBe(1)
    expect(saved.part('customXml/item1.xml')).toContain('<ns0:a>Ann</ns0:a><ns0:b>Bo</ns0:b>')
    expect(textOf(await parseDocx(saved.bytes))).toBe('A\nnn|B1o B2o|Cy')
    // a tracked deletion, as the editor writes it: the control is split around the w:del
    const written: string[] = []
    const pkg = {
      names: ['customXml/item1.xml', 'customXml/itemProps1.xml'],
      read: async (name: string) =>
        Object.fromEntries(store('<ns0:a>Ann</ns0:a>').map((p) => [p.path, p.xml]))[name],
      write: (name: string) => void written.push(name),
    }
    const deleted = '<w:r><w:delText>n</w:delText></w:r>'
    const tracked =
      `<w:p>${bound(path('a'), run('An'))}<w:del w:id="1" w:author="x">` +
      `${bound(path('a'), deleted)}</w:del></w:p>`
    expect(await writeDataBindings(tracked, pkg)).not.toContain('w:dataBinding')
    expect(await writeDataBindings(bound(path('a'), run('Ann')), pkg)).toContain('w:dataBinding')
    expect(written).toEqual([])
  })

  it('the save reads a binding however it is spelled and writes only the node it names', async () => {
    const written = new Map<string, string>()
    const parts: Record<string, string> = {
      'customXml/item1.xml':
        '<a:r xmlns:a="urn:a" xmlns:b="urn:b"><a:v>one</a:v><b:v>two</b:v></a:r>',
      // the relationship, not the file name, pairs item1 with itemProps2
      'customXml/itemProps2.xml': `<ds:datastoreItem ds:itemID="${STORE_ID}" xmlns:ds="urn:ds"/>`,
      'customXml/_rels/item1.xml.rels':
        '<Relationships><Relationship Target="itemProps2.xml"/></Relationships>',
      'customXml/item2.xml': '<a:r xmlns:a="urn:a"><a:v>wrong</a:v></a:r>',
    }
    const pkg = {
      names: Object.keys(parts),
      read: async (name: string) => parts[name],
      write: (name: string, xml: string) => void written.set(name, xml),
    }
    const control = (binding: string, text: string) =>
      `<w:p><w:sdt><w:sdtPr>${binding}<w:text/></w:sdtPr><w:sdtContent>${run(text)}</w:sdtContent></w:sdt></w:p>`
    const xml =
      control(
        `<w:dataBinding w:prefixMappings="xmlns:p='urn:b'" w:xpath='/p:r[1]/p:v[1]' w:storeItemID='${STORE_ID}'/>`,
        'one',
      ) +
      control(
        `<w:dataBinding w:prefixMappings="xmlns:p='urn:a' xmlns:q='urn:b'" w:xpath="/p:r[1]/q:v[1]" w:storeItemID="${STORE_ID}"></w:dataBinding>`,
        'two\nlines',
      )
    // single quotes, a prefix that names a namespace with no such element: nothing is read
    // there; a closed binding element goes whole when its control cannot be written
    const out = await writeDataBindings(xml, pkg)
    expect(out.match(/<w:dataBinding\b/g)).toHaveLength(1)
    expect(out).not.toContain('</w:dataBinding>')
    expect(written.size).toBe(0)
    const edited = await writeDataBindings(
      xml.replace('>one<', '>uno<').replace('two\nlines', 'deux'),
      pkg,
    )
    expect(edited.match(/<w:dataBinding\b/g)).toHaveLength(2)
    expect([...written]).toEqual([
      ['customXml/item1.xml', expect.stringContaining('<a:v>one</a:v><b:v>deux</b:v>')],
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
})
