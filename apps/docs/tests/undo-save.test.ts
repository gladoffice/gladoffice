// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// What is saved follows from the document as it stands: after Undo the file is the one before
// the edit, after Redo the one after it (docs/spec/docs-source-roundtrip.md, Undo and the file).
import { beforeAll, describe, expect, it } from 'vitest'
import { flushSync } from 'svelte'
import type { Editor } from '@tiptap/core'
import { closeHistory, redoDepth, undoDepth } from '@tiptap/pm/history'
import { strFromU8, unzipSync } from 'fflate'
import { parseDocx } from '@gladoffice/docx-engine'
import { insertImageFromDataUrl } from '@gladoffice/docs-core/editor/image-actions'
import { insertTextboxAt } from '../src/renderer/insert-actions'
import listActions from '../src/renderer/numbering-dialog-actions'
import { fixture, value } from './helpers/agent-controller-fixture'

type Fixture = Awaited<ReturnType<typeof fixture>>
type Controller = Fixture['controller']
type Parts = Record<string, string>

const SECRET = 'Secret remark'
const PIXEL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='

/** every part as text, but the time of saving and the ids each save numbers revisions with */
const partsOf = (bytes: Uint8Array): Parts =>
  Object.fromEntries(
    Object.entries(unzipSync(bytes)).map(([name, data]) => [
      name,
      strFromU8(data, !/\.(xml|rels)$/.test(name))
        .replace(/<dcterms:modified[^<]*<\/dcterms:modified>/, '')
        .replace(/(<w:(?:ins|del) w:id=")\d+/g, '$1'),
    ]),
  )
const save = async (f: Fixture) => partsOf((await f.serialize()).bytes)
/** the parts that differ, for a message a person can read */
const changed = (a: Parts, b: Parts) =>
  [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((name) => a[name] !== b[name])
const holding = (parts: Parts, text: string) =>
  Object.keys(parts).filter((name) => parts[name]!.includes(text))

const select = ({ editor }: Controller, text: string) => {
  let at = -1
  editor.state.doc.descendants((node, pos) => {
    if (at < 0 && node.isText && node.text!.includes(text)) at = pos + node.text!.indexOf(text)
  })
  expect(at, text).toBeGreaterThan(-1)
  editor.commands.setTextSelection({ from: at, to: at + text.length })
  flushSync()
}
const comment = (c: Controller, on: string, text: string) => {
  select(c, on)
  c.startNewComment()
  c.submitNewComment(text)
}
const note = (c: Controller, kind: 'footnote' | 'endnote', after: string, text: string) => {
  select(c, after)
  c.editor.commands.setTextSelection(c.editor.state.selection.to)
  c.setNotePrompt({ kind })
  c.submitNote(text)
}
const removeBlock = (c: Controller, text: string) => {
  select(c, text)
  const { tr, selection } = c.editor.state
  c.editor.view.dispatch(tr.delete(selection.$from.before(1), selection.$from.after(1)))
}
const inTextBox = (c: Controller, change: (sub: Editor) => void) => {
  const box = c.editor.view.dom.querySelector<HTMLElement & { editor: Editor }>(
    '.doc-textbox-editor',
  )!
  change(box.editor)
  window.dispatchEvent(new Event('ai-docs-commit-tables'))
}

type Edit = (f: Fixture) => unknown
const user =
  (change: (c: Controller) => unknown): Edit =>
  ({ controller }) =>
    change(controller)
/** one call of the assistant, a run of its own */
let runs = 0
const assistant =
  (name: string, input: Record<string, unknown>): Edit =>
  async ({ adapter: { surface } }) => {
    const runId = `run${++runs}`
    value(await surface.inspect({}))
    value(await surface.beginRun({ runId, attachmentIds: [] }))
    const result = value(await surface.execute({ runId, call: { id: runId, name, input } }))
    expect(result.isError, result.output).not.toBe(true)
    value(await surface.endRun({ runId }))
  }
const insertControl = user((c) =>
  c.editor.commands.insertContentAt(c.editor.state.doc.content.size, {
    type: 'docProtected',
    attrs: {
      blockType: 'passthrough',
      label: 'Control',
      genXml: `<w:sdt><w:sdtPr><w:id w:val="77"/></w:sdtPr><w:sdtContent><w:p><w:r><w:t>${SECRET}</w:t></w:r></w:p></w:sdtContent></w:sdt>`,
    },
  }),
)

/** the ribbon's Bullets button */
const toolbarList = (c: Controller) => {
  const numId = c.ribbonActions.allocateNumId('bullet')
  c.editor.chain().setNode('docListItem', { kind: 'bullet', numId, ilvl: 0 }).run()
}

/** each edit puts SECRET into the file, if a text can */
const ADDS: Record<string, Edit> = {
  'a comment': user((c) => comment(c, 'Beta', SECRET)),
  'a reply': user((c) => c.replyToComment(c.comments[0]!.id, SECRET)),
  'a footnote': user((c) => note(c, 'footnote', 'Beta', SECRET)),
  'a footnote before the others': user((c) => note(c, 'footnote', 'Alpha', SECRET)),
  'an endnote': user((c) => note(c, 'endnote', 'Beta', SECRET)),
  "a header's text": user((c) => c.ribbonActions.onHeader({ text: SECRET })),
  'a text box': user((c) => {
    insertTextboxAt(c.editor)
    flushSync()
    inTextBox(c, (sub) => sub.commands.insertContent(SECRET))
  }),
  'a tracked insertion': user((c) => {
    c.setTrackChanges(true)
    flushSync()
    select(c, 'Beta')
    c.editor.commands.insertContent(SECRET)
    c.setTrackChanges(false)
  }),
  'a content control': insertControl,
  'a bookmark': assistant('apply_ops', {
    ops: [{ op: 'insertBookmark', target: { blockIndexes: [1] }, name: 'Secret_remark' }],
  }),
  'a comment of the assistant': assistant('add_comment', {
    blockIndex: 1,
    text: 'Beta',
    comment: SECRET,
  }),
  'a footnote of the assistant': assistant('insert_footnote', {
    blockIndex: 1,
    afterText: 'Beta',
    text: SECRET,
  }),
}
/** each takes something away, or changes it */
const CHANGES: Record<string, Edit> = {
  'a picture': user((c) =>
    insertImageFromDataUrl(c.editor, PIXEL, 'Picture', undefined, {
      widthPx: 10,
      heightPx: 10,
      attrs: {},
    }),
  ),
  'a deleted comment with its reply': user((c) => c.deleteComment(c.comments[0]!.id)),
  'a deleted footnote': user((c) => c.deleteNote('footnote', c.footnotes[0]!.id)),
  'a deleted paragraph with a comment and a note': user((c) => removeBlock(c, 'Alpha')),
  'a deleted list item': user((c) => removeBlock(c, 'Item')),
  'an edited comment': user((c) => c.editComment(c.comments[0]!.id, SECRET)),
  'a resolved comment': user((c) => c.resolveComment(c.comments[0]!.id, true)),
  'an adjusted list indent': user((c) => {
    select(c, 'Item')
    listActions.editListLevel(c.numberingCtxRef.current, { indentLeft: 2000 })
  }),
  'a new list': user((c) => {
    select(c, 'Gamma')
    c.applyDefinedList([{ numFmt: 'upperRoman', lvlText: '%1)', indentLeft: 900 }], 'numbers')
  }),
  'a list of the toolbar': user((c) => {
    select(c, 'Gamma')
    toolbarList(c)
  }),
  'a list made without a definition': user((c) => {
    select(c, 'Gamma')
    c.editor.chain().setNode('docListItem', { kind: 'bullet', numId: null, ilvl: 0 }).run()
  }),
  'a restarted list': user((c) => {
    select(c, 'Item')
    c.restartNumbering()
  }),
  'a numbering value': user((c) => {
    select(c, 'Item')
    listActions.setNumberingValue(c.numberingCtxRef.current, { mode: 'restart', value: 7 })
  }),
}

let plain: Uint8Array
let rich: Uint8Array
beforeAll(async () => {
  const f = await fixture(
    ['Alpha one two.', 'Beta three four.', 'Gamma five.'].map((text) => ({
      type: 'docParagraph',
      content: [{ type: 'text', text }],
    })),
  )
  plain = (await f.serialize()).bytes
  await f.call('insert_content', { html: '<ol><li>Item</li></ol>', afterBlockIndex: 2 })
  comment(f.controller, 'one', 'Old comment')
  f.controller.replyToComment(f.controller.comments[0]!.id, 'Old reply')
  note(f.controller, 'footnote', 'two', 'Old footnote')
  note(f.controller, 'endnote', 'two', 'Old endnote')
  flushSync()
  rich = (await f.serialize()).bytes
}, 60_000)

async function open(bytes: Uint8Array): Promise<Fixture> {
  const f = await fixture()
  const file = { id: 'undo.docx', name: 'undo.docx' }
  await f.controller.initializeDocument({ file, docxBytes: bytes, parsed: await parseDocx(bytes) })
  flushSync()
  // another document, as the editor's own notice of it says
  f.adapter.refresh()
  value(await f.adapter.surface.endRun({ runId: 'run' }))
  f.controller.editor.view.dispatch(closeHistory(f.controller.editor.state.tr))
  return f
}
const steps = async (f: Fixture, what: 'undo' | 'redo', until: number) => {
  const { editor } = f.controller
  while (undoDepth(editor.state) !== until) {
    expect(editor.commands[what]()).toBe(true)
    flushSync()
  }
}

async function check(bytes: Uint8Array, edit: Edit, saveBetween: boolean, adds: boolean) {
  const f = await open(bytes)
  const { controller: c } = f
  const before = await save(f)
  const start = undoDepth(c.editor.state)
  await edit(f)
  flushSync()
  const end = undoDepth(c.editor.state)
  expect(end, 'one step').toBe(start + 1)
  let after: Parts | undefined
  if (saveBetween) {
    after = await save(f)
    expect(changed(before, after)).not.toEqual([])
    if (adds) expect(holding(after, 'ecret')).not.toEqual([])
  }
  await steps(f, 'undo', start)
  const undone = await save(f)
  expect(holding(undone, 'ecret')).toEqual([])
  expect(changed(before, undone)).toEqual([])
  expect(c.hasUnsavedChanges).toBe(false)
  await steps(f, 'redo', end)
  expect(redoDepth(c.editor.state)).toBe(0)
  const redone = await save(f)
  if (adds) expect(holding(redone, 'ecret')).not.toEqual([])
  if (after) expect(changed(after, redone)).toEqual([])
}

describe.each([
  ['before a save', false],
  ['after a save', true],
])('Undo %s', (_when, saveBetween) => {
  it.each(Object.entries(ADDS).filter(([name]) => name !== 'a reply'))(
    'of %s leaves nothing of it in the file, and Redo gives it back',
    (_name, edit) => check(plain, edit, saveBetween, true),
  )
  it.each(Object.entries(ADDS))(
    'of %s in a document with comments and notes leaves nothing of it in the file',
    (_name, edit) => check(rich, edit, saveBetween, true),
  )
  it.each(Object.entries(CHANGES))('of %s gives the file before it', (_name, edit) =>
    check(rich, edit, saveBetween, false),
  )
})

it('Undo skips no step of the lists, whatever list was made between', async () => {
  const f = await open(plain)
  const { controller: c } = f
  const define = (on: string, indentLeft: number) => {
    select(c, on)
    c.applyDefinedList([{ numFmt: 'upperRoman', lvlText: '%1)', indentLeft }], 'numbers')
  }
  const indent = (indentLeft: number) =>
    listActions.editListLevel(c.numberingCtxRef.current, { indentLeft })
  const edits = [
    () => define('Alpha', 900),
    () => indent(2000),
    () => {
      select(c, 'Beta')
      toolbarList(c)
    },
    () => indent(3000),
    () => define('Gamma', 1100),
  ]
  const files = [await save(f)]
  for (const edit of edits) {
    edit()
    flushSync()
    files.push(await save(f))
  }
  expect(undoDepth(c.editor.state)).toBe(edits.length)
  for (const at of [4, 3, 2, 1, 0, 1, 2, 3, 4, 5]) {
    c.editor.commands[at < undoDepth(c.editor.state) ? 'undo' : 'redo']()
    flushSync()
    expect(changed(files[at]!, await save(f)), `step ${at}`).toEqual([])
    expect(c.hasUnsavedChanges).toBe(at > 0)
  }
})

it('a value set on the first item of a list defined just before is saved with its list', async () => {
  const f = await open(plain)
  const { controller: c } = f
  select(c, 'Alpha')
  c.applyDefinedList([{ numFmt: 'upperRoman', lvlText: '%1)', indentLeft: 900 }], 'numbers')
  listActions.setNumberingValue(c.numberingCtxRef.current, { mode: 'restart', value: 7 })
  flushSync()
  const parts = await save(f)
  const numId = /<w:numId w:val="(\d+)"/.exec(parts['word/document.xml']!)![1]
  const num = new RegExp(`<w:num w:numId="${numId}".*?</w:num>`, 's')
  expect(num.exec(parts['word/numbering.xml']!)?.[0]).toContain('<w:startOverride w:val="7"/>')
  expect(parts['word/numbering.xml']).toContain('upperRoman')
})

/** the edits a walk picks from: those whose place is there at any time, and typing */
const WALK: Edit[] = [
  ADDS['a comment']!,
  ADDS['a footnote']!,
  ADDS['a footnote before the others']!,
  ADDS['an endnote']!,
  ADDS["a header's text"]!,
  ADDS['a tracked insertion']!,
  ADDS['a comment of the assistant']!,
  ADDS['a footnote of the assistant']!,
  ADDS['a content control']!,
  user((c) => c.comments[0] && c.replyToComment(c.comments[0].id, SECRET)),
  user(
    (c) => c.comments[0] && c.editComment(c.comments[0].id, `Edited ${undoDepth(c.editor.state)}`),
  ),
  user((c) => c.comments.at(-1) && c.deleteComment(c.comments.at(-1)!.id)),
  user((c) => c.footnotes[0] && c.deleteNote('footnote', c.footnotes[0].id)),
  user((c) => c.editor.commands.insertContentAt(1, 'typed ')),
  user((c) => {
    const { tr, doc } = c.editor.state
    if (doc.child(0).textContent.includes('one') && doc.childCount > 4)
      c.editor.view.dispatch(tr.delete(0, doc.child(0).nodeSize))
  }),
  CHANGES['an adjusted list indent']!,
  CHANGES['a new list']!,
  CHANGES['a list of the toolbar']!,
  CHANGES['a numbering value']!,
]

it.each([1, 2, 3, 4])(
  'the file is always the one of that place in the history, whatever was edited, undone, redone and saved (walk %i)',
  async (seed) => {
    let state = seed * 7919
    const pick = (count: number) => (state = (state * 48271) % 2147483647) % count
    const f = await open(rich)
    const { controller: c } = f
    // the plain model: the file at each depth of the history
    const files = [await save(f)]
    const trail: string[] = []
    for (let i = 0; i < 24; i++) {
      const at = undoDepth(c.editor.state)
      const move = pick(5)
      if (move > 2 && at) {
        trail.push('undo')
        c.editor.commands.undo()
      } else if (move === 2 && redoDepth(c.editor.state)) {
        trail.push('redo')
        c.editor.commands.redo()
      } else {
        const edit = pick(WALK.length)
        const { doc } = c.editor.state
        if (edit < 6 && !doc.textContent.includes(edit === 2 ? 'Alpha' : 'Beta')) continue
        // the assistant names the paragraph by its place
        if ((edit === 6 || edit === 7) && !doc.child(1).textContent.startsWith('Beta')) continue
        trail.push(`edit ${edit}`)
        await WALK[edit]!(f)
        flushSync()
        c.editor.view.dispatch(closeHistory(c.editor.state.tr))
        const now = undoDepth(c.editor.state)
        expect(now - at, trail.join(', ')).toBeLessThanOrEqual(1)
        if (now > at) files.splice(now, Infinity, await save(f))
        continue
      }
      flushSync()
      expect(changed(files[undoDepth(c.editor.state)]!, await save(f)), trail.join(', ')).toEqual(
        [],
      )
    }
  },
  120_000,
)
