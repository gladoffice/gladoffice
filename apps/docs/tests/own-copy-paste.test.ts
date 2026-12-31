// SPDX-License-Identifier: Apache-2.0
// Cut, copy and paste inside one document (docs/spec/docs-native-clipboard.md, Own copies).
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import { strFromU8, unzipSync } from 'fflate'
import { parseDocx } from '@gladoffice/docx-engine'
import type { Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { NodeSelection, TextSelection } from '@tiptap/pm/state'
import { mountHfEditor } from '@gladoffice/docs-core/editor/hf-editor'
import { pasteReader } from '@gladoffice/docs-core/editor/paste-source'
import { bookmarkRanges } from '@gladoffice/docs-core/editor/bookmarks'
import { moveBlocks } from '@gladoffice/docs-core/editor/move-block'
import { CellSelection } from '@tiptap/pm/tables'
import { mergeCells } from '@gladoffice/docs-core/editor/merged-cells'
import { box, table } from './helpers/cell-file'
import {
  buildDocx,
  IMAGE_PARAGRAPH_XML,
} from '../../../packages/docx-engine/tests/helpers/build-docx'
import {
  act,
  nativeRoot,
  nativeRootEnvironment,
  preloadNativeRoot,
  NATIVE_ROOT_PRELOAD_MS,
} from './helpers/native-test-ui'

// jsdom takes about 0.4 s for the computed style of one text box, several times a paste
vi.setConfig({ testTimeout: 60_000 })
beforeAll(async () => {
  await preloadNativeRoot()
  await pasteReader.ready()
}, NATIVE_ROOT_PRELOAD_MS)
beforeEach(() => {
  nativeRootEnvironment()
  vi.stubGlobal('ClipboardEvent', class extends Event {})
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const run = (text: string, props = '') =>
  `<w:r>${props}<w:t xml:space="preserve">${text}</w:t></w:r>`
const para = (content: string) => `<w:p>${content}</w:p>`
const mark = (type: string) => `<w:r><w:fldChar w:fldCharType="${type}"/></w:r>`
const field = (code: string, result: string) =>
  `${mark('begin')}<w:r><w:instrText xml:space="preserve"> ${code} </w:instrText></w:r>${mark('separate')}${result}${mark('end')}`
const NOTE = '<w:r><w:footnoteReference w:id="2"/></w:r>'
const COMMENTED = `<w:commentRangeStart w:id="5"/>${run('Commented')}<w:commentRangeEnd w:id="5"/><w:r><w:commentReference w:id="5"/></w:r>`
const EQUATION =
  '<w:p><m:oMathPara><m:oMath><m:r><m:t>a+b=c</m:t></m:r></m:oMath></m:oMathPara></w:p>'
const TEXT_BOX = `<w:p><w:r><w:pict xmlns:v="urn:schemas-microsoft-com:vml"><v:shape style="width:200pt;height:60pt"><v:textbox><w:txbxContent>${para(run('Box text'))}</w:txbxContent></v:textbox></v:shape></w:pict></w:r></w:p>`
const CHART =
  '<w:p><w:r><w:drawing><wp:inline><wp:extent cx="3000000" cy="2000000"/><wp:docPr id="7" name="Chart 7"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" r:id="rId30"/></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>'
const PAGE_SECTION =
  '<w:p><w:pPr><w:sectPr><w:pgSz w:w="12240" w:h="15840"/></w:sectPr></w:pPr></w:p>'
const TABLE =
  '<w:tbl><w:tblPr><w:tblW w:w="3000" w:type="dxa"/><w:tblBorders><w:top w:val="double" w:sz="12" w:space="0" w:color="FF0000"/></w:tblBorders></w:tblPr><w:tblGrid><w:gridCol w:w="1000"/><w:gridCol w:w="2000"/></w:tblGrid><w:tr>' +
  `<w:tc><w:tcPr><w:tcW w:w="1000" w:type="dxa"/></w:tcPr>${para(run('c1'))}</w:tc><w:tc><w:tcPr><w:tcW w:w="2000" w:type="dxa"/></w:tcPr>${para(run('c2'))}</w:tc></w:tr></w:tbl>`

const W = 'application/vnd.openxmlformats-officedocument.wordprocessingml'
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
const note = (id: number, content: string) =>
  `<w:footnote w:id="${id}">${para(`<w:r><w:footnoteRef/></w:r>${content}`)}</w:footnote>`
const values = (tag: string, inner: string) => `<c:${tag}><c:v>${inner}</c:v></c:${tag}>`

/** "Start" with note 1, the case's blocks, "Closing" and an empty line. */
const body = (blocks: string) =>
  `${para(run('Start') + NOTE.replace('"2"', '"1"'))}${blocks}${para(run('Closing'))}<w:p/>`
/** `title`: the document's own, which a bound control shows */
const docx = (blocks: string, { note2 = run('Second note'), title = '' } = {}) =>
  buildDocx({
    bodyXml: body(blocks),
    withImage: blocks.includes('rId10'),
    extraRels:
      `<Relationship Id="rId20" Type="${REL}/footnotes" Target="footnotes.xml"/>` +
      `<Relationship Id="rId21" Type="${REL}/comments" Target="comments.xml"/>` +
      `<Relationship Id="rId30" Type="${REL}/chart" Target="charts/chart1.xml"/>`,
    extraParts: [
      {
        path: 'word/footnotes.xml',
        contentType: `${W}.footnotes+xml`,
        xml: `<w:footnotes ${NS}>${note(1, run('First note'))}${note(2, note2)}</w:footnotes>`,
      },
      ...(title
        ? [
            {
              path: 'docProps/core.xml',
              contentType: 'application/vnd.openxmlformats-package.core-properties+xml',
              xml: `<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${title}</dc:title></cp:coreProperties>`,
            },
          ]
        : []),
      {
        path: 'word/comments.xml',
        contentType: `${W}.comments+xml`,
        xml: `<w:comments ${NS}>${[5, 8]
          .filter((id) => id === 5 || blocks.includes(`w:id="${id}"`))
          .map(
            (id) =>
              `<w:comment w:id="${id}" w:author="Ann">${para(run('Please check'))}</w:comment>`,
          )
          .join('')}</w:comments>`,
      },
      {
        path: 'word/charts/chart1.xml',
        contentType: 'application/vnd.openxmlformats-officedocument.drawingml.chart+xml',
        xml: `<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart><c:plotArea><c:barChart><c:ser><c:tx>${values('strRef', 'S')}</c:tx><c:val><c:numLit><c:pt idx="0"><c:v>4</c:v></c:pt></c:numLit></c:val></c:ser></c:barChart></c:plotArea></c:chart></c:chartSpace>`,
      },
    ],
  })

type Parts = Parameters<typeof docx>[1]
async function open(blocks: string, parts?: Parts) {
  const { controller } = await nativeRoot()
  await load(controller, blocks, parts)
  return controller
}
type Controller = Awaited<ReturnType<typeof nativeRoot>>['controller']
async function load(controller: Controller, blocks: string, parts?: Parts) {
  const bytes = await docx(blocks, parts)
  const opened = await controller.initializeDocument({
    file: { id: 'own.docx', name: 'own.docx' },
    docxBytes: bytes,
    parsed: await parseDocx(bytes),
  })
  expect(opened).toBe(true)
  flushSync()
}

/** The clipboard a copy or cut wrote. */
function take(editor: Editor, type: 'copy' | 'cut') {
  const held = new Map<string, string>()
  send(editor, type, {
    items: [],
    clearData: () => held.clear(),
    setData: (kind: string, value: string) => held.set(kind, value),
    getData: (kind: string) => held.get(kind) ?? '',
  })
  return { html: held.get('text/html') ?? '', text: held.get('text/plain') ?? '' }
}
function send(editor: Editor, type: string, clipboardData: object) {
  const event = new Event(type, { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'clipboardData', { value: clipboardData })
  act(() => editor.view.dom.dispatchEvent(event))
}
const paste = (editor: Editor, held: { html: string; text: string }) =>
  send(editor, 'paste', {
    items: [],
    files: [],
    types: ['text/html', 'text/plain'],
    getData: (kind: string) => (kind === 'text/html' ? held.html : held.text),
  })

const select = (editor: Editor, from: number, to = from) =>
  act(() =>
    editor.view.dispatch(
      editor.state.tr.setSelection(TextSelection.create(editor.state.doc, from, to)),
    ),
  )
/** the whole blocks from `first` to `last` */
function selectBlocks(editor: Editor, first: number, last = first) {
  const { doc } = editor.state
  let from = 0
  for (let i = 0; i < first; i++) from += doc.child(i).nodeSize
  let to = from
  for (let i = first; i <= last; i++) to += doc.child(i).nodeSize
  if (first === last && doc.child(first).isAtom) selectNode(editor, first)
  else select(editor, from + 1, to - 1)
}
function selectNode(editor: Editor, index: number) {
  const { doc, tr } = editor.state
  let from = 0
  for (let i = 0; i < index; i++) from += doc.child(i).nodeSize
  act(() => editor.view.dispatch(tr.setSelection(NodeSelection.create(doc, from))))
}
/** the caret after the first letter of `text` */
function selectIn(editor: Editor, text: string) {
  let at = 0
  editor.state.doc.descendants((n, pos) => void (n.text === text && (at = pos + 1)))
  select(editor, at)
}
const toEnd = (editor: Editor) => select(editor, editor.state.doc.content.size - 1)
function newLine(editor: Editor) {
  act(() => editor.commands.insertContentAt(editor.state.doc.content.size, '<p></p>'))
  toEnd(editor)
}

async function saved(controller: Controller) {
  const { bytes } = await controller.serializeDocument({ embedFonts: false })
  const zip = unzipSync(bytes)
  const part = (name: string) => (zip[name] ? strFromU8(zip[name]) : '')
  const xml = part('word/document.xml')
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  expect(doc.querySelector('parsererror')?.textContent ?? '').toBe('')
  await parseDocx(bytes)
  return { xml, part, tail: xml.slice(xml.indexOf('Closing')), zip }
}
const all = (xml: string, pattern: RegExp) => [...xml.matchAll(pattern)].map((m) => m[1])

describe('cut and paste inside one document', () => {
  const inline: Record<string, [string, string[]]> = {
    footnote: [para(run('Note') + NOTE + run(' after')), ['<w:footnoteReference ']],
    comment: [
      para(COMMENTED + run(' tail')),
      [
        '<w:commentRangeStart w:id="5"/>',
        '<w:commentRangeEnd w:id="5"/>',
        '<w:commentReference w:id="5"/>',
      ],
    ],
    'cross-reference': [para(run('See ') + field('REF here \\h', run('target'))), ['REF here \\h']],
    'index entry': [para(run('Entry') + field('XE "Entry"', '')), ['XE "Entry"']],
    ruby: [
      para(
        `<w:r><w:ruby><w:rubyPr><w:hps w:val="10"/></w:rubyPr><w:rt>${run('かん')}</w:rt><w:rubyBase>${run('漢')}</w:rubyBase></w:ruby></w:r>${run(' end')}`,
      ),
      ['漢', 'かん', '<w:ruby>'],
    ],
    'tracked change': [
      para(`${run('Was ')}<w:ins w:id="11" w:author="Ann">${run('added')}</w:ins>`),
      ['w:author="Ann"'],
    ],
    'inline equation': [
      para(`${run('So ')}<m:oMath><m:r><m:t>x=1</m:t></m:r></m:oMath>${run(' holds')}`),
      ['<m:t>x=1</m:t>'],
    ],
    equation: [EQUATION, ['<m:t>a+b=c</m:t>']],
    'text box': [TEXT_BOX, ['Box text', '<v:textbox>']],
    'table of contents': [para(field('TOC \\o "1-3"', run('Contents one'))), ['TOC \\o "1-3"']],
    chart: [CHART, ['r:id="rId30"']],
    table: [TABLE, ['c2', '<w:gridCol w:w="1000"/>']],
  }
  it.each(Object.entries(inline))('Docs cut and paste keeps a %s', async (_name, [xml, kept]) => {
    const controller = await open(xml)
    const { editor } = controller
    selectBlocks(editor, 1)
    const held = take(editor, 'cut')
    toEnd(editor)
    paste(editor, held)
    const { tail, xml: whole } = await saved(controller)
    for (const piece of kept) {
      expect(tail).toContain(piece)
      expect(whole.split(piece).length, piece).toBe(body(xml).split(piece).length)
    }
  })

  const BOOKMARKED = para(
    `<w:bookmarkStart w:id="40" w:name="here"/>${run('Target')}<w:bookmarkEnd w:id="40"/>`,
  )
  /** the bookmarked paragraph's text, `whole` with the mark before it */
  function selectBookmarked(editor: Editor, whole: boolean) {
    const { doc } = editor.state
    const start = doc.child(0).nodeSize
    select(editor, whole ? start - 1 : start + 1, start + doc.child(1).nodeSize - 1)
  }
  it.each([
    ['a bookmark', true],
    ['a bookmark when its text alone is cut', false],
  ])('Docs cut and paste keeps %s', async (_name, whole) => {
    const controller = await open(BOOKMARKED)
    const { editor } = controller
    selectBookmarked(editor, whole)
    const held = take(editor, 'cut')
    toEnd(editor)
    paste(editor, held)
    const { tail, xml } = await saved(controller)
    expect(tail).toContain('w:name="here"')
    expect(xml.split('w:name="here"')).toHaveLength(2)
  })

  it('Docs paste of cut text into other text takes its bookmark along, and Undo gives it back', async () => {
    const controller = await open(BOOKMARKED)
    const { editor } = controller
    const named = () => {
      const { doc } = editor.state
      const { from, to } = bookmarkRanges(doc).get('here')!
      return doc.textBetween(from, to)
    }
    selectBookmarked(editor, false)
    const held = take(editor, 'cut')
    selectIn(editor, 'Closing')
    paste(editor, held)
    expect(named()).toBe('Target')
    act(() => editor.commands.undo())
    expect(named()).toBe('')
  })

  it('Docs paste of cut text back on its own line keeps its bookmark', async () => {
    const controller = await open(BOOKMARKED)
    const { editor } = controller
    selectBookmarked(editor, false)
    paste(editor, take(editor, 'cut'))
    expect(editor.state.doc.child(1).attrs.bookmarks).toEqual(['here'])
  })

  it('Docs copy and paste twice of a field without a result makes three, and Undo two again', async () => {
    const code = 'MERGEFIELD Name'
    const controller = await open(para(run('To ') + field(code, '')))
    const { editor } = controller
    const fields = () => {
      let found = 0
      editor.state.doc.descendants((n) => void (n.type.name === 'docXeMark' && found++))
      return found
    }
    const count = async () => (await saved(controller)).xml.split(code).length - 1
    const start = editor.state.doc.child(0).nodeSize + 1
    const to = start + editor.state.doc.child(1).content.size
    select(editor, start + 3, to)
    const held = take(editor, 'copy')
    expect(held.text).not.toMatch(/[«»\u200b]/)
    select(editor, to)
    paste(editor, held)
    paste(editor, held)
    expect([fields(), await count()]).toEqual([3, 3])
    act(() => editor.commands.undo())
    expect(fields()).toBe(2)
    act(() => editor.commands.undo())
    expect(fields()).toBe(1)
    // the copied HTML as another document gets it: with its token a field, without one nothing
    const html = held.html.replace(/ data-docs-clip="[^"]*"/, '')
    paste(editor, { html, text: held.text })
    paste(editor, { html, text: held.text })
    expect([fields(), await count()]).toEqual([3, 3])
    const { content } = editor.state.doc
    for (const token of ['', ` data-marker-clip="${'0'.repeat(32)}"`])
      paste(editor, { html: html.replace(/ data-marker-clip="[^"]*"/, token), text: '' })
    expect(editor.state.doc.content.eq(content)).toBe(true)
  })

  /** where `text` starts */
  function find(editor: Editor, text: string) {
    let at = -1
    editor.state.doc.descendants((n, pos) => {
      if (at < 0 && n.isTextblock && n.textContent.includes(text))
        at = pos + 1 + n.textContent.indexOf(text)
    })
    return at
  }
  /** the paragraph saved: fields as {code|result}, deleted text in [], inserted in () */
  const shape = async (controller: Controller) => {
    const { xml } = await saved(controller)
    const from = xml.indexOf('</w:p>') + 6
    const marks: Record<string, string> = {
      '"begin"': '{',
      '"begin" w:dirty="true"': '{!',
      '"begin" w:fldLock="true"': '{#',
      '"separate"': '|',
      '"end"': '}',
      '</w:ins>': ')',
      '</w:del>': ']',
    }
    return [
      ...xml
        .slice(from, xml.indexOf('</w:p>', from))
        .matchAll(
          /"(?:begin|separate|end)"(?: w:(?:dirty|fldLock)="true")?|<\/w:(?:ins|del)>|<w:(ins|del) |<w:(?:t|delText|instrText|delInstrText)(?: [^>]*)?>([^<]*)/g,
        ),
    ]
      .map((m) => marks[m[0]] ?? (m[1] ? (m[1] === 'ins' ? '(' : '[') : m[2]!.trim()))
      .join('')
  }
  const CODES = ['MERGEFIELD Name', 'REF Total \\h', 'PAGE', 'CITATION Lee24', 'DATE']
  const DEAR = (code: string) =>
    para(run('Dear ') + field(code, run('Smith')) + run(', keep these words, ok.'))

  it.each(CODES)('Docs paste of a copied %s is a field of its own', async (code) => {
    const controller = await open(DEAR(code))
    const { editor } = controller
    const at = find(editor, 'Smith')
    select(editor, at, at + 5)
    const held = take(editor, 'copy')
    select(editor, find(editor, 'ok.'))
    paste(editor, held)
    const one = `{${code}|Smith}`
    expect(await shape(controller)).toBe(`Dear${one}, keep these words,${one}ok.`)
    act(() => editor.commands.undo())
    // right beside the original, twice
    for (let i = 0; i < 2; i++) {
      select(editor, at + 5)
      paste(editor, held)
    }
    expect(await shape(controller)).toBe(`Dear${one}${one}${one}, keep these words, ok.`)
  })

  it.each(CODES)('Docs part of a %s cut and pasted takes no text between into it', async (code) => {
    const controller = await open(DEAR(code))
    const { editor } = controller
    const at = find(editor, 'Smith')
    select(editor, at + 3, at + 5)
    const held = take(editor, 'cut')
    select(editor, find(editor, 'ok.'))
    paste(editor, held)
    expect(await shape(controller)).toBe(`Dear{${code}|Smi}, keep these words,{${code}|th}ok.`)
  })

  it.each([true, false])('Docs a drag makes a field of its own (a copy: %s)', async (copy) => {
    const controller = await open(DEAR(CODES[0]!))
    const { view } = controller.editor
    const at = find(controller.editor, 'Smith')
    const from = copy ? at : at + 3
    select(controller.editor, from, at + 5)
    view.dragging = { slice: view.state.selection.content(), move: !copy }
    const pos = find(controller.editor, 'ok.')
    vi.spyOn(view, 'posAtCoords').mockReturnValue({ pos, inside: -1 })
    const drop = new Event('drop', { bubbles: true, cancelable: true })
    const dataTransfer = { files: [], items: [], types: [], getData: () => '' }
    Object.assign(drop, { dataTransfer, ctrlKey: copy, altKey: copy, clientX: 0, clientY: 0 })
    act(() => view.dom.dispatchEvent(drop))
    const [left, dropped] = copy ? ['Smith', 'Smith'] : ['Smi', 'th']
    expect(await shape(controller)).toBe(
      `Dear{MERGEFIELD Name|${left}}, keep these words,{MERGEFIELD Name|${dropped}}ok.`,
    )
  })

  it('Docs a whole field cut and pasted, and its Undo, keep its code, flags and revisions', async () => {
    const mark = (flag: string) => `<w:r><w:fldChar w:fldCharType="begin"${flag}/></w:r>`
    const flagged = (flag: string) => field('DATE', run('Smith')).replace(mark(''), mark(flag))
    const rule = field(
      `IF </w:instrText></w:r>${field('MERGEFIELD Sex', run('«Sex»'))}<w:r><w:instrText xml:space="preserve"> = "m" "Mr" "Mrs"`,
      run('Smith'),
    )
    const added = `<w:ins w:id="9" w:author="Ann">${run('mi')}</w:ins>`
    for (const [inner, expected] of [
      [rule, '{IF{MERGEFIELD Sex|«Sex»}= "m" "Mr" "Mrs"|Smith}'],
      [flagged(' w:dirty="true"'), '{!DATE|Smith}'],
      [flagged(' w:fldLock="true"'), '{#DATE|Smith}'],
      [field('MERGEFIELD Name', run('S') + added + run('th')), '{MERGEFIELD Name|S(mi)th}'],
    ] as const) {
      const controller = await open(TABLE.replace(run('c1'), run('Dear ') + inner + run(' ok.')))
      const { editor } = controller
      const before = await shape(controller)
      expect(before).toBe(`Dear${expected}ok.`)
      const at = find(editor, 'Smith')
      select(editor, at, at + 5)
      const held = take(editor, 'cut')
      paste(editor, held)
      expect(await shape(controller)).toBe(before)
      for (let i = 0; i < 2; i++) act(() => editor.commands.undo())
      act(() => editor.commands.insertContentAt(at - 2, 'est'))
      expect(await shape(controller)).toBe(before.replace('Dear', 'Deaestr'))
    }
  })

  it('Docs cut and paste of a chart saves the data changed before and after', async () => {
    const controller = await open(CHART)
    const { editor } = controller
    const change = (index: number, value: number) => {
      let at = 0
      for (let i = 0; i < index; i++) at += editor.state.doc.child(i).nodeSize
      const chart = structuredClone(editor.state.doc.child(index).attrs.chartDisplay)
      chart.series[0].values[0] = value
      act(() => editor.view.dispatch(editor.state.tr.setNodeAttribute(at, 'chartDisplay', chart)))
    }
    change(1, 41)
    selectBlocks(editor, 1)
    const held = take(editor, 'cut')
    toEnd(editor)
    paste(editor, held)
    expect((await saved(controller)).part('word/charts/chart1.xml')).toContain('>41<')
    change(editor.state.doc.childCount - 1, 42)
    expect((await saved(controller)).part('word/charts/chart1.xml')).toContain('>42<')
  })

  it('Docs cut and paste of part of a paragraph keeps its footnote and renumbers', async () => {
    const controller = await open(para(run('Note') + NOTE + run(' after')))
    const { editor } = controller
    const at = editor.state.doc.child(0).nodeSize
    select(editor, at + 1, at + 6)
    const held = take(editor, 'cut')
    select(editor, 1)
    paste(editor, held)
    const nums: unknown[] = []
    editor.state.doc.descendants((n) => {
      if (n.type.name === 'docNoteRef') nums.push([n.attrs.id, n.attrs.num])
    })
    expect(nums).toEqual([
      ['2', 1],
      ['1', 2],
    ])
  })

  it('Docs cut and paste of a picture between text keeps it', async () => {
    const png =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
    const controller = await open(para(run('Look')))
    const { editor } = controller
    act(() =>
      editor.commands.insertContentAt(editor.state.doc.child(0).nodeSize + 2, {
        type: 'docInlineImage',
        attrs: { dataUrl: png, widthPx: 20, heightPx: 20, rotDeg: 90 },
      }),
    )
    selectBlocks(editor, 1)
    const held = take(editor, 'cut')
    toEnd(editor)
    paste(editor, held)
    let rotated: unknown
    editor.state.doc.descendants((n) => {
      if (n.type.name === 'docInlineImage') rotated = n.attrs.rotDeg
    })
    expect(rotated).toBe(90)
  })
})

describe('copy and paste inside one document', () => {
  /** the block pasted twice below the original */
  async function twice(xml: string, parts?: Parts) {
    const controller = await open(xml, parts)
    const { editor } = controller
    selectBlocks(editor, 1)
    const held = take(editor, 'copy')
    for (let i = 0; i < 2; i++) {
      newLine(editor)
      paste(editor, held)
    }
    return controller
  }

  it('Docs paste of a copied footnote makes a note of its own, and Undo takes it back', async () => {
    const controller = await twice(para(run('Note') + NOTE))
    const { xml, part } = await saved(controller)
    const refs = all(xml, /<w:footnoteReference w:id="(\d+)"/g)
    expect(refs).toHaveLength(4)
    expect(new Set(refs).size).toBe(4)
    const notes = part('word/footnotes.xml')
    for (const id of refs) expect(notes).toContain(`w:id="${id}"`)
    expect(notes.split('Second note')).toHaveLength(4)
    expect(controller.footnotes).toHaveLength(4)
    act(() => controller.editor.commands.undo())
    expect(controller.footnotes).toHaveLength(3)
    act(() => controller.editor.commands.redo())
    expect(controller.footnotes).toHaveLength(4)
  })

  it('Docs paste of commented text makes a comment of its own', async () => {
    const controller = await twice(para(COMMENTED))
    const { xml, part } = await saved(controller)
    const ids = all(xml, /<w:commentReference w:id="(\d+)"/g)
    expect(ids).toHaveLength(3)
    expect(new Set(ids).size).toBe(3)
    expect(part('word/comments.xml').split('Please check')).toHaveLength(4)
    expect(all(part('word/comments.xml'), /<w:comment\b[^>]*w:id="(\d+)"/g).sort()).toEqual(
      [...ids].sort(),
    )
  })

  it('Docs cut and paste of a pasted copy keeps the note and comment changed in it', async () => {
    const controller = await open(para(COMMENTED + NOTE))
    const { editor } = controller
    selectBlocks(editor, 1)
    const held = take(editor, 'copy')
    toEnd(editor)
    paste(editor, held)
    act(() => controller.editNote('footnote', controller.footnotes.at(-1)!.id))
    act(() => controller.submitNote('My own note'))
    act(() => controller.editComment(controller.comments.at(-1)!.id, 'My own comment'))
    selectBlocks(editor, editor.state.doc.childCount - 1)
    const cut = take(editor, 'cut')
    toEnd(editor)
    paste(editor, cut)
    const { part } = await saved(controller)
    expect(part('word/footnotes.xml')).toContain('My own note')
    expect(part('word/comments.xml')).toContain('My own comment')
  })

  it('Docs paste of a copied comment brings its replies, each under its own id', async () => {
    const controller = await open(para(COMMENTED.replaceAll('"5"', '"8"')))
    const { editor } = controller
    for (const text of ['One', 'Two']) act(() => controller.replyToComment('8', text))
    selectBlocks(editor, 1)
    const held = take(editor, 'copy')
    toEnd(editor)
    paste(editor, held)
    const thread = controller.comments.map((c) => [c.id, c.parentId, c.text])
    expect(thread.filter(([id]) => id !== '5')).toEqual([
      ['8', undefined, 'Please check'],
      ['9', '8', 'One'],
      ['10', '8', 'Two'],
      ['11', undefined, 'Please check'],
      ['12', '11', 'One'],
      ['13', '11', 'Two'],
    ])
  })

  it('Docs paste of one end of a commented range makes no comment', async () => {
    const controller = await open(
      para(`<w:commentRangeStart w:id="5"/>${run('one')}`) +
        para(`${run('two')}<w:commentRangeEnd w:id="5"/><w:r><w:commentReference w:id="5"/></w:r>`),
    )
    const { editor } = controller
    selectBlocks(editor, 1)
    const one = take(editor, 'copy')
    toEnd(editor)
    paste(editor, one)
    expect((await saved(controller)).tail).not.toContain('w:comment')
    selectBlocks(editor, 1, 2)
    const both = take(editor, 'copy')
    newLine(editor)
    paste(editor, both)
    const ids = all((await saved(controller)).xml, /<w:comment\w+ w:id="(\d+)"/g)
    expect(ids).toEqual(['5', '5', '5', '6', '6', '6'])
  })

  it('Docs paste of one word leaves the content control with the original', async () => {
    const controller = await open(
      `<w:sdt><w:sdtPr><w:id w:val="77"/><w:text/></w:sdtPr><w:sdtContent>${para(run('Alpha beta'))}</w:sdtContent></w:sdt>`,
    )
    const { editor } = controller
    const at = editor.state.doc.child(0).nodeSize
    select(editor, at + 1, at + 6)
    const held = take(editor, 'copy')
    toEnd(editor)
    paste(editor, held)
    const { xml, tail } = await saved(controller)
    expect(tail).toContain('Alpha')
    expect(xml.split('<w:id w:val="77"/>')).toHaveLength(2)
  })

  const control = (id: number, content: string, props = '<w:text/>') =>
    `<w:sdt><w:sdtPr><w:id w:val="${id}"/>${props}</w:sdtPr><w:sdtContent>${content}</w:sdtContent></w:sdt>`
  const BOX = control(
    73,
    run('☐'),
    '<w14:checkbox xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml"><w14:checked w14:val="0"/></w14:checkbox>',
  )
  const INLINE = run('Name ') + control(71, run('Ann')) + run(' ok ') + BOX
  /** a control in a cell's line, a check box and a control around a cell's paragraph */
  const CONTROLS = TABLE.replace(para(run('c1')), para(INLINE)).replace(
    para(run('c2')),
    control(72, para(run('Around'))),
  )
  const controlIds = (xml: string) => all(xml, /<w:sdtPr><w:id w:val="(\d+)"/g).sort()
  const controls = (xml: string) => xml.split('<w:sdt>').length - 1

  it('Docs cut and paste of a table keeps the content controls in its cells', async () => {
    const controller = await open(CONTROLS)
    const { editor } = controller
    selectNode(editor, 1)
    const held = take(editor, 'cut')
    toEnd(editor)
    paste(editor, held)
    const first = await saved(controller)
    expect(controlIds(first.tail)).toEqual(['71', '72', '73'])
    expect(controlIds(first.xml)).toHaveLength(3)
    // pasted again it is a copy: no id twice
    newLine(editor)
    paste(editor, held)
    const second = await saved(controller)
    expect(controlIds(second.xml)).toEqual(['71', '72', '73'])
    expect(second.xml.split('Around')).toHaveLength(3)
    expect(controls(second.xml)).toBe(5)
  })

  it('Docs cut table with content controls pasted into a cell of another keeps its text', async () => {
    const controller = await open(CONTROLS + para(run('between')) + TABLE.replace('c1', 'd1'))
    const { editor } = controller
    selectNode(editor, 1)
    const held = take(editor, 'cut')
    selectIn(editor, 'd1')
    paste(editor, held)
    const { xml } = await saved(controller)
    expect(xml).toContain('Around')
    expect(new Set(controlIds(xml)).size).toBe(controlIds(xml).length)
  })

  it.each([
    ['a line', para(INLINE), 2],
    ['a table', CONTROLS, 2],
  ])('Docs paste of a copy of %s writes no content-control id twice', async (_name, xml, each) => {
    const controller = await twice(xml)
    const written = (await saved(controller)).xml
    const ids = controlIds(written)
    expect(new Set(ids).size).toBe(ids.length)
    expect(written.split('Ann')).toHaveLength(4)
    // those in a line of text come along, without the original's id
    expect(controls(written)).toBe(controls(body(xml)) + 2 * each)
  })

  it('Docs paste of a copied control beside the original makes one of its own', async () => {
    const controller = await open(para(run('Name ') + control(71, run('Ann'))))
    const { editor } = controller
    const at = editor.state.doc.child(0).nodeSize + 6
    select(editor, at, at + 3)
    const held = take(editor, 'copy')
    select(editor, at + 3)
    paste(editor, held)
    const { xml } = await saved(controller)
    expect(controlIds(xml)).toEqual(['71'])
    expect(controls(xml)).toBe(2)
  })

  it.each([
    ['a line', para(INLINE)],
    ['a table', CONTROLS],
  ])('Docs Undo of a cut and paste of %s brings its content controls back', async (_name, xml) => {
    const controller = await open(xml)
    const { editor } = controller
    const { doc } = editor.state
    if (doc.child(1).type.name === 'docTable') selectNode(editor, 1)
    else selectBlocks(editor, 1)
    const held = take(editor, 'cut')
    toEnd(editor)
    paste(editor, held)
    const ids = controlIds(body(xml))
    expect(controlIds((await saved(controller)).tail)).toEqual(ids)
    act(() => editor.commands.undo())
    act(() => editor.commands.undo())
    expect(editor.state.doc.eq(doc)).toBe(true)
    const undone = await saved(controller)
    expect(controlIds(undone.xml)).toEqual(ids)
    expect(controlIds(undone.tail)).toEqual([])
  })

  it('Docs paste of a copied text box or note writes no content-control id twice', async () => {
    const held = control(74, run('In the note'))
    const controller = await twice(TEXT_BOX.replace(run('Box text'), control(75, run('Box text'))))
    expect(controlIds((await saved(controller)).xml)).toEqual(['75'])
    const noted = await twice(para(run('Note') + NOTE), { note2: held })
    const notes = (await saved(noted)).part('word/footnotes.xml')
    expect(notes.split('In the note')).toHaveLength(4)
    expect(controlIds(notes)).toEqual(['74'])
  })

  it('Docs paste in a header brings the text of a content control, not its id', async () => {
    const controller = await open(para(INLINE))
    const { editor } = controller
    selectBlocks(editor, 1)
    const held = take(editor, 'copy')
    const header = mountHfEditor(document.createElement('div'), {
      value: { text: '', paras: [{ runs: [{ text: 'H' }] }] } as never,
      pageNo: '1',
      pageTotal: '1',
      spellcheck: false,
      onCommit() {},
      onExit() {},
    })
    paste(header.editor, held)
    expect(header.editor.getText()).toContain('Name Ann ok')
    expect(JSON.stringify(header.editor.getJSON())).not.toContain('w:id')
  })

  /** the caret at `offset` in the text `text`, or `to` more characters selected */
  function selectText(editor: Editor, text: string, offset: number, length = 0) {
    let at = -1
    editor.state.doc.descendants((n, pos) => void (at < 0 && n.text === text && (at = pos)))
    select(editor, at + offset, at + offset + length)
  }
  const TITLE = control(
    76,
    run('Plan'),
    '<w:dataBinding w:prefixMappings="xmlns:ns1=\'http://purl.org/dc/elements/1.1/\' xmlns:ns0=\'http://schemas.openxmlformats.org/package/2006/metadata/core-properties\'" w:xpath="/ns0:coreProperties[1]/ns1:title[1]" w:storeItemID="{6C3C8BC8-F283-45AE-878A-BAB7291924A1}"/><w:text/>',
  )
  const bound = (xml: string) => xml.split('<w:dataBinding ').length - 1

  it('Docs paste of a copy inside a bound control writes its new text to what it is bound to', async () => {
    const controller = await open(para(run('Title: ') + TITLE + run('.')), { title: 'Plan' })
    const { editor } = controller
    selectText(editor, 'Plan', 0, 4)
    const held = take(editor, 'copy')
    selectText(editor, 'Plan', 2)
    paste(editor, held)
    const { xml, part } = await saved(controller)
    expect([controlIds(xml), controls(xml), bound(xml)]).toEqual([['76'], 1, 1])
    expect(part('docProps/core.xml')).toContain('<dc:title>PlPlanan</dc:title>')
  })

  const titled = () => open(para(run('Title: ') + TITLE + run('.')), { title: 'Plan' })
  /** ids, controls and bindings the body has, and the document's title */
  const written = async (controller: Controller) => {
    const { xml, part } = await saved(controller)
    const title = /<dc:title>(.*?)</.exec(part('docProps/core.xml'))![1]
    return [controlIds(xml), controls(xml), bound(xml), title]
  }
  const typeIn = (editor: Editor, text: string, offset: number, typed: string) => {
    selectText(editor, text, offset)
    act(() => editor.view.dispatch(editor.state.tr.insertText(typed)))
  }

  it('Docs a copy of a bound control, or of a part of it, writes nothing to its property', async () => {
    const controller = await titled()
    const { editor } = controller
    selectText(editor, 'Plan', 2, 2)
    const part = take(editor, 'copy')
    toEnd(editor)
    paste(editor, part)
    expect(await written(controller)).toEqual([['76'], 2, 1, 'Plan'])
    // the copy changed
    typeIn(editor, 'an', 1, 'Y')
    expect(await written(controller)).toEqual([['76'], 2, 1, 'Plan'])
    // the original changed, and then its line copied
    typeIn(editor, 'Plan', 2, 'X')
    selectBlocks(editor, 1)
    const line = take(editor, 'copy')
    toEnd(editor)
    paste(editor, line)
    expect(await written(controller)).toEqual([['76'], 3, 1, 'PlXan'])
  })

  it('Docs a bound control cut and pasted keeps its id and binding, through Undo and Redo', async () => {
    const controller = await titled()
    const { editor } = controller
    const step = () => act(() => editor.view.dispatch(closeHistory(editor.state.tr)))
    typeIn(editor, 'Plan', 2, 'X')
    step()
    selectBlocks(editor, 1)
    const held = take(editor, 'cut')
    toEnd(editor)
    paste(editor, held)
    expect(await written(controller)).toEqual([['76'], 1, 1, 'PlXan'])
    step()
    newLine(editor)
    paste(editor, held)
    expect(await written(controller)).toEqual([['76'], 2, 1, 'PlXan'])
    for (const command of ['undo', 'redo'] as const) {
      for (let i = 0; i < 4; i++) act(() => editor.commands[command]())
      const copies = command === 'undo' ? 1 : 2
      expect(await written(controller)).toEqual([['76'], copies, 1, 'PlXan'])
    }
  })

  it('Docs Enter in a bound control leaves its id and binding to the first part', async () => {
    const controller = await titled()
    const { editor } = controller
    selectText(editor, 'Plan', 2)
    act(() => editor.commands.splitBlock())
    act(() => editor.view.dispatch(editor.state.tr.insertText('X')))
    expect(await written(controller)).toEqual([['76'], 2, 1, 'Pl'])
    act(() => editor.commands.undo())
    act(() => editor.commands.undo())
    expect(await written(controller)).toEqual([['76'], 1, 1, 'Plan'])
    // joined again it is one control
    selectText(editor, 'Plan', 2)
    act(() => editor.commands.splitBlock())
    act(() => editor.commands.joinBackward())
    expect(await written(controller)).toEqual([['76'], 1, 1, 'Plan'])
  })

  /** the selection dragged to `pos` */
  function dragTo({ view }: Editor, pos: number, copy: boolean) {
    const { selection } = view.state
    const node = selection instanceof NodeSelection ? selection : undefined
    view.dragging = { slice: selection.content(), move: !copy, node } as typeof view.dragging
    const at = vi.spyOn(view, 'posAtCoords').mockReturnValue({ pos, inside: -1 })
    const drop = new Event('drop', { bubbles: true, cancelable: true })
    Object.assign(drop, { dataTransfer: { files: [] }, ctrlKey: copy, altKey: copy })
    act(() => view.dom.dispatchEvent(drop))
    at.mockRestore()
  }
  const ID76 = '<w:id w:val="76"/>'
  const WHOLE = TITLE.replace(run('Plan'), para(run('Plan')))

  it('Docs a copy dragged above a bound control leaves the id and binding with the original', async () => {
    const controller = await titled()
    const { editor } = controller
    selectText(editor, 'Plan', 0, 4)
    dragTo(editor, 1, true)
    typeIn(editor, 'Plan', 1, 'Y')
    expect(editor.state.doc.firstChild!.textContent).toContain('PYlan')
    expect(await written(controller)).toEqual([['76'], 2, 1, 'Plan'])
  })

  describe.each([
    ['an inline control', para(run('T: ') + TITLE + run('.'))],
    ['an inline control without an id', para(run('T: ') + TITLE + run('.')).replace(ID76, '')],
    ['a bound paragraph', WHOLE],
    ['a text box', TEXT_BOX.replace(run('Box text'), TITLE)],
  ])('Docs %s', (form, xml) => {
    const cases = (['copy', 'cut', 'drag', 'Ctrl+drag'] as const).flatMap((kind) =>
      (['part', 'whole'] as const).map((size) => [kind, size] as const),
    )
    it.each(cases.filter(([, size]) => form !== 'a text box' || size === 'whole'))(
      '%s of the %s: the title is what the original shows, and Undo brings all back',
      async (kind, size) => {
        const places = form.startsWith('an inline') ? ['lead', 'mid', 'T: ', '.'] : ['lead', 'mid']
        const blocks = para(run('lead')) + xml + para(run('mid'))
        const controller = await open(blocks, { title: 'Plan' })
        const { editor } = controller
        const { doc } = editor.state
        const step = () => act(() => editor.view.dispatch(closeHistory(editor.state.tr)))
        const ids = xml.includes(ID76) ? ['76'] : []
        for (const place of places) {
          step()
          if (size === 'part') selectText(editor, 'Plan', 2, 2)
          else if (form.startsWith('an inline')) selectText(editor, 'Plan', 0, 4)
          else selectNode(editor, 2)
          if (kind === 'copy' || kind === 'cut') {
            const held = take(editor, kind)
            step()
            selectText(editor, place, 1)
            paste(editor, held)
          } else {
            let at = -1
            doc.descendants((n, pos) => void (n.text === place && (at = pos + 1)))
            dragTo(editor, at, kind === 'Ctrl+drag')
          }
          const moved = kind === 'cut' || kind === 'drag'
          const { xml: out, part } = await saved(controller)
          const texts = (s: string) => all(s, /<w:t(?:\s[^>]*)?>([^<]*)</g).join('')
          const sorted = (s: string) => [...s].sort().join('')
          const added = moved ? '' : size === 'part' ? 'an' : 'Plan'
          expect(sorted(texts(out)), place).toBe(sorted(texts(body(blocks)) + added))
          expect([controlIds(out), bound(out)], place).toEqual([ids, 1])
          const title = moved && size === 'part' ? 'Pl' : 'Plan'
          expect(part('docProps/core.xml'), place).toContain(`<dc:title>${title}</dc:title>`)
          for (let i = 0; i < 2 && !editor.state.doc.eq(doc); i++) act(() => editor.commands.undo())
          expect(editor.state.doc.eq(doc), place).toBe(true)
          expect((await written(controller)).slice(2), place).toEqual([1, 'Plan'])
        }
      },
      120_000,
    )
  })

  it('Docs cutting only the text of a bound paragraph leaves the binding on the original line', async () => {
    const controller = await open(para('') + WHOLE, { title: 'Plan' })
    const { editor } = controller
    selectBlocks(editor, 2)
    const held = take(editor, 'cut')
    selectBlocks(editor, 1)
    paste(editor, held)
    await vi.waitFor(() => expect(editor.state.doc.child(1).textContent).toBe('Plan'))
    selectBlocks(editor, 2)
    act(() => editor.view.dispatch(editor.state.tr.insertText('Budget')))
    expect(await written(controller)).toEqual([['76'], 1, 1, 'Budget'])
  })

  it('Docs pasting cut text back into its empty paragraph keeps the binding', async () => {
    const controller = await open(WHOLE, { title: 'Plan' })
    const { editor } = controller
    selectBlocks(editor, 1)
    paste(editor, take(editor, 'cut'))
    expect(await written(controller)).toEqual([['76'], 1, 1, 'Plan'])
  })

  it('Docs a bound paragraph cut and pasted into a table cell keeps its control and binding', async () => {
    for (const place of ['c1', 'Around']) {
      const cell = TABLE.replace(
        run('c2'),
        `${run('c2')}</w:p>${control(77, para(run('Around')))}<w:p>`,
      )
      const controller = await open(cell + WHOLE + para(run('mid')), { title: 'Plan' })
      const { editor } = controller
      selectNode(editor, 2)
      const held = take(editor, 'cut')
      selectText(editor, place, place.length)
      act(() => editor.commands.splitBlock())
      paste(editor, held)
      const { xml } = await saved(controller)
      expect([controlIds(xml).sort(), bound(xml)], place).toEqual([['76', '77'], 1])
      expect(xml.slice(xml.indexOf('<w:tbl>'), xml.indexOf('</w:tbl>'))).toContain(
        '<w:dataBinding ',
      )
    }
  })

  it('Docs a bound control cut, undone and pasted, or pasted twice, has one binding', async () => {
    for (const undone of [true, false]) {
      const controller = await titled()
      const { editor } = controller
      const step = () => act(() => editor.view.dispatch(closeHistory(editor.state.tr)))
      selectText(editor, 'Plan', 0, 4)
      const held = take(editor, 'cut')
      step()
      if (undone) act(() => editor.commands.undo())
      toEnd(editor)
      if (!undone) paste(editor, held)
      newLine(editor)
      paste(editor, held)
      typeIn(editor, 'Plan', 4, '!')
      expect((await written(controller)).slice(2)).toEqual([1, expect.stringContaining('Plan')])
    }
    const [from, to] = [await titled(), await titled()]
    selectText(from.editor, 'Plan', 0, 4)
    const held = take(from.editor, 'copy')
    toEnd(to.editor)
    paste(to.editor, held)
    expect((await written(to)).slice(2)).toEqual([1, 'Plan'])
  }, 120_000)

  it('Docs a part of one of two bound controls pasted above both changes no title', async () => {
    const twin = TITLE.replace(ID76, '<w:id w:val="77"/>')
    const controller = await open(para(run('lead')) + para(TITLE) + para(twin), { title: 'Plan' })
    const { editor } = controller
    selectText(editor, 'Plan', 2, 2)
    const held = take(editor, 'copy')
    selectText(editor, 'lead', 2)
    paste(editor, held)
    expect(await written(controller)).toEqual([['76', '77'], 3, 2, 'Plan'])
  })

  it.each([
    ['a table', TABLE.replace(run('c1'), TITLE)],
    ['a table with a bound paragraph', TABLE.replace(para(run('c1')), WHOLE)],
    ['a bound paragraph', WHOLE],
  ])('Docs %s dragged with Ctrl writes one id and binding', async (_, xml) => {
    for (const up of [true, false]) {
      const controller = await open(xml + para(run('mid')), { title: 'Plan' })
      const { editor } = controller
      selectNode(editor, 1)
      dragTo(editor, up ? 0 : editor.state.doc.content.size, true)
      const { xml: out } = await saved(controller)
      expect(out.split('Plan')).toHaveLength(3)
      expect((await written(controller)).filter((_, i) => i !== 1)).toEqual([['76'], 1, 'Plan'])
    }
  })

  it('Docs the parts Enter makes of a bound control keep one id and binding when they are moved', async () => {
    const up = await titled()
    selectText(up.editor, 'Plan', 2)
    act(() => up.editor.commands.splitBlock())
    act(() => void moveBlocks(up.editor, -1))
    expect(await written(up)).toEqual([['76'], 2, 1, 'an'])

    const below = await titled()
    selectText(below.editor, 'Plan', 2)
    act(() => below.editor.commands.splitBlock())
    selectBlocks(below.editor, 1)
    const held = take(below.editor, 'cut')
    toEnd(below.editor)
    paste(below.editor, held)
    expect(await written(below)).toEqual([['76'], 2, 1, 'an'])
  })

  it.each([
    [0, 'Plan'],
    [2, 'Pl'],
    [4, 'Plan'],
  ])('Docs Enter at %i of a bound paragraph without an id keeps one binding', async (at, title) => {
    const controller = await open(WHOLE.replace('<w:id w:val="76"/>', ''), { title: 'Plan' })
    selectText(controller.editor, 'Plan', at)
    act(() => controller.editor.commands.splitBlock())
    expect(await written(controller)).toEqual([[], 2, 1, title])
  })

  it('Docs a bound control moved under Track Changes keeps its id and binding at the new place', async () => {
    const boundText = (xml: string) =>
      /<w:dataBinding (?:(?!<\/w:sdt>).)*?<w:(t|delText)[ >]/.exec(xml)?.[1]
    for (const xml of [para(run('T: ') + TITLE + run('.')), WHOLE]) {
      const controller = await open(xml + para(run('mid')), { title: 'Plan' })
      const { editor } = controller
      editor.storage.trackChanges.enabled = true
      selectBlocks(editor, 1, 2)
      const held = take(editor, 'cut')
      toEnd(editor)
      paste(editor, held)
      const [ids, , bindings, title] = await written(controller)
      expect([ids, bindings, title]).toEqual([['76'], 1, 'Plan'])
      const { xml: out, tail } = await saved(controller)
      expect(boundText(out)).toBe('t')
      expect(bound(tail)).toBe(1)
    }
    const dragged = await open(para(run('T: ') + TITLE + run('.')) + para(run('mid')), {
      title: 'Plan',
    })
    dragged.editor.storage.trackChanges.enabled = true
    selectText(dragged.editor, 'Plan', 0, 4)
    dragTo(dragged.editor, dragged.editor.state.doc.content.size - 1, false)
    const [ids, , bindings, title] = await written(dragged)
    expect([ids, bindings, title]).toEqual([['76'], 1, 'Plan'])
  })

  it('Docs a copied control with a Word 2013 binding is not bound', async () => {
    const xml = para(
      TITLE.replace(
        '<w:dataBinding ',
        '<w15:dataBinding xmlns:w15="http://schemas.microsoft.com/office/word/2012/wordml" ',
      ),
    )
    const out = (await saved(await twice(xml, { title: 'Plan' }))).xml
    expect([controlIds(out), out.split('<w15:dataBinding ').length - 1]).toEqual([['76'], 1])
  })

  it.each([
    ['inside', 2, 'Pl'],
    ['at the start of', 0, 'Plan'],
    ['at the end of', 4, 'Plan'],
  ])('Docs Enter %s a bound paragraph keeps one id and binding', async (_, offset, title) => {
    const controller = await open(WHOLE, { title: 'Plan' })
    selectText(controller.editor, 'Plan', offset)
    act(() => controller.editor.commands.splitBlock())
    expect(await written(controller)).toEqual([['76'], 2, 1, title])
  })

  it.each([
    ['a text box', TEXT_BOX.replace('Box text', 'Box')],
    ['a table', TABLE.replace('c1', 'Box')],
  ])('Docs a copy of %s with a bound control in it is not bound', async (_, xml) => {
    const controller = await twice(xml.replace(run('Box'), TITLE), { title: 'Plan' })
    expect(await written(controller)).toEqual([['76'], 3, 1, 'Plan'])
  })

  it('Docs paste of a control or table over itself keeps its ids', async () => {
    const controller = await open(para(run('Title: ') + TITLE + run('.')), { title: 'Plan' })
    const { editor } = controller
    selectText(editor, 'Plan', 0, 4)
    paste(editor, take(editor, 'copy'))
    const { xml } = await saved(controller)
    expect([controlIds(xml), controls(xml), bound(xml)]).toEqual([['76'], 1, 1])

    const table = await open(CONTROLS + para(run('mid')))
    const before = controlIds((await saved(table)).xml)
    selectNode(table.editor, 1)
    paste(table.editor, take(table.editor, 'copy'))
    expect(controlIds((await saved(table)).xml)).toEqual(before)
  })

  it('Docs paste of a control over itself under Track Changes is no change', async () => {
    const controller = await open(para(run('Name ') + control(71, run('Ann')) + run('.')))
    const { editor } = controller
    editor.storage.trackChanges.enabled = true
    selectText(editor, 'Ann', 0, 3)
    paste(editor, take(editor, 'copy'))
    const { xml } = await saved(controller)
    expect([controlIds(xml), controls(xml)]).toEqual([['71'], 1])
    expect(xml.split('Ann')).toHaveLength(2)
    expect(xml).not.toMatch(/<w:(?:ins|del) /)
  })

  it('Docs paste of a copied item makes an item of the same repeating section, or a section of its own', async () => {
    const w15 = (name: string) =>
      `<w15:${name} xmlns:w15="http://schemas.microsoft.com/office/word/2012/wordml"/>`
    const item = (id: number, text: string) => control(id, run(text), w15('repeatingSectionItem'))
    const section = control(80, item(81, 'Ann') + item(82, 'Ben'), w15('repeatingSection'))
    const controller = await open(para(run('Names: ') + section + run('.')))
    const { editor } = controller
    selectText(editor, 'Ann', 0, 3)
    const held = take(editor, 'copy')
    selectText(editor, 'Ann', 3)
    paste(editor, held)
    toEnd(editor)
    paste(editor, held)
    const { xml } = await saved(controller)
    const doc = new DOMParser().parseFromString(xml, 'application/xml')
    const kind = (sdt: Element) =>
      sdt.firstElementChild!.lastElementChild!.nodeName.replace('w15:repeating', '')
    const sections = [...doc.getElementsByTagName('w:sdt')].filter((s) => kind(s) === 'Section')
    expect(
      sections.map((s) => [...s.lastElementChild!.children].map((c) => [kind(c), c.textContent])),
    ).toEqual([
      ['Ann', 'Ann', 'Ben'].map((text) => ['SectionItem', text]),
      [['SectionItem', 'Ann']],
    ])
    expect(controlIds(xml)).toEqual(['80', '81', '82'])
  })

  it('Docs paste of a copied note under Track Changes marks no other note', async () => {
    const controller = await open(para(run('Note') + NOTE))
    const { editor } = controller
    editor.storage.trackChanges.enabled = true
    selectBlocks(editor, 1)
    const held = take(editor, 'copy')
    select(editor, 1)
    paste(editor, held)
    const nums: unknown[] = []
    editor.state.doc.descendants((n) => {
      if (n.type.name === 'docNoteRef') nums.push([n.attrs.num, n.marks.map((m) => m.type.name)])
    })
    expect(nums).toEqual([
      [1, ['ins']],
      [2, []],
      [3, []],
    ])
    act(() => editor.commands.undo())
    expect(controller.footnotes).toHaveLength(2)
    expect(editor.state.doc.child(0).lastChild!.attrs.num).toBe(1)
  })

  it('Docs paste of a copied table inside another table leaves that one whole', async () => {
    const controller = await open(TABLE + para(run('between')) + TABLE.replace('c1', 'd1'))
    const { editor } = controller
    selectNode(editor, 1)
    const held = take(editor, 'copy')
    selectIn(editor, 'd1')
    paste(editor, held)
    const tables: string[] = []
    editor.state.doc.forEach((n) => void (n.type.name === 'docTable' && tables.push(n.textContent)))
    expect(tables).toEqual(['c1c2', 'c1c2'])
  })

  it('a copied table keeps its own rows per band after saving', async () => {
    const banded = TABLE.replace('<w:tblPr>', '<w:tblPr><w:tblStyleRowBandSize w:val="2"/>')
    const { xml } = await saved(await twice(banded))
    expect(xml.match(/<w:tbl>/g)).toHaveLength(3)
    expect(xml.match(/<w:tblStyleRowBandSize w:val="2"\/>/g)).toHaveLength(3)
  })

  it('a copied table keeps the text box beside the cell text after saving', async () => {
    const cell = TEXT_BOX.replace('<w:p>', '<w:p>' + run('c1')).replace(
      'width:200pt',
      'position:absolute;width:200pt',
    )
    const { xml } = await saved(await twice(TABLE.replace(para(run('c1')), cell)))
    const copies = all(xml, /<w:tbl>(.*?)<\/w:tbl>/g)
    expect(copies).toHaveLength(3)
    for (const copy of copies) {
      expect(copy).toContain('>c1<')
      expect(copy!.match(/<w:txbxContent>.*?>Box text<.*?<\/w:txbxContent>/g)).toHaveLength(1)
    }
  })

  it('merging a pasted cell with the cell above keeps both boxes', async () => {
    const rows = table(para(run('First') + box('Copied')), para(run('Right'))).replace(
      '</w:tbl>',
      `<w:tr><w:tc>${para(run('Second') + box('Original').replace('id="9"', 'id="10"'))}</w:tc><w:tc><w:p/></w:tc></w:tr><w:tr><w:tc>${para(run('Last'))}</w:tc><w:tc><w:p/></w:tc></w:tr></w:tbl>`,
    )
    const controller = await open(rows)
    const { editor } = controller
    const cells = (from: number, to = from) => {
      const positions: number[] = []
      const { doc, tr } = editor.state
      doc.descendants((node, at) => {
        if (node.type.name === 'docTableCell') positions.push(at)
      })
      editor.view.dispatch(
        tr.setSelection(CellSelection.create(doc, positions[from]!, positions[to]!)),
      )
    }
    cells(0, 1)
    const held = take(editor, 'copy')
    cells(4, 5)
    paste(editor, held)
    cells(2, 4)
    expect(mergeCells(editor.state, editor.view.dispatch)).toBe(true)
    expect(
      editor.state.doc
        .child(1)
        .child(1)
        .firstChild!.children.filter((n) => n.type.name === 'docCellBoxes'),
    ).toHaveLength(2)
    const { xml } = await saved(controller)
    expect(xml.match(/>First</g)).toHaveLength(2)
    expect(xml.match(/>Original</g)).toHaveLength(1)
    expect(xml.match(/>Copied</g)).toHaveLength(2)
  })

  it('a copied nested table keeps the text box in its cell', async () => {
    const inner = TABLE.replace(run('c1'), run('Inner') + box('Nested box'))
    const { xml } = await saved(
      await twice(TABLE.replace(para(run('c1')), inner + para(run('Outer')))),
    )
    expect(xml.match(/>Inner</g)).toHaveLength(3)
    expect(xml.match(/>Nested box</g)).toHaveLength(3)
  })

  it('each copied cell has just one text box with its inline picture', async () => {
    const drawing = box('Caption').replace(
      '</w:txbxContent>',
      IMAGE_PARAGRAPH_XML + '</w:txbxContent>',
    )
    const { xml } = await saved(await twice(TABLE.replace(run('c1'), run('c1') + drawing)))
    expect(xml.match(/>Caption</g)).toHaveLength(3)
    expect(xml.match(/r:embed="rId10"/g)).toHaveLength(3)
  })

  it('a copied VML text box has its own shape id', async () => {
    const cell = TEXT_BOX.replace('<v:shape ', '<v:shape id="_x0000_s1026" ').replace(
      'width:200pt',
      'position:absolute;width:200pt',
    )
    const { xml } = await saved(await twice(TABLE.replace(para(run('c1')), cell)))
    const ids = all(xml, /<v:shape [^>]*\bid="([^"]+)"/g)
    expect(ids[0]).toBe('_x0000_s1026')
    expect(new Set(ids).size).toBe(3)
  })

  const OWN_LINES = /<w:tblBorders>.*<\/w:tblBorders>/.exec(TABLE)![0]
  it.each([
    ['its own lines', OWN_LINES],
    ['no lines', ''],
    ['columns from right to left', '<w:bidiVisual/>'],
  ])('Docs paste of a copied table with %s saves it as the original', async (_name, props) => {
    const own = TABLE.replace(OWN_LINES, props)
    const { xml } = await saved(await twice(own))
    const tables = all(xml, /<w:tblPr>(.*?)<\/w:tblPr>/g)
    const settings = tables.map((tblPr) => ({
      lines: /<w:tblBorders>.*<\/w:tblBorders>/.exec(tblPr!)?.[0],
      bidi: tblPr!.includes('<w:bidiVisual/>'),
    }))
    expect(settings).toHaveLength(3)
    expect(settings[1]).toEqual(settings[0])
    expect(settings[2]).toEqual(settings[0])
  })

  it('Docs paste of a copy leaves the bookmark and revision ids with the original', async () => {
    const controller = await twice(
      para(
        `<w:bookmarkStart w:id="40" w:name="here"/>${run('Target')}<w:bookmarkEnd w:id="40"/><w:ins w:id="11" w:author="Ann">${run('added')}</w:ins>`,
      ),
    )
    const { xml } = await saved(controller)
    expect(xml.split('w:name="here"')).toHaveLength(2)
    expect(xml.indexOf('w:name="here"')).toBeLessThan(xml.indexOf('Closing'))
    const ids = all(xml, /<w:ins w:id="(\d+)" w:author="Ann"/g)
    expect(ids).toHaveLength(3)
    expect(new Set(ids).size).toBe(3)
  })

  it('Docs saves the text changed in a pasted copy of a text box, and leaves the original', async () => {
    const controller = await open(TEXT_BOX)
    const { editor } = controller
    selectBlocks(editor, 1)
    const held = take(editor, 'copy')
    select(editor, 1)
    act(() => editor.commands.insertContentAt(0, '<p></p>'))
    select(editor, 1)
    paste(editor, held)
    const copy = editor.state.doc.child(0)
    expect(copy.type.name).toBe('docProtected')
    const boxes = structuredClone(copy.attrs.textboxes) as Array<{
      paras: Array<{ runs: Array<{ text: string }> }>
    }>
    boxes[0]!.paras[0]!.runs[0]!.text = 'Changed copy'
    act(() => editor.view.dispatch(editor.state.tr.setNodeAttribute(0, 'textboxes', boxes)))
    const { xml } = await saved(controller)
    expect(xml.split('Changed copy')).toHaveLength(2)
    expect(xml.indexOf('Changed copy')).toBeLessThan(xml.indexOf('Start'))
    expect(xml.split('Box text')).toHaveLength(2)
  })

  it('Docs keeps a control over several blocks well formed when a block is moved or copied', async () => {
    const line = (text: string) => para(field(`TOC \\o "${text}"`, run(text)))
    const control = `<w:sdt><w:sdtPr><w:id w:val="77"/><w:docPartObj><w:docPartGallery w:val="Table of Contents"/></w:docPartObj></w:sdtPr><w:sdtContent>${line('One')}${line('Two')}${line('Three')}</w:sdtContent></w:sdt>`
    for (const type of ['cut', 'copy'] as const) {
      const controller = await open(control)
      const { editor } = controller
      selectBlocks(editor, 1)
      const held = take(editor, type)
      toEnd(editor)
      paste(editor, held)
      const { xml, tail } = await saved(controller)
      expect(tail).toContain('TOC \\o "One"')
      expect(tail).not.toContain('w:sdt')
      expect(xml.split('<w:sdt>')).toHaveLength(2)
      expect(xml.split('</w:sdt>')).toHaveLength(2)
    }
  })

  it('Docs a paragraph moved above the first of its control saves well formed, and Undo puts it back', async () => {
    const lines = ['One', 'Two', 'Three'].map((text) => para(run(text)))
    const controller = await open(
      `<w:sdt><w:sdtPr>${ID76}</w:sdtPr><w:sdtContent>${lines.join('')}</w:sdtContent></w:sdt>`,
    )
    const { editor } = controller
    const { xml: opened } = await saved(controller)
    const inControl = async () => {
      const { xml } = await saved(controller)
      expect([xml.split('<w:sdt>').length, controlIds(xml)]).toEqual([2, ['76']])
      const inside = xml.slice(xml.indexOf('<w:sdt>'), xml.indexOf('</w:sdt>'))
      return all(inside, /<w:t(?: [^>]*)?>([^<]*)</g)
    }
    selectText(editor, 'Three', 1)
    act(() => void moveBlocks(editor, -1))
    act(() => void moveBlocks(editor, -1))
    expect(await inControl()).toEqual(['Three', 'One', 'Two'])
    // past the paragraph before the control, which then stands in it
    act(() => void moveBlocks(editor, -1))
    expect(await inControl()).toEqual(['Three', 'Start', 'One', 'Two'])
    for (let i = 0; i < 3; i++) act(() => editor.commands.undo())
    expect((await saved(controller)).xml).toBe(opened)

    selectNode(editor, 3)
    dragTo(editor, editor.state.doc.child(0).nodeSize, false)
    expect(await inControl()).toEqual(['Three', 'One', 'Two'])
  })
})

describe('tokens of another copy', () => {
  it('Docs paste restores nothing from a forged or stale token', async () => {
    const controller = await open(EQUATION + para(run('Plain')))
    const { editor } = controller
    selectBlocks(editor, 1)
    const held = take(editor, 'copy')
    const equations = () => {
      let n = 0
      editor.state.doc.descendants((node) => {
        if (node.attrs.formulaDisplay) n++
      })
      return n
    }
    const forged = { ...held, html: held.html.replace(/[0-9a-f]{32}/, 'a'.repeat(32)) }
    expect(forged.html).not.toBe(held.html)
    toEnd(editor)
    paste(editor, forged)
    expect(equations()).toBe(1)
    // a newer copy ends the older one
    selectBlocks(editor, 2)
    take(editor, 'copy')
    toEnd(editor)
    paste(editor, held)
    expect(equations()).toBe(1)
  })

  it('Docs paste takes nothing from a copy whose text was changed outside', async () => {
    const controller = await open(para(run('Note') + NOTE))
    const { editor } = controller
    selectBlocks(editor, 1)
    const held = take(editor, 'copy')
    toEnd(editor)
    paste(editor, { ...held, html: held.html.replace('Note', 'Nota bene') })
    expect(editor.getText()).toContain('Nota bene')
    expect(controller.footnotes).toHaveLength(2)
  })

  it('Docs paste in a header leaves no copy to a later paste in the body', async () => {
    const controller = await open(para(run('Old copy')))
    const { editor } = controller
    selectBlocks(editor, 1)
    const held = take(editor, 'copy')
    const header = mountHfEditor(document.createElement('div'), {
      value: { text: '', paras: [{ runs: [{ text: 'H' }] }] } as never,
      pageNo: '1',
      pageTotal: '1',
      spellcheck: false,
      onCommit() {},
      onExit() {},
    })
    paste(header.editor, held)
    toEnd(editor)
    paste(editor, { html: '', text: 'New words' })
    expect(editor.state.doc.lastChild!.textContent).toBe('New words')
  })

  it('Docs copy leaves tracked deletions out of what other programs get', async () => {
    const gone = (text: string) =>
      `<w:del w:id="3" w:author="Bob"><w:r><w:delText>${text}</w:delText></w:r></w:del>`
    const row = '<w:tr><w:trPr><w:del w:id="4" w:author="Bob"/></w:trPr>'
    const controller = await open(
      para(run('Kept') + gone('secret')) + TABLE.replace('<w:tr>', row) + para(run('last')),
    )
    const { editor } = controller
    selectBlocks(editor, 1, 3)
    const held = take(editor, 'copy')
    expect(held.html).toContain('Kept')
    // the random token may hold any two hex digits
    expect(held.html.replace(/data-docs-clip="\w+"/, '')).not.toMatch(/secret|Bob|c1/)
    expect(held.text.split(/\n+/)).toEqual(['Kept', 'last'])
    toEnd(editor)
    paste(editor, held)
    expect((await saved(controller)).tail).toContain('secret')
  })

  it('Docs copy gives other programs nothing the editor draws of its own', async () => {
    const controller = await open(EQUATION + TEXT_BOX + CHART + PAGE_SECTION)
    const editor = controller.editor!
    act(() => editor.commands.selectAll())
    const { html, text } = take(editor, 'copy')
    expect(html).not.toMatch(/data-not-exported|↕|⚓|Section break/)
    expect(html).toContain('Box text')
    // a section break is still pasted
    const breaks = () =>
      editor.state.doc.children.flatMap((node, i) =>
        node.attrs.label === 'Section break paragraph' ? i : [],
      )
    expect(breaks()).toHaveLength(1)
    selectNode(editor, breaks()[0]!)
    const own = take(editor, 'copy')
    expect(own.html).not.toContain('Section break')
    toEnd(editor)
    paste(editor, own)
    expect(breaks()).toHaveLength(2)
    expect(text).not.toMatch(/↕|⚓/)
  })

  it('Docs paste restores nothing from the document opened before', async () => {
    const controller = await open(EQUATION)
    selectBlocks(controller.editor, 1)
    const held = take(controller.editor, 'copy')
    await load(controller, para(run('Another document')))
    toEnd(controller.editor)
    paste(controller.editor, held)
    const { xml } = await saved(controller)
    expect(xml).not.toContain('a+b=c')
    expect(xml.split('Another document')).toHaveLength(2)
  })
})
