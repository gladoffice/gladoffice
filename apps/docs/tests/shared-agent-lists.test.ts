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
import { pasteCode } from '../src/renderer/paste-queue'
import { rejectAllRevisions } from '@gladoffice/docs-core/editor/revisions'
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
  const { encodeDocsAs } = await import('../src/web/save-encode')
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

/** the restart each list item is saved with, or its list's lack of one, in document order */
const savedStarts = async (f: Fixture) => {
  const saved = await parseDocx((await f.serialize()).bytes)
  const seen = new Set<string>()
  return saved.blocks.flatMap(({ list }) => {
    if (!list || seen.has(list.numId)) return []
    seen.add(list.numId)
    return [saved.numbering.get(list.numId)?.startOverrides]
  })
}

it('a list written with its start keeps 5, 6, 7 through a rewrite, a split and a join', async () => {
  const f = await fixture([para('Intro')])
  await f.call('insert_content', {
    afterBlockIndex: 0,
    html: '<ol start="5"><li>First</li><li>Middle</li><li>Last</li></ol>',
  })
  await shows(f, ['5.', '6.', '7.'])
  const [, list] = numIds(f)
  const replace = async (startBlockIndex: number, endBlockIndex: number, html: string) => {
    await f.call('replace_blocks', { startBlockIndex, endBlockIndex, html })
    expect(new Set(numIds(f).slice(1))).toEqual(new Set([list]))
  }
  await replace(2, 2, '<ol><li>Changed</li></ol>')
  await shows(f, ['5.', '6.', '7.'])
  // as the list reads from that item on
  await replace(2, 2, '<ol start="6"><li>A</li><li>B</li></ol>')
  await shows(f, ['5.', '6.', '7.', '8.'])
  await replace(1, 2, '<ol start="5"><li>Joined</li></ol>')
  await shows(f, ['5.', '6.', '7.'])
  expect(await savedStarts(f)).toEqual([{ 0: 5 }])
  expect(await f.undo()).toBe('undone')
  expect(f.controller.editor.getText()).toBe('Intro')
  expect(pending(f)).toEqual(EMPTY_PENDING_NUMBERING)
})

it('the number an item has anyway makes no restart, another one does', async () => {
  const f = await fixture([item('One'), item('Two'), para('Break'), item('Three'), item('Four')])
  const rewrite = (html: string) =>
    f.call('replace_blocks', { startBlockIndex: 3, endBlockIndex: 3, html })
  await rewrite('<ol start="3"><li>Three again</li></ol>')
  await shows(f, ['1.', '2.', '3.', '4.'])
  expect(pending(f)).toEqual(EMPTY_PENDING_NUMBERING)
  await rewrite('<ol><li value="7">Seven</li></ol>')
  await shows(f, ['1.', '2.', '7.', '8.'])
  expect(pending(f).restartNums).toHaveLength(1)
  // the items after it go on in the same list
  expect(numIds(f)[4]).toBe(numIds(f)[3])
})

it('a nested list keeps its own start', async () => {
  const f = await fixture([para('Intro')])
  await f.call('insert_content', {
    afterBlockIndex: 0,
    html: '<ol start="5"><li>A<ol start="3"><li>A c</li></ol></li><li>B<ol><li>B a</li></ol></li></ol>',
  })
  await shows(f, ['5.', '3.', '6.', '1.'])
})

const paste = async (f: Fixture, html: string) => {
  await pasteCode.load()
  const event = Object.assign(new Event('paste', { bubbles: true, cancelable: true }), {
    clipboardData: { getData: (type: string) => (type === 'text/html' ? html : ''), items: [] },
  })
  f.controller.editor.view.dom.dispatchEvent(event)
  flushSync()
}

it('a pasted list keeps its start and item values, also pasted into text', async () => {
  const html = '<ol start="5"><li>Five</li><li>Six</li><li value="9">Nine</li><li>Ten</li></ol>'
  const f = await fixture([{ type: 'docParagraph' }])
  await paste(f, html)
  await shows(f, ['5.', '6.', '9.', '10.'])
  expect(await savedStarts(f)).toEqual([{ 0: 5 }, { 0: 9 }])
  f.controller.editor.commands.undo()
  flushSync()
  expect(f.controller.editor.getText()).toBe('')
  expect(pending(f)).toEqual(EMPTY_PENDING_NUMBERING)
  f.controller.editor.commands.redo()
  flushSync()
  await shows(f, ['5.', '6.', '9.', '10.'])

  // the first item joins the paragraph it is pasted into, the others keep their numbers
  const text = await fixture([para('Text ')])
  text.controller.editor.commands.setTextSelection(6)
  await paste(text, html)
  await shows(text, ['6.', '9.', '10.'])
})

it('Reject All after a tracked paste with a start gives the list around it back', async () => {
  const f = await fixture([item('One'), { type: 'docParagraph' }, item('Two')])
  const { editor } = f.controller
  Object.assign(editor.storage.trackChanges, { enabled: true, author: 'A' })
  editor.commands.setTextSelection(6)
  await paste(f, '<ol start="5"><li>Five</li></ol>')
  await shows(f, ['1.', '5.', '6.'])
  rejectAllRevisions(editor)
  await shows(f, ['1.', '2.'])
  expect(numIds(f).filter(Boolean)).toEqual(['2', '2'])
})

it('a pasted list that starts at 1 goes on with the list around it, as before', async () => {
  const f = await fixture([item('One'), { type: 'docParagraph' }, item('Two')])
  f.controller.editor.commands.setTextSelection(6)
  await paste(f, '<ol start="1"><li>Word writes the 1 on every list</li></ol>')
  await shows(f, ['1.', '2.', '3.'])
  expect(pending(f)).toEqual(EMPTY_PENDING_NUMBERING)
})
