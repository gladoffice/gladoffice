// SPDX-License-Identifier: Apache-2.0
import { setToastEmitter } from '@gladoffice/ui/toast-bus'
// The locks of content controls (w:lock) in the body (docs/spec/docs-word-fidelity.md, 16.1).
import { Editor } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'
import { parseDocx } from '@gladoffice/docx-engine'
import { executeOps } from '@gladoffice/docs-core/ai/ops'
import { loadMoreOps } from '@gladoffice/docs-core/ai/more-op-catalog'
import { executeTool } from '@gladoffice/docs-core/ai/tools'
import { t } from '@gladoffice/docs-core/i18n/locale'
import { locksAllow } from '@gladoffice/docs-core/editor/control-locks'
import { toggleCheckboxAt } from '@gladoffice/docs-core/editor/checkbox-toggle'
import { blocksToPmDoc } from '@gladoffice/docs-core/editor/convert'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { acceptAllRevisions } from '@gladoffice/docs-core/editor/revisions'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'

const run = (text: string) => `<w:r><w:t xml:space="preserve">${text}</w:t></w:r>`
const p = (content: string) => `<w:p>${content}</w:p>`
let ids = 0
const control = (lock: string, content: string, more = '') =>
  `<w:sdt><w:sdtPr><w:alias w:val="Client"/><w:id w:val="${++ids}"/>` +
  `${lock && `<w:lock w:val="${lock}"/>`}${more}</w:sdtPr><w:sdtContent>${content}</w:sdtContent></w:sdt>`
const table = (cell: string) =>
  `<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="3000"/></w:tblGrid><w:tr><w:tc>${cell}</w:tc></w:tr></w:tbl>`

const editors: Editor[] = []
afterEach(() => editors.splice(0).forEach((editor) => editor.destroy()))
beforeAll(() => loadMoreOps())

async function open(bodyXml: string) {
  const { blocks } = await parseDocx(await buildDocx({ bodyXml }))
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: blocksToPmDoc(blocks) as never,
  })
  editors.push(editor)
  /** the place of the text, and its end */
  const at = (text: string): [number, number] => {
    let from = -1
    editor.state.doc.descendants((node, pos) => {
      const i = node.isText && from < 0 ? node.text!.indexOf(text) : -1
      if (i >= 0) from = pos + i
    })
    expect(from, text).toBeGreaterThan(-1)
    return [from, from + text.length]
  }
  const type = (text: string, pos: number) =>
    editor.view.dispatch(editor.state.tr.insertText(text, pos))
  const text = () => editor.state.doc.textBetween(0, editor.state.doc.content.size, '|')
  const bold = (from: number, to: number) =>
    editor.chain().setTextSelection({ from, to }).toggleMark('bold').run()
  return { editor, at, type, text, bold }
}

it('a refused edit tells the person whether content or deletion is locked', async () => {
  const { editor, at, type } = await open(control('sdtContentLocked', p(run('Acme'))))
  const said: string[] = []
  setToastEmitter(null)
  setToastEmitter(({ text }) => said.push(text))
  try {
    expect(locksAllow(editor.state.doc, (tr) => tr.insertText('X', at('Acme')[0] + 1))).toBe(false)
    expect(said).toEqual([])
    type('X', at('Acme')[0] + 1)
    editor.view.dispatch(editor.state.tr.delete(0, editor.state.doc.content.size))
    expect(said).toEqual([t('appControlContentLocked'), t('appControlDeleteLocked')])
  } finally {
    setToastEmitter(null)
  }
})

const PLACES: [string, (lock: string) => string][] = [
  ['in a line', (lock) => p(run('Dear ') + control(lock, run('Acme')) + run(' today'))],
  [
    'around a paragraph',
    (lock) => p(run('Dear')) + control(lock, p(run('Acme'))) + p(run('today')),
  ],
  [
    'around paragraphs',
    (lock) => p(run('Dear')) + control(lock, p(run('Acme')) + p(run('Ltd'))) + p(run('today')),
  ],
  ['in a cell', (lock) => table(control(lock, p(run('Acme'))) + p(run('today'))) + p(run('Dear'))],
  [
    'around a table',
    (lock) => p(run('Dear')) + control(lock, table(p(run('Acme')))) + p(run('today')),
  ],
]

