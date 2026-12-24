// SPDX-License-Identifier: Apache-2.0
// The body of a comment or note comes and goes in the undo step of its mark, and only a command
// that deletes it takes it away: a missing mark is no deletion (docs/spec/docs-review-ui.md).
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import { strFromU8, unzipSync } from 'fflate'
import type { Editor } from '@tiptap/core'
import { closeHistory, undoDepth } from '@tiptap/pm/history'
import { TextSelection } from '@tiptap/pm/state'
import { parseDocx } from '@gladoffice/docx-engine'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { createDocsAgentSurface } from '../src/renderer/ai/agent-surface'
import { replaceSpelling, type SpellTarget } from '../src/renderer/desktop-spelling'
import { currentDocGeneration } from '../src/renderer/file-actions'
import {
  act,
  NATIVE_ROOT_PRELOAD_MS,
  nativeRoot,
  nativeRootEnvironment,
  preloadNativeRoot,
} from './helpers/native-test-ui'

beforeAll(preloadNativeRoot, NATIVE_ROOT_PRELOAD_MS)
beforeEach(() => {
  nativeRootEnvironment()
  vi.stubGlobal('ClipboardEvent', class extends Event {})
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const W = 'application/vnd.openxmlformats-officedocument.wordprocessingml'
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const NS =
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml"'
const run = (text: string) => `<w:r><w:t xml:space="preserve">${text}</w:t></w:r>`
const para = (content: string) => `<w:p>${content}</w:p>`
const start = (id: number) => `<w:commentRangeStart w:id="${id}"/>`
const end = (id: number) =>
  `<w:commentRangeEnd w:id="${id}"/><w:r><w:commentReference w:id="${id}"/></w:r>`
const NOTE = '<w:r><w:footnoteReference w:id="1"/></w:r>'

const ONE = para(run('Start ') + start(1) + run('teh') + end(1) + run(' tail')) + para(run('Close'))
const NOTED = para(run('x ') + start(1) + run('Commented') + end(1) + NOTE) + para(run('Close'))
/** a comment over three paragraphs, whose marks are the first's and the last's */
const THREE =
  para(run('Before')) +
  para(start(1) + run('First')) +
  para(run('Second')) +
  para(run('Third') + end(1)) +
  para(run('Close'))
const box = (id: number) =>
  para(
    `<w:r><w:pict xmlns:v="urn:schemas-microsoft-com:vml"><v:shape style="width:200pt;height:60pt"><v:textbox><w:txbxContent>${para(start(id) + run('Boxed') + end(id))}</w:txbxContent></v:textbox></v:shape></w:pict></w:r>`,
  )

type Controller = Awaited<ReturnType<typeof nativeRoot>>['controller']

/** a document whose comments are "Comment <id>" and whose footnote is "Note" */
async function open(bodyXml: string, ids = [1]): Promise<Controller> {
  const { controller } = await nativeRoot()
  const comment = (id: number) =>
    `<w:comment w:id="${id}" w:author="Ann"><w:p w14:paraId="0000000${id}">${run(`Comment ${id}`)}</w:p></w:comment>`
  const note = bodyXml.includes(NOTE)
    ? `<w:footnote w:id="1">${para(run('Note'))}</w:footnote>`
    : ''
  const docxBytes = await buildDocx({
    bodyXml,
    extraRels: `<Relationship Id="rId20" Type="${REL}/footnotes" Target="footnotes.xml"/><Relationship Id="rId21" Type="${REL}/comments" Target="comments.xml"/>`,
    extraParts: [
      {
        path: 'word/footnotes.xml',
        contentType: `${W}.footnotes+xml`,
        xml: `<w:footnotes ${NS}>${note}</w:footnotes>`,
      },
      {
        path: 'word/comments.xml',
        contentType: `${W}.comments+xml`,
        xml: `<w:comments ${NS}>${ids.map(comment).join('')}</w:comments>`,
      },
    ],
  })
  const file = { id: 'c.docx', name: 'c.docx' }
  const parsed = await parseDocx(docxBytes)
  expect(await controller.initializeDocument({ file, docxBytes, parsed })).toBe(true)
  flushSync()
  controller.editor.view.dispatch(closeHistory(controller.editor.state.tr))
  return controller
}

const partsOf = async (c: Controller) => {
  const zip = unzipSync((await c.serializeDocument({ embedFonts: false })).bytes)
  return (name: string) => (zip[`word/${name}.xml`] ? strFromU8(zip[`word/${name}.xml`]!) : '')
}
/** the comments and notes listed, after a check that the file holds the same ones */
async function bodies(c: Controller): Promise<string[]> {
  flushSync()
  const listed = [...c.comments, ...c.footnotes].map(({ text }) => text)
  const part = await partsOf(c)
  const saved = [...(part('comments') + part('footnotes')).matchAll(/>((?:Comment|Note)[^<]*)</g)]
  expect(saved.map(([, text]) => text).sort()).toEqual([...listed].sort())
  return listed
}

const placeOf = (editor: Editor, text: string) => {
  let at = -1
  editor.state.doc.descendants((node, pos) => {
    if (at < 0 && node.isText && node.text!.includes(text)) at = pos + node.text!.indexOf(text)
  })
  expect(at, text).toBeGreaterThan(-1)
  return at
}
const select = ({ editor }: Controller, from: number, to = from) =>
  act(() =>
    editor.view.dispatch(
      editor.state.tr.setSelection(TextSelection.create(editor.state.doc, from, to)),
    ),
  )
const selectText = (c: Controller, text: string) => {
  const from = placeOf(c.editor, text)
  select(c, from, from + text.length)
}
const paragraphOf = ({ editor }: Controller, text: string) =>
  editor.state.doc.resolve(placeOf(editor, text))
const removeParagraph = (c: Controller, text: string) => {
  const $at = paragraphOf(c, text)
  act(() => c.editor.view.dispatch(c.editor.state.tr.delete($at.before(1), $at.after(1))))
}
const type = ({ editor }: Controller, text: string) =>
  act(() => editor.view.dispatch(editor.state.tr.insertText(text)))
const undo = (c: Controller) => act(() => c.editor.commands.undo())
const redo = (c: Controller) => act(() => c.editor.commands.redo())

function send(c: Controller, name: string, clipboardData: object) {
  const event = new Event(name, { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'clipboardData', { value: clipboardData })
  act(() => c.editor.view.dom.dispatchEvent(event))
}
function take(c: Controller, name: 'copy' | 'cut') {
  const held = new Map<string, string>()
  send(c, name, {
    items: [],
    clearData: () => held.clear(),
    setData: (kind: string, value: string) => held.set(kind, value),
    getData: (kind: string) => held.get(kind) ?? '',
  })
  return held
}
const paste = (c: Controller, held: Map<string, string>) =>
  send(c, 'paste', {
    items: [],
    files: [],
    types: [...held.keys()],
    getData: (kind: string) => held.get(kind) ?? '',
  })

async function assistant(c: Controller, calls: Array<[string, Record<string, unknown>]>) {
  const { surface } = createDocsAgentSurface({
    getEditor: () => c.editor,
    getSourceGeneration: () => currentDocGeneration(c.editor),
    editable: () => true,
    getNumIds: () => ({ bullet: null, ordered: null }),
    stores: c.agentStores,
  })
  await surface.beginRun({ runId: 'run', attachmentIds: [] })
  for (const [name, input] of calls) {
    const result = await surface.execute({ runId: 'run', call: { id: name, name, input } })
    expect(result).toMatchObject({ ok: true, value: { mutated: true } })
  }
  await surface.endRun({ runId: 'run' })
}

/** edits that take a comment's mark off its text, or a part of it away */
const EDITS: Array<[string, string, (c: Controller) => unknown]> = [
  [
    'Clear Formatting on the commented word',
    ONE,
    (c) => {
      selectText(c, 'teh')
      act(() => c.editor.chain().focus().unsetAllMarks().run())
    },
  ],
  [
    'Clear Formatting on the whole paragraph',
    ONE,
    (c) => {
      const $at = paragraphOf(c, 'Start')
      select(c, $at.start(), $at.end())
      act(() => c.editor.chain().focus().unsetAllMarks().run())
    },
  ],
  [
    'a spelling correction',
    ONE,
    (c) => {
      const from = placeOf(c.editor, 'teh')
      const target = { editor: c.editor, from, to: from + 3, word: 'teh' } as SpellTarget
      act(() => replaceSpelling(target, 'the'))
    },
  ],
  [
    'Replace',
    ONE,
    (c) =>
      assistant(c, [['apply_ops', { ops: [{ op: 'findReplace', find: 'teh', replace: 'the' }] }]]),
  ],
  [
    'typing over it',
    ONE,
    (c) => {
      selectText(c, 'teh')
      type(c, 'the')
    },
  ],
  [
    'joining its first paragraph to the one before',
    THREE,
    (c) => {
      select(c, placeOf(c.editor, 'First'))
      act(() => {
        const event = new KeyboardEvent('keydown', { key: 'Backspace', cancelable: true })
        c.editor.view.someProp('handleKeyDown', (handle) => handle(c.editor.view, event))
      })
      expect(c.editor.state.doc.child(0).textContent).toBe('BeforeFirst')
    },
  ],
  ['deleting its first paragraph of three', THREE, (c) => removeParagraph(c, 'First')],
  [
    'deleting the text of its first paragraph',
    THREE,
    (c) => {
      selectText(c, 'First')
      act(() => c.editor.commands.deleteSelection())
    },
  ],
  [
    'deleting from before it into its second paragraph',
    THREE,
    (c) => {
      select(c, placeOf(c.editor, 'Before') + 2, placeOf(c.editor, 'Second') + 2)
      act(() => c.editor.commands.deleteSelection())
    },
  ],
  [
    'cutting its first paragraph and pasting it back',
    THREE,
    (c) => {
      select(c, placeOf(c.editor, 'First'), placeOf(c.editor, 'Second'))
      const held = take(c, 'cut')
      select(c, 1)
      paste(c, held)
      expect(c.editor.state.doc.textContent).toContain('First')
    },
  ],
  [
    'making its first paragraph a heading',
    THREE,
    (c) => {
      selectText(c, 'First')
      act(() => c.editor.chain().setNode('docHeading', { level: 1 }).run())
    },
  ],
  [
    'deleting one of two texts that name it, one in a text box',
    ONE + box(1),
    (c) => removeParagraph(c, 'Start'),
  ],
]

describe('a comment stays in the list and in the file', () => {
  it.each(EDITS)('through %s, its Undo and its Redo', async (_name, body, edit) => {
    const c = await open(body)
    await edit(c)
    expect(await bodies(c)).toEqual(['Comment 1'])
    undo(c)
    expect(await bodies(c)).toEqual(['Comment 1'])
    redo(c)
    expect(await bodies(c)).toEqual(['Comment 1'])
  })

  it('through a cut and paste with its note, and their Undo', async () => {
    const c = await open(NOTED)
    const $at = paragraphOf(c, 'x ')
    select(c, $at.start(), $at.end())
    const held = take(c, 'cut')
    expect(await bodies(c)).toEqual(['Comment 1', 'Note'])
    select(c, c.editor.state.doc.content.size - 1)
    paste(c, held)
    expect(await bodies(c)).toEqual(['Comment 1', 'Note'])
    expect((await partsOf(c))('document')).toContain('<w:commentRangeStart w:id="1"/>')
    undo(c)
    undo(c)
    expect(await bodies(c)).toEqual(['Comment 1', 'Note'])
    expect(c.hasUnsavedChanges).toBe(false)
  })

  it('through typing, when another is in a text box, or has a reference alone', async () => {
    const lone = para(run('Point') + '<w:r><w:commentReference w:id="3"/></w:r>')
    const c = await open(ONE + box(2) + lone, [1, 2, 3])
    act(() => c.editor.commands.insertContentAt(1, 'x'))
    expect(await bodies(c)).toEqual(['Comment 1', 'Comment 2', 'Comment 3'])
    undo(c)
    expect(c.hasUnsavedChanges).toBe(false)
  })
})

describe('the body of a comment or note is part of the step of its mark', () => {
  it('a thread is deleted in one step; Undo brings it back at its place, Redo takes it again', async () => {
    const c = await open(ONE + para(start(2) + run('Other') + end(2)), [1, 2])
    act(() => c.replyToComment('1', 'Comment reply'))
    const depth = undoDepth(c.editor.state)
    act(() => c.deleteComment('1'))
    expect(undoDepth(c.editor.state)).toBe(depth + 1)
    expect(await bodies(c)).toEqual(['Comment 2'])
    undo(c)
    expect(await bodies(c)).toEqual(['Comment 1', 'Comment 2', 'Comment reply'])
    redo(c)
    expect(await bodies(c)).toEqual(['Comment 2'])
  })

  it('a reply, its resolved state and an edit are a step each, across typing, saves and recovery copies', async () => {
    const c = await open(ONE)
    const states: string[] = []
    const edits: Array<() => unknown> = [
      () => c.replyToComment('1', 'Comment reply'),
      () => type(c, 'typed'),
      () => c.resolveComment('1', true),
      () => c.editComment('1', 'Comment 1b'),
      () => removeParagraph(c, 'tail'),
      () => c.deleteComment('1'),
    ]
    for (const edit of edits) {
      states.push(JSON.stringify(c.comments))
      act(edit)
      act(() => c.editor.view.dispatch(closeHistory(c.editor.state.tr)))
      await c.serializeDocument({ recovery: true, embedFonts: false })
      await c.serializeDocument({ embedFonts: false })
    }
    const last = JSON.stringify(c.comments)
    for (const state of [...states].reverse()) {
      undo(c)
      expect(JSON.stringify(c.comments)).toBe(state)
    }
    expect(await bodies(c)).toEqual(['Comment 1'])
    for (const state of [...states.slice(1), last]) {
      redo(c)
      expect(JSON.stringify(c.comments)).toBe(state)
    }
  })

  it('a comment whose text is gone is deleted from the list, and Undo brings it back', async () => {
    const c = await open(ONE)
    selectText(c, 'teh')
    type(c, 'the')
    act(() => c.deleteComment('1'))
    expect(await bodies(c)).toEqual([])
    undo(c)
    expect(await bodies(c)).toEqual(['Comment 1'])
  })

  it('an assistant run that edits a comment and deletes its text is undone to the original comment', async () => {
    const c = await open(ONE)
    await assistant(c, [
      ['edit_comment', { id: '1', text: 'Comment edited' }],
      ['apply_ops', { ops: [{ op: 'deleteBlocks', target: { blockIndexes: [0] } }] }],
    ])
    expect(await bodies(c)).toEqual(['Comment edited'])
    undo(c)
    expect(await bodies(c)).toEqual(['Comment 1'])
    expect(c.hasUnsavedChanges).toBe(false)
  })

  it('a copy brings no mark of a comment or note deleted since', async () => {
    const c = await open(NOTED)
    const $at = paragraphOf(c, 'x ')
    select(c, $at.start(), $at.end())
    const held = take(c, 'copy')
    act(() => c.deleteComment('1'))
    act(() => c.deleteNote('footnote', '1'))
    select(c, c.editor.state.doc.content.size - 1)
    paste(c, held)
    expect(c.editor.state.doc.textContent).toMatch(/Close.*Commented/)
    expect(await bodies(c)).toEqual([])
    const saved = (await partsOf(c))('document')
    expect(saved).not.toMatch(/<w:(comment|footnote)Re(ference|ange)/)
  })
})
