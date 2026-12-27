// SPDX-License-Identifier: Apache-2.0
// List definitions through the shared agent on the real controller (docs/spec/docs-shared-agent.md,
// List numbering): the pending numbering travels in the run's store step, the live editor
// numbers the items at once, and Undo run takes definitions and markers back. The overlay
// loads on use, so the markers are awaited.
import { expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import type { JSONContent } from '@tiptap/core'
import { parseDocx } from '@gladoffice/docx-engine'
import { EMPTY_PENDING_NUMBERING } from '@gladoffice/docs-core/editor/pending-numbering'
import { fixture, value } from './helpers/agent-controller-fixture'

const item = (text: string, ilvl = 0, numId = '2'): JSONContent => ({
  type: 'docListItem',
  attrs: { kind: 'ordered', numId, ilvl },
  content: [{ type: 'text', text }],
})
const para = (text: string): JSONContent => ({
  type: 'docParagraph',
  content: [{ type: 'text', text }],
})
type Fixture = Awaited<ReturnType<typeof fixture>>
/** the list markers the live editor shows come to `expected` */
const shows = (f: Fixture, expected: string[]) =>
  vi.waitFor(() => {
    flushSync()
    const markers = [...f.controller.editor.view.dom.querySelectorAll('[data-marker]')].map((el) =>
      el.getAttribute('data-marker'),
    )
    expect(markers).toEqual(expected)
  })
/** the controller's pending numbering, as its store port reads it */
const pending = (f: Fixture) => f.stores.capture().pendingNumbering
const numIds = (f: Fixture) => {
  const out: unknown[] = []
  f.controller.editor.state.doc.forEach((node) => out.push(node.attrs.numId ?? null))
  return out
}

it('defineList makes a multilevel list the live editor numbers at once, and Undo run removes it', async () => {
  const f = await fixture([
    para('Intro'),
    item('One'),
    item('One a', 1),
    item('Two'),
    para('Plain'),
  ])
  await shows(f, ['1.', '1.', '2.'])
  const body = f.controller.editor.getJSON()
  await f.call('apply_ops', {
    ops: [
      {
        op: 'defineList',
        target: { blockIndexes: [1, 2, 3, 4] },
        levels: [{ format: 'upperRoman' }, { format: 'lowerLetter', text: '(%2)' }],
      },
    ],
  })
  // list items keep their level; the paragraph joins at the top level
  await shows(f, ['I.', '(a)', 'II.', 'III.'])
  const [made] = pending(f).newDefs
  expect(made).toMatchObject({ kind: 'ordered' })
  expect(made.levels).toHaveLength(9)
  expect(made.levels![2]).toMatchObject({
    numFmt: 'lowerLetter',
    lvlText: '(%3)',
    indentLeft: 2160,
  })
  expect(numIds(f)).toEqual([null, made.numId, made.numId, made.numId, made.numId])
  const saved = await parseDocx((await f.serialize()).bytes)
  expect(saved.numbering.get(made.numId)?.levels[0].numFmt).toBe('upperRoman')
  expect(await f.undo()).toBe('undone')
  expect(f.controller.editor.getJSON()).toEqual(body)
  expect(pending(f)).toEqual(EMPTY_PENDING_NUMBERING)
  await shows(f, ['1.', '1.', '2.'])
  expect(f.save).not.toHaveBeenCalled()
})

it('editListLevel rewrites a level of the list definition and the markers follow', async () => {
  const f = await fixture([item('One'), item('Two'), item('Deeper', 1)])
  await f.call('apply_ops', {
    ops: [
      {
        op: 'editListLevel',
        target: { blockIndexes: [1] },
        format: 'upperLetter',
        text: '%1)',
        indentLeft: '1in',
      },
      { op: 'editListLevel', target: { blockIndexes: [0] }, level: 1, start: 3 },
    ],
  })
  await shows(f, ['A)', 'B)', '3.'])
  const edits = pending(f).levelEdits
  expect(edits.map((e) => e.ilvl)).toEqual([0, 1])
  expect(edits[0].level).toMatchObject({ numFmt: 'upperLetter', lvlText: '%1)', indentLeft: 1440 })
  expect(await f.undo()).toBe('undone')
  await shows(f, ['1.', '2.', '1.'])
  expect(pending(f).levelEdits).toEqual([])
})

it('setNumberingValue restarts, continues and sets the value like the numbering dialog', async () => {
  const f = await fixture([item('One'), item('Two'), para('Break'), item('Three'), item('Four')])
  await shows(f, ['1.', '2.', '3.', '4.'])
  const at = (mode: string, extra: Record<string, unknown> = {}) =>
    f.call('apply_ops', {
      ops: [{ op: 'setNumberingValue', target: { blockIndexes: [3] }, mode, ...extra }],
    })
  await at('restart')
  await shows(f, ['1.', '2.', '1.', '2.'])
  await at('continue')
  await shows(f, ['1.', '2.', '3.', '4.'])
  expect(numIds(f)).toEqual(['2', '2', null, '2', '2'])
  await at('restart', { value: 5 })
  await shows(f, ['1.', '2.', '5.', '6.'])
  await at('continue', { value: 10 })
  await shows(f, ['1.', '2.', '10.', '11.'])
  const first = value(
    await f.adapter.surface.execute({
      runId: 'run',
      call: {
        id: 'first',
        name: 'apply_ops',
        input: {
          ops: [{ op: 'setNumberingValue', target: { blockIndexes: [0] }, mode: 'continue' }],
        },
      },
    }),
  )
  expect(first.isError).toBe(true)
  expect(first.output).toContain('no earlier list')
  expect(await f.undo()).toBe('undone')
  await shows(f, ['1.', '2.', '3.', '4.'])
  expect(pending(f)).toEqual(EMPTY_PENDING_NUMBERING)
})

it('a rewrite, split and join keep the list counting from five through Save As', async () => {
  const f = await fixture([
    item('First'),
    item('Middle'),
    item('Last'),
    para('Break'),
    item('More'),
  ])
  await f.call('apply_ops', {
    ops: [{ op: 'setNumberingValue', target: { blockIndexes: [0] }, mode: 'restart', value: 5 }],
  })
  const replace = async (endBlockIndex: number, inner: string) => {
    await f.call('replace_blocks', { startBlockIndex: 1, endBlockIndex, html: `<ol>${inner}</ol>` })
  }
  await replace(1, '<li>Changed</li>')
  await shows(f, ['5.', '6.', '7.', '8.'])
  expect(f.controller.editor.state.doc.child(1).textContent).toBe('Changed')
  await replace(2, '<li>Joined</li>')
  await shows(f, ['5.', '6.', '7.'])
  await replace(1, '<li>A</li><li>B</li>')
  await shows(f, ['5.', '6.', '7.', '8.'])
  const { encodeDocsAs } = await import('../src/web/save-as')
  const editor = f.controller.editor
  const input = {
    title: 'List',
    document: () => editor.getJSON(),
    numbering: () => editor.storage.listNumbering,
  }
  const save = async (format: 'md' | 'html') =>
    new TextDecoder().decode((await encodeDocsAs(format, input)).bytes)
  expect(await save('md')).toContain('5. First\n6. A\n7. B\n\nBreak\n\n8. More')
  expect(await save('html')).toMatch(/<ol start="5">.*<ol start="8">/s)
})