describe.each(PLACES)('a locked content control %s', (_, body) => {
  it.each(['contentLocked', 'sdtContentLocked'])(
    'with %s keeps its text and format, and the text beside it can be edited',
    async (lock) => {
      const { editor, at, type, text, bold } = await open(body(lock))
      const before = editor.state.doc
      type('X', at('Acme')[0] + 2)
      editor.view.dispatch(editor.state.tr.delete(...at('cm')))
      editor.commands.setTextSelection(at('Acme')[0] + 2)
      editor.commands.splitBlock()
      bold(...at('cm'))
      expect(editor.state.doc.eq(before)).toBe(true)
      type('X', at('today')[0] + 1)
      type('Y', at('Dear')[0] + 1)
      expect(text()).toMatch(/DYear/)
      expect(text()).toMatch(/tXoday/)
    },
  )

  it('with sdtLocked takes text and keeps the control; unlocked, both go', async () => {
    for (const lock of ['sdtLocked', 'unlocked', '']) {
      const { editor, at, type, text } = await open(body(lock))
      type('X', at('Acme')[0] + 2)
      expect(text()).toContain('AcXme')
      const { doc, tr } = editor.state
      editor.view.dispatch(tr.delete(0, doc.content.size))
      expect(text().includes('AcXme')).toBe(lock === 'sdtLocked')
    }
  })

  it('with contentLocked goes as a whole, and with sdtContentLocked does not', async () => {
    for (const lock of ['contentLocked', 'sdtContentLocked']) {
      const { editor, text } = await open(body(lock))
      const { doc, tr } = editor.state
      editor.view.dispatch(tr.delete(0, doc.content.size))
      expect(text().includes('Acme')).toBe(lock === 'sdtContentLocked')
    }
  })
})

const FORM = control(
  'contentLocked',
  p(run('Name: ') + control('', run('Ann'))) + control('', p(run('Notes'))) + p(run('Fixed')),
  '<w:group/>',
)

