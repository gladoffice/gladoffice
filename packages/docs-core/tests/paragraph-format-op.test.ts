// SPDX-License-Identifier: Apache-2.0
// setParagraphFormat carries the Paragraph dialog and the direction buttons
// (docs/spec/docs-shared-agent.md, Paragraph format): direction, exact and at-least line
// spacing, the pagination flags and the outline level.
import { expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import { editorExtensions } from '../src/editor/extensions'
import { executeOps, opSignatures } from '../src/ai/ops'
import { LINE_TWIPS_MAX, LINE_TWIPS_MIN } from '../src/ai/ops/validate'

function editorWith(html: string): Editor {
  return new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: html,
  })
}
const attrsOf = (editor: Editor, index: number) => editor.state.doc.child(index).attrs

it('setParagraphFormat direction flips a paragraph to RTL and back, keeping its logical alignment', () => {
  const editor = editorWith('<p>One</p><p>Two</p>')
  const rtl = executeOps(editor, [
    { op: 'setParagraphFormat', target: { blockIndexes: [0] }, align: 'right' },
    { op: 'setParagraphFormat', target: { blockIndexes: [0, 1] }, direction: 'rtl' },
  ])
  expect(rtl.ok, JSON.stringify(rtl)).toBe(true)
  expect(attrsOf(editor, 0)).toMatchObject({ bidi: true, align: 'left' })
  expect(attrsOf(editor, 1)).toMatchObject({ bidi: true, align: null })
  const ltr = executeOps(editor, [
    { op: 'setParagraphFormat', target: { blockIndexes: [0] }, direction: 'ltr' },
  ])
  expect(ltr.ok).toBe(true)
  expect(attrsOf(editor, 0)).toMatchObject({ bidi: false, align: 'right' })
  const bad = executeOps(editor, [
    { op: 'setParagraphFormat', target: { blockIndexes: [0] }, direction: 'up' },
  ])
  expect(bad.ok).toBe(false)
  editor.destroy()
})

it('setParagraphFormat sets exact and at-least line spacing, and a multiple clears the rule', () => {
  const editor = editorWith('<p>One</p><p>Two</p>')
  expect(
    executeOps(editor, [
      { op: 'setParagraphFormat', target: { blockIndexes: [0] }, lineExact: '18pt' },
      { op: 'setParagraphFormat', target: { blockIndexes: [1] }, lineAtLeast: 300 },
    ]).ok,
  ).toBe(true)
  expect(attrsOf(editor, 0)).toMatchObject({
    lineRule: 'exact',
    lineRawTwips: 360,
    lineSpacing: null,
  })
  expect(attrsOf(editor, 1)).toMatchObject({ lineRule: 'atLeast', lineRawTwips: 300 })
  expect(
    executeOps(editor, [
      { op: 'setParagraphFormat', target: { blockIndexes: [0] }, lineSpacing: 1.5 },
    ]).ok,
  ).toBe(true)
  expect(attrsOf(editor, 0)).toMatchObject({ lineRule: null, lineRawTwips: null, lineSpacing: 1.5 })
  for (const wrong of [
    { lineExact: '18pt', lineSpacing: 2 },
    { lineExact: '18pt', lineAtLeast: '12pt' },
    { lineExact: '0.5pt' },
    { lineAtLeast: 'tall' },
  ])
    expect(
      executeOps(editor, [{ op: 'setParagraphFormat', target: { blockIndexes: [1] }, ...wrong }])
        .ok,
    ).toBe(false)
  editor.destroy()
})

it('the guide gives the line heights setParagraphFormat accepts', () => {
  const signature = opSignatures().find((line) => line.includes('op: "setParagraphFormat"'))
  expect(signature).toContain(`lineAtLeast?: twips(${LINE_TWIPS_MIN}-${LINE_TWIPS_MAX})|"18pt"`)
})

it('setParagraphFormat sets the pagination flags and the outline level like the Paragraph dialog', () => {
  const editor = editorWith('<p>One</p><p>Two</p>')
  const done = executeOps(editor, [
    {
      op: 'setParagraphFormat',
      target: { blockIndexes: [0] },
      keepNext: true,
      keepLines: true,
      widowControl: false,
      suppressLineNumbers: true,
      outlineLevel: 2,
    },
  ])
  expect(done.ok, JSON.stringify(done)).toBe(true)
  const first = editor.state.doc.child(0)
  expect(first.type.name).toBe('docHeading')
  expect(first.attrs).toMatchObject({
    level: 2,
    outlineOnly: true,
    keepNext: true,
    keepLines: true,
    widowControl: false,
    suppressLineNumbers: true,
  })
  expect(
    executeOps(editor, [
      { op: 'setParagraphFormat', target: { blockIndexes: [0] }, outlineLevel: 0, keepNext: null },
    ]).ok,
  ).toBe(true)
  expect(editor.state.doc.child(0).type.name).toBe('docParagraph')
  expect(attrsOf(editor, 0).keepNext).toBe(null)
  for (const wrong of [{ outlineLevel: 10 }, { keepNext: 'yes' }])
    expect(
      executeOps(editor, [{ op: 'setParagraphFormat', target: { blockIndexes: [1] }, ...wrong }])
        .ok,
    ).toBe(false)
  editor.destroy()
})

it('setParagraphFormat counts paragraphs that only one of keepNext and the outline level changed', () => {
  // the first already keeps with next, the second is already an outline level 2 heading
  const editor = editorWith('<p>One</p><p>Two</p><p>Three</p>')
  executeOps(editor, [
    { op: 'setParagraphFormat', target: { blockIndexes: [0] }, keepNext: true },
    { op: 'setParagraphFormat', target: { blockIndexes: [1] }, outlineLevel: 2 },
  ])
  const done = executeOps(editor, [
    {
      op: 'setParagraphFormat',
      target: { blockIndexes: [0, 1, 2] },
      keepNext: true,
      outlineLevel: 2,
    },
  ])
  expect(done.ok, JSON.stringify(done)).toBe(true)
  if (done.ok) expect(done.results[0]).toMatchObject({ matched: 3, changed: 3 })
  editor.destroy()
})

it('setParagraphFormat with an outline level that changes nothing looks no paragraph up again', () => {
  // a lookup by position walks the document from its first child: one per paragraph is quadratic
  const count = 200
  const editor = editorWith('<p>Body</p>'.repeat(count))
  const nodeAt = vi.spyOn(Object.getPrototypeOf(editor.state.doc), 'nodeAt')
  const done = executeOps(editor, [
    {
      op: 'setParagraphFormat',
      target: { nodeType: 'docParagraph' },
      outlineLevel: 0,
      keepNext: null,
    },
  ])
  expect(done.ok, JSON.stringify(done)).toBe(true)
  if (done.ok) expect(done.results[0]).toMatchObject({ changed: 0 })
  expect(nodeAt.mock.calls.length).toBeLessThan(count)
  nodeAt.mockRestore()
  editor.destroy()
})
