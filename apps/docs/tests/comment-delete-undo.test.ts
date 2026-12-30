// SPDX-License-Identifier: Apache-2.0
import { createDocsAgentStores } from '../src/renderer/ai/store-access'
// The body of a comment or note comes and goes in the undo step of its mark, and only a command
// that deletes it takes it away: a missing mark is no deletion (docs/spec/docs-review-ui.md).
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushSync, tick } from 'svelte'
import { strFromU8, unzipSync } from 'fflate'
import type { Editor } from '@tiptap/core'
import { closeHistory, undoDepth } from '@tiptap/pm/history'
import { TextSelection } from '@tiptap/pm/state'
import { parseDocx } from '@gladoffice/docx-engine'
import { applyCase } from '@gladoffice/docs-core/editor/case-transform'
import { commentAnchors } from '@gladoffice/docs-core/editor/comments'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { createDocsAgentSurface } from '../src/renderer/ai/agent-surface'
import { replaceSpelling, type SpellTarget } from '../src/renderer/desktop-spelling'
import { currentDocGeneration } from '../src/renderer/file-actions'
import Find from '../src/web-svelte/Find.svelte'
import {
  act,
  NATIVE_ROOT_PRELOAD_MS,
  nativeRoot,
  nativeRootEnvironment,
  preloadNativeRoot,
  render,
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
const bold = (content: string) => `<w:r><w:rPr><w:b/></w:rPr>${content}</w:r>`
const para = (content: string) => `<w:p>${content}</w:p>`
const start = (id: number) => `<w:commentRangeStart w:id="${id}"/>`
const end = (id: number) =>
  `<w:commentRangeEnd w:id="${id}"/><w:r><w:commentReference w:id="${id}"/></w:r>`
const NOTE = '<w:r><w:footnoteReference w:id="1"/></w:r>'

const ONE =
  para(run('Start ') + start(1) + bold('<w:t>teh</w:t>') + end(1) + run(' tail')) +
  para(run('Close'))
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

/** the comments the saved body anchors, by the rule the save drops the others by (docs/spec/docs-source-roundtrip.md) */
async function anchored(c: Controller): Promise<string[]> {
  const body = (await partsOf(c))('document')
  const anchors = body.matchAll(/<w:comment(?:Reference|RangeStart|RangeEnd)\b[^>]*w:id="(\d+)"/g)
  return [...new Set([...anchors].map(([, id]) => id!))].sort()
}
/** the text of the saved body with the marks of comment 1's range and of what is tracked */
async function savedText(c: Controller): Promise<string> {
  const body = (await partsOf(c))('document')
  return body
    .replace(/<w:commentRangeStart w:id="1"\/>/g, '[')
    .replace(/<w:commentRangeEnd w:id="1"\/>/g, ']')
    .replace(/<w:del\b.*?<\/w:del>/g, (del) => `-${del}-`)
    .replace(/<\/w:p>/g, '|')
    .replace(/<[^>]*>/g, '')
    .trim()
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
const clearByKey = ({ editor }: Controller) =>
  act(() =>
    editor.view.dom.dispatchEvent(
      new KeyboardEvent('keydown', {
        code: 'Space',
        key: ' ',
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      }),
    ),
  )
async function replaceInPanel(c: Controller, find: string, text: string, all = false) {
  const { container } = render(Find, {
    editor: c.editor,
    lang: 'en',
    onClose: () => {},
    focusFindNonce: 0,
    focusReplaceNonce: 0,
    focusGoToNonce: 0,
  })
  const click = async (label: string) => {
    ;[...container.querySelectorAll('button')].find((b) => b.textContent?.trim() === label)!.click()
    await tick()
  }
  const fill = async (selector: string, value: string) => {
    const input = container.querySelector<HTMLInputElement>(selector)!
    input.value = value
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await tick()
    return input
  }
  await click('Replace')
  const from = await fill('.find-input', find)
  const to = await fill('input[aria-label="Replace with"]', text)
  const enter = async (input: HTMLElement) => {
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await tick()
  }
  await enter(from)
  await (all ? click('Replace All') : enter(to))
}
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
    edits: c.edits,
    getEditor: () => c.editor,
    getSourceGeneration: () => currentDocGeneration(c.editor),
    editable: () => true,
    getNumIds: () => ({ bullet: null, ordered: null }),
    stores: createDocsAgentStores(c.agentStores),
  })
  await surface.inspect({})
  await surface.beginRun({ runId: 'run', attachmentIds: [] })
  for (const [name, input] of calls) {
    const result = await surface.execute({ runId: 'run', call: { id: name, name, input } })
    expect(result).toMatchObject({ ok: true, value: { mutated: true } })
  }
  await surface.endRun({ runId: 'run' })
}

