// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Changes outside the body text are undo steps, in order with typing
// (docs/spec/docs-design-layout-ui.md, Undo outside the body).
import { expect, it } from 'vitest'
import { flushSync } from 'svelte'
import { undoDepth } from '@tiptap/pm/history'
import { parseDocx, readSections } from '@gladoffice/docx-engine'
import {
  DocsStoreStep,
  storesChanged,
  type DocsStoreSnapshot,
} from '../src/renderer/ai/document-stores'
import { fixture } from './helpers/agent-controller-fixture'

type Fixture = Awaited<ReturnType<typeof fixture>>
const undo = (c: Fixture['controller']) => {
  expect(c.editor.commands.undo()).toBe(true)
  flushSync()
}

const put = (c: Fixture['controller'], some: Partial<DocsStoreSnapshot>) =>
  c.agentStores.install({ ...c.agentStores.capture(), ...some })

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

/** each: what is there before, the action, the state it changes */
const ACTIONS: [string, (c: Fixture['controller']) => void, (c: Fixture['controller']) => void][] =
  [
    [
      'Remove Header',
      (c) => c.commitHfAt(0, 'header', 'default', { text: 'Confidential' }),
      (c) => c.ribbonActions.onHfAction({ type: 'remove', kind: 'header' }),
    ],
    [
      'Remove Page Numbers',
      (c) => {
        c.ribbonActions.onHfAction({ type: 'pageNumber', kind: 'header', align: 'center' })
        c.ribbonActions.onHfAction({ type: 'pageNumber', kind: 'footer', align: 'center' })
      },
      (c) => c.ribbonActions.onHfAction({ type: 'removePageNumbers' }),
    ],
    [
      'the header distance',
      () => {},
      (c) => c.ribbonActions.onHfAction({ type: 'distance', kind: 'header', twips: 1000 }),
    ],
    [
      'Different First Page',
      () => {},
      (c) => c.ribbonActions.onHfAction({ type: 'titlePg', on: true }),
    ],
    [
      'Different Odd & Even Pages',
      () => {},
      (c) => c.ribbonActions.onHfAction({ type: 'evenOddHf', on: true }),
    ],
    [
      'Clear All ink',
      (c) => c.addInk({ id: 'i1', anchorIndex: 0 }),
      (c) => c.ribbonActions.onInkClearAll(),
    ],
    [
      'Resolve comment',
      (c) => put(c, { comments: [{ id: '1', author: 'A', text: 'Why?' }] }),
      (c) => c.resolveComment('1', true),
    ],
    [
      'an edited comment',
      (c) => put(c, { comments: [{ id: '1', author: 'A', text: 'Why?' }] }),
      (c) => c.editComment('1', 'Because'),
    ],
    [
      'an edited footnote',
      (c) => {
        put(c, { footnotes: [{ id: '1', text: 'Old' }] })
        c.setNotePrompt({ kind: 'footnote', id: '1' })
      },
      (c) => c.submitNote('New'),
    ],
    [
      'a modified style',
      () => {},
      (c) => c.upsertStyleDef({ styleId: 'Heading1', rPr: { color: 'FF0000' } }),
    ],
  ]

it.each(ACTIONS)(
  'Undo of %s takes back only that, one step after what was typed',
  async (_name, before, act) => {
    const { controller: c } = await fixture()
    before(c)
    flushSync()
    c.editor.commands.insertContentAt(1, 'LAST TYPED ')
    flushSync()
    const stores = c.agentStores.capture()
    const depth = undoDepth(c.editor.state)
    act(c)
    flushSync()
    expect(storesChanged({ before: stores, after: c.agentStores.capture() })).toBe(true)
    expect(undoDepth(c.editor.state)).toBe(depth + 1)
    undo(c)
    expect(c.editor.state.doc.textContent).toContain('LAST TYPED')
    expect(storesChanged({ before: stores, after: c.agentStores.capture() })).toBe(false)
  },
)

it('an ink step keeps the stroke it changed, not the document around it', async () => {
  const { controller: c } = await fixture()
  const steps: DocsStoreStep[] = []
  c.editor.on('transaction', ({ transaction }) => {
    for (const step of transaction.steps) if (step instanceof DocsStoreStep) steps.push(step)
  })
  const stroke = (id: string) => ({
    id,
    anchorIndex: 0,
    stroke: {
      tool: 'pen' as const,
      color: '000000',
      width: 2,
      points: Array.from({ length: 100 }, (_, x) => ({ x, y: x })),
    },
  })
  const ids = () => c.agentStores.capture().inkAnnotations.map(({ id }) => id)
  for (const id of ['a', 'b', 'c', 'd']) {
    c.addInk(stroke(id))
    flushSync()
  }
  const { before, after } = steps.at(-1)!.patch
  expect(Object.keys(after)).toEqual(['inkAnnotations'])
  expect(before.inkAnnotations).toEqual([{ id: 'a' }, { id: 'b' }, { id: 'c' }])
  expect(after.inkAnnotations).toEqual([{ id: 'a' }, { id: 'b' }, { id: 'c' }, stroke('d')])
  // an erased stroke comes back whole and between the ones it lay between
  c.removeInks(['b'])
  flushSync()
  expect(ids()).toEqual(['a', 'c', 'd'])
  undo(c)
  expect(c.agentStores.capture().inkAnnotations).toEqual(['a', 'b', 'c', 'd'].map(stroke))
  for (let i = 0; i < 4; i++) undo(c)
  expect(ids()).toEqual([])
  expect(c.agentStores.capture().inksDirty).toBe(false)
  for (let i = 0; i < 5; i++) c.editor.commands.redo()
  flushSync()
  expect(ids()).toEqual(['a', 'c', 'd'])
})