describe('locks of content controls', () => {
  it('a group keeps its own text, and the controls in it can be filled in', async () => {
    const { at, type, text } = await open(p(run('Before')) + FORM + p(run('After')))
    for (const part of ['Name', 'Fixed']) type('X', at(part)[0] + 1)
    for (const part of ['Ann', 'Notes']) type('X', at(part)[0] + 1)
    expect(text()).toBe('Before|Name: AXnn|NXotes|Fixed|After')
  })

  it('typing at the end of a control in a group goes on in the control', async () => {
    const { editor, at, text } = await open(FORM + p(run('After')))
    const end = at('Ann')[1]
    editor.commands.setTextSelection(end)
    const typed = editor.view.someProp('handleTextInput', (f) =>
      f(editor.view, end, end, 'a', () => editor.state.tr),
    )
    expect(typed).toBe(true)
    expect(text()).toContain('Name: Anna')
  })

  it('a control with a deletion lock stays when a paragraph joins or its last letter would go', async () => {
    const { editor, at, text } = await open(p(run('One ') + control('sdtLocked', run('Two'))))
    editor.view.dispatch(editor.state.tr.delete(...at('Two')))
    expect(text()).toBe('One Two')
    const block = await open(p(run('One')) + control('contentLocked', p(run('Two'))))
    block.editor.commands.setTextSelection(block.at('Two')[0])
    block.editor.commands.joinBackward()
    expect(block.text()).toBe('One|Two')
  })

  it('a locked check box does not change, an open one does', async () => {
    const box = (lock: string) =>
      p(control(lock, run('☐'), '<w14:checkbox><w14:checked w14:val="0"/></w14:checkbox>'))
    for (const lock of ['contentLocked', 'sdtLocked']) {
      const { editor, at, text } = await open(box(lock))
      const tr = toggleCheckboxAt(editor.state, at('☐')[0], 'after')
      if (tr) editor.view.dispatch(tr)
      expect(text()).toBe(lock === 'sdtLocked' ? '☒' : '☐')
    }
  })

  it('a block shown by its fields in a locked control keeps its words and its place', async () => {
    const caption = p(
      `${run('Figure ')}<w:fldSimple w:instr=" DOCPROPERTY Figure ">${run('7')}</w:fldSimple>`,
    )
    const { editor } = await open(p(run('One')) + control('sdtContentLocked', caption))
    const [pos, node] = [editor.state.doc.child(0).nodeSize, editor.state.doc.child(1)]
    expect(node.type.name).toBe('docProtected')
    const attrs = { ...node.attrs, fieldDisplay: { kind: 'text', left: 'Table 1' } }
    editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, attrs))
    editor.view.dispatch(editor.state.tr.delete(pos, pos + node.nodeSize))
    expect(editor.state.doc.child(1)).toBe(node)
  })

  it('a change of format over more than the locked control is made, as before', async () => {
    const { editor, at, bold } = await open(PLACES[0]![1]('contentLocked'))
    const isBold = (text: string) =>
      editor.state.doc.rangeHasMark(...at(text), editor.schema.marks.bold!)
    bold(at('Dear')[0], at('Ac')[1])
    expect([isBold('Ac'), isBold('me')]).toEqual([true, false])
    bold(at('Dear')[0], at('today')[1])
    expect(isBold('me')).toBe(true)
  })

  it('a paragraph is not put between two paragraphs of a locked control', async () => {
    const { editor, at, text } = await open(PLACES[2]![1]('contentLocked'))
    const between = at('Acme')[1] + 1
    const added = editor.schema.nodes.docParagraph!.create(null, editor.schema.text('New'))
    editor.view.dispatch(editor.state.tr.insert(between, added))
    expect(text()).toBe('Dear|Acme|Ltd|today')
  })

  it('Undo, new content, Accept All and a field update pass the locks', async () => {
    const { editor, at, text } = await open(
      p(run('Old')) +
        control(
          'sdtContentLocked',
          p(
            '<w:ins w:id="90" w:author="A" w:date="2026-01-01T00:00:00Z">' +
              `${run('New')}</w:ins>`,
          ),
        ) +
        p(run('Year ') + control('sdtContentLocked', run('1901'))),
    )
    const date = editor.schema.marks.instrField!.create({ instr: 'DATE \\@ "yyyy"' })
    editor.view.dispatch(
      editor.state.tr.addMark(...at('1901'), date).setMeta('addToHistory', false),
    )
    editor.view.dispatch(editor.state.tr.delete(...at('Old')))
    editor.commands.undo()
    expect(text()).toContain('Old')
    acceptAllRevisions(editor)
    expect(editor.state.doc.rangeHasMark(...at('New'), editor.schema.marks.ins!)).toBe(false)
    expect(executeOps(editor, [{ op: 'updateFields' }]).ok).toBe(true)
    expect(text()).toContain(String(new Date().getFullYear()))
    editor.commands.setContent('<p>Fresh</p>')
    expect(text()).toBe('Fresh')
  })

  it('with Track Changes on, a locked text stays without a mark', async () => {
    const { editor, at, type } = await open(PLACES[1]![1]('contentLocked'))
    Object.assign(editor.storage.trackChanges, { enabled: true, author: 'A' })
    const before = editor.state.doc
    type('X', at('Acme')[0] + 1)
    editor.view.dispatch(editor.state.tr.delete(...at('cm')))
    expect(editor.state.doc.eq(before)).toBe(true)
    editor.view.dispatch(editor.state.tr.delete(...at('today')))
    expect(editor.state.doc.rangeHasMark(...at('today'), editor.schema.marks.del!)).toBe(true)
  })

  it('findReplace leaves the locked places and names them', async () => {
    const body =
      PLACES[0]![1]('contentLocked') + p(run('Acme')) + p(control('sdtLocked', run('Acme')))
    const { editor, text } = await open(body)
    const done = executeOps(editor, [{ op: 'findReplace', find: 'Acme', replace: 'Zed' }])
    expect(text()).toBe('Dear Acme today|Zed|Zed')
    expect(done.blockReport).toContain('1 match(es) stay in locked content controls')
  })

  it("an assistant's op or tool on a locked control is refused with the lock's name", async () => {
    const { editor, text, at } = await open(PLACES[1]![1]('sdtContentLocked'))
    const before = text()
    const said: string[] = []
    setToastEmitter(null)
    setToastEmitter(({ text }) => said.push(text))
    const ops = executeOps(editor, [
      { op: 'deleteBlocks', target: { blockIndexes: [2] } },
      { op: 'deleteBlocks', target: { blockIndexes: [1] } },
    ])
    expect(ops.ok).toBe(false)
    expect(ops.error).toMatch(/op #1.*content control "Client".*cannot be deleted/s)
    const call = {
      id: '1',
      name: 'replace_blocks',
      input: { startBlockIndex: 1, endBlockIndex: 1, html: '<p>Zed</p>' },
    }
    const tool = await executeTool(editor, call, { bullet: '1', ordered: '2' })
    expect(tool).toMatchObject({ isError: true, mutated: false })
    setToastEmitter(null)
    expect(said).toEqual([])
    expect(tool.output).toContain('content control "Client"')
    expect(text()).toBe(before)
    editor.view.dispatch(
      editor.state.tr.setSelection(TextSelection.create(editor.state.doc, at('Dear')[0])),
    )
    const free = { ...call, input: { ...call.input, startBlockIndex: 0, endBlockIndex: 0 } }
    expect((await executeTool(editor, free, { bullet: '1', ordered: '2' })).isError).toBeFalsy()
  })
})
