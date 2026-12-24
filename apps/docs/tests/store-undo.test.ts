// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Changes outside the body text are undo steps, in order with typing
// (docs/spec/docs-design-layout-ui.md, Undo outside the body).
import { expect, it } from 'vitest'
import { flushSync } from 'svelte'
import { undoDepth } from '@tiptap/pm/history'
import { parseDocx, readSections } from '@gladoffice/docx-engine'
import { fixture } from './helpers/agent-controller-fixture'

type Fixture = Awaited<ReturnType<typeof fixture>>
const undo = (c: Fixture['controller']) => {
  expect(c.editor.commands.undo()).toBe(true)
  flushSync()
}

it('Undo of a section break gives the section after it its own start back, in one step', async () => {
  const { controller: c, serialize } = await fixture('09-sections-orientation.docx')
  const starts = async () =>
    readSections(await parseDocx((await serialize()).bytes)).map((s) => s.startType)
  const before = await starts()
  c.editor.commands.setTextSelection(c.editor.state.doc.content.size - 2)
  flushSync()
  const { doc } = c.editor.state
  const depth = undoDepth(c.editor.state)
  c.ribbonActions.onInsertSectionBreak('continuous')
  flushSync()
  expect(undoDepth(c.editor.state)).toBe(depth + 1)
  expect((await starts()).at(-1)).toBe('continuous')
  undo(c)
  expect(c.editor.state.doc.eq(doc)).toBe(true)
  expect(await starts()).toEqual(before)
})