/** edits of commented text that delete no comment */
const EDITS: Array<[string, string, (c: Controller) => unknown]> = [
  [
    'Clear Formatting on the commented word',
    ONE,
    (c) => {
      selectText(c, 'teh')
      clearByKey(c)
    },
  ],
  [
    'Clear Formatting on the whole paragraph',
    ONE,
    (c) => {
      const $at = paragraphOf(c, 'Start')
      select(c, $at.start(), $at.end())
      document.querySelector<HTMLElement>('[data-command="home.clear-formatting"]')!.click()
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
  ['Replace', ONE, (c) => replaceInPanel(c, 'teh', 'the')],
  ['Replace All', ONE, (c) => replaceInPanel(c, 'teh', 'the', true)],
  [
    'Change Case',
    ONE,
    (c) => {
      selectText(c, 'teh')
      act(() => applyCase(c.editor, 'upper'))
    },
  ],
  [
    "the assistant's Change Case",
    ONE,
    (c) =>
      assistant(c, [
        [
          'apply_ops',
          { ops: [{ op: 'changeCase', target: { blockIndexes: [0] }, mode: 'upper' }] },
        ],
      ]),
  ],
  [
    "the assistant's replacement",
    ONE,
    (c) =>
      assistant(c, [['apply_ops', { ops: [{ op: 'findReplace', find: 'teh', replace: 'the' }] }]]),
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
    const depth = undoDepth(c.editor.state)
    await edit(c)
    expect(undoDepth(c.editor.state)).toBeGreaterThan(depth)
    expect(await bodies(c)).toEqual(['Comment 1'])
    expect(await anchored(c)).toEqual(['1'])
    // the body holds no anchor of a text box
    if (!body.includes('txbx'))
      expect(commentAnchors(c.editor.state.doc).map(({ id }) => id)).toEqual(['1'])
    undo(c)
    expect(await bodies(c)).toEqual(['Comment 1'])
    redo(c)
    expect(await bodies(c)).toEqual(['Comment 1'])
  })

  it.each([
    ['the whole word', 'teh', 'Start [the] tail|Close|'],
    ['a text it covers a part of, from its middle', 'eh ta', 'Start [tthe]il|Close|'],
    ['a text it covers a part of, from before it', 'rt t', 'Sta[theeh] tail|Close|'],
    ['a text around it', 'rt teh ta', 'Sta[the]il|Close|'],
  ])('on the new text, when Replace puts it over %s', async (_name, find, saved) => {
    const c = await open(ONE)
    await replaceInPanel(c, find, 'the')
    expect(await savedText(c)).toBe(saved)
    expect(await bodies(c)).toEqual(['Comment 1'])
  })

  it('with its reply, at the paragraph left of it when its first and its last are deleted', async () => {
    const c = await open(THREE)
    act(() => c.replyToComment('1', 'Comment reply'))
    removeParagraph(c, 'First')
    removeParagraph(c, 'Third')
    const saved = (await partsOf(c))('document')
    expect(saved).toMatch(/Second<.*commentReference w:id="1".*commentReference w:id="2".*Close</)
    expect(await bodies(c)).toEqual(['Comment 1', 'Comment reply'])
    act(() => c.deleteComment('1'))
    expect(await anchored(c)).toEqual([])
    undo(c)
    expect(await anchored(c)).toEqual(['1', '2'])
  })

  it.each([
    ['link', '<w:hyperlink w:anchor="Mark">', '</w:hyperlink>', /<w:hyperlink.*?<\/w:hyperlink>/],
    ['field', '<w:fldSimple w:instr=" DATE ">', '</w:fldSimple>', /<w:fldSimple.*?<\/w:fldSimple>/],
  ])(
    'and a %s takes only the new text of a Replace within it',
    async (_name, open_, close, all) => {
      const body = para(run('See ') + open_ + run('Fig 1') + close + run(' shows')) + ONE
      const replaced = async (find: string, text: string) => {
        const c = await open(body)
        await replaceInPanel(c, find, text)
        expect((await savedText(c)).split('|')[0]).toBe('See Fig 1 shows'.replace(find, text))
        return all.exec((await partsOf(c))('document'))?.[0].replace(/<[^>]*>/g, '')
      }
      expect(await replaced('Fig 1', 'Fig 2')).toBe('Fig 2')
      expect(await replaced('1', '2')).toBe('Fig 2')
      expect(await replaced('1 shows', '2 displays')).toBe('Fig ')
      expect(await replaced('Fig 1 shows', 'Fig 2 displays')).toBeUndefined()
      expect(await replaced('See Fig', 'In Fig')).toBe(' 1')
    },
  )

  it('when Replace All leaves live text live, and struck text struck', async () => {
    const del = (text: string) =>
      `<w:del w:id="9" w:author="Ann"><w:r><w:delText>${text}</w:delText></w:r></w:del>`
    const c = await open(para(start(1) + del('T') + run('eh') + end(1) + run(' ') + del('Teh')))
    await replaceInPanel(c, 'Teh', 'The', true)
    expect(await savedText(c)).toBe('[The] -The-|')
  })

  it('and so does all else that is content, when Clear Formatting takes the format', async () => {
    const c = await open(
      para(
        '<w:bookmarkStart w:id="5" w:name="Mark"/>' +
          start(1) +
          bold('<w:t>Words</w:t>') +
          end(1) +
          NOTE +
          `<w:hyperlink w:anchor="Mark">${bold('<w:t>Link</w:t>')}</w:hyperlink>` +
          `<w:fldSimple w:instr=" AUTHOR ">${bold('<w:t>Field</w:t>')}</w:fldSimple>` +
          `<w:ins w:id="8" w:author="Ann">${bold('<w:t>New</w:t>')}</w:ins>` +
          `<w:del w:id="9" w:author="Ann">${bold('<w:delText>Old</w:delText>')}</w:del>` +
          '<w:bookmarkEnd w:id="5"/>',
      ) + para(run('Close')),
    )
    const $at = paragraphOf(c, 'Words')
    select(c, $at.start(), $at.end())
    clearByKey(c)
    const saved = (await partsOf(c))('document')
    expect(saved).not.toContain('<w:b/>')
    for (const kept of [
      '<w:bookmarkStart [^>]*w:name="Mark"',
      '<w:commentRangeStart w:id="1"/>.*Words.*<w:commentRangeEnd w:id="1"/>',
      '<w:footnoteReference w:id="1"/>',
      '<w:hyperlink [^>]*w:anchor="Mark".*Link',
      'AUTHOR.*Field',
      '<w:ins [^>]*>.*New.*</w:ins>',
      '<w:del [^>]*>.*Old.*</w:del>',
    ])
      expect(saved).toMatch(new RegExp(kept))
    expect(await bodies(c)).toEqual(['Comment 1', 'Note'])
  })

  it('at its paragraph when its text is typed over, and goes from the text with that', async () => {
    const c = await open(ONE)
    selectText(c, 'teh')
    type(c, 'the')
    expect(await bodies(c)).toEqual(['Comment 1'])
    expect(await anchored(c)).toEqual(['1'])
    removeParagraph(c, 'Start')
    expect((await partsOf(c))('comments')).not.toContain('Comment 1')
    expect(await anchored(c)).toEqual([])
    expect(commentAnchors(c.editor.state.doc)).toEqual([])
    expect(c.comments).toHaveLength(1)
    undo(c)
    expect(await bodies(c)).toEqual(['Comment 1'])
    expect(await anchored(c)).toEqual(['1'])
  })

  it('through a cut and paste with its note, and their Undo', async () => {
    const c = await open(NOTED)
    const $at = paragraphOf(c, 'x ')
    select(c, $at.start(), $at.end())
    const held = take(c, 'cut')
    expect([c.comments.length, c.footnotes.length]).toEqual([1, 1])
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
    expect(c.comments).toHaveLength(1)
    undo(c)
    expect(await bodies(c)).toEqual(['Comment 1'])
  })

  it('an assistant run that edits a comment and deletes its text is undone to the original comment', async () => {
    const c = await open(ONE)
    await assistant(c, [
      ['edit_comment', { id: '1', text: 'Comment edited' }],
      ['apply_ops', { ops: [{ op: 'deleteBlocks', target: { blockIndexes: [0] } }] }],
    ])
    expect(c.comments.map(({ text }) => text)).toEqual(['Comment edited'])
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
