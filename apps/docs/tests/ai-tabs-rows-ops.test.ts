// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import type { Editor, JSONContent } from '@tiptap/core'
import { fixture, paragraph, table } from './helpers/agent-ops-fixture'

/**
 * List levels, tab stops and row heights through the shared agent surface
 * (docs/spec/docs-shared-agent.md, Editor commands as tools): the same attrs the
 * ribbon, the ruler and Table Properties write, and Undo run restores them.
 */
const item = (text: string, ilvl = 0): JSONContent => ({
  type: 'docListItem',
  attrs: { kind: 'ordered', numId: '1', ilvl },
  content: [{ type: 'text', text }],
})
const stopsOf = (editor: Editor, index: number) =>
  JSON.parse(String(editor.state.doc.child(index).attrs.tabStops ?? '[]')) as unknown[]

describe('list levels', () => {
  it('setListLevel moves list items to a level like Change List Level, and Undo run restores', async () => {
    const f = fixture([item('One'), item('Two'), paragraph('Body')])
    const before = f.editor.getJSON()
    const result = await f.ops([{ op: 'setListLevel', target: { blockIndexes: [1, 2] }, level: 2 }])
    expect(result.isError, result.output).toBeUndefined()
    expect(f.editor.state.doc.child(0).attrs.ilvl).toBe(0)
    expect(f.editor.state.doc.child(1).attrs.ilvl).toBe(2)
    // a body paragraph is not a list item and stays one
    expect(f.editor.state.doc.child(2).type.name).toBe('docParagraph')
    for (const level of [9, -1, 1.5])
      expect(
        (await f.ops([{ op: 'setListLevel', target: { blockIndexes: [0] }, level }])).isError,
      ).toBe(true)
    expect(await f.undo()).toBe('undone')
    expect(f.editor.getJSON()).toEqual(before)
  })

  it('list definitions are not offered without the store access', async () => {
    const f = fixture([item('One')])
    const result = await f.ops([
      { op: 'setNumberingValue', target: { blockIndexes: [0] }, mode: 'restart', value: 3 },
    ])
    expect(result.isError).toBe(true)
    expect(result.output).toContain('list definitions are not available here')
  })
})

describe('tab stops', () => {
  it('setTabStops sets, changes and removes tab stops like the Tabs dialog, and Undo run restores', async () => {
    const f = fixture([paragraph('Name\tPrice'), paragraph('Other')])
    const before = f.editor.getJSON()
    const target = { blockIndexes: [0] }
    const set = await f.ops([
      {
        op: 'setTabStops',
        target,
        set: [{ position: '2cm' }, { position: 9000, alignment: 'right', leader: 'dot' }],
      },
    ])
    expect(set.isError, set.output).toBeUndefined()
    expect(stopsOf(f.editor, 0)).toEqual([
      { pos: 1134, val: 'left' },
      { pos: 9000, val: 'right', leader: 'dot' },
    ])
    expect(f.editor.state.doc.child(1).attrs.tabStops).toBeNull()
    // the stop at the same position changes, its leader kept; within half a point is the same stop
    await f.ops([{ op: 'setTabStops', target, set: [{ position: 9005, alignment: 'decimal' }] }])
    expect(stopsOf(f.editor, 0)).toEqual([
      { pos: 1134, val: 'left' },
      { pos: 9000, val: 'decimal', leader: 'dot' },
    ])
    await f.ops([
      { op: 'setTabStops', target, remove: ['2cm'], set: [{ position: 9000, leader: 'none' }] },
    ])
    expect(stopsOf(f.editor, 0)).toEqual([{ pos: 9000, val: 'decimal' }])
    await f.ops([{ op: 'setTabStops', target, clearAll: true }])
    expect(f.editor.state.doc.child(0).attrs.tabStops).toBeNull()
    for (const bad of [
      {},
      { set: [{ position: 'wide' }] },
      { set: [{ position: 720, alignment: 'middle' }] },
      { set: [{ position: 720, leader: 'stars' }] },
      { remove: [] },
      { clearAll: false },
    ])
      expect((await f.ops([{ op: 'setTabStops', target, ...bad }])).isError).toBe(true)
    expect(await f.undo()).toBe('undone')
    expect(f.editor.getJSON()).toEqual(before)
  })

  it('setTabStops writes a removed style stop as a clear and names the stops when nothing is at a position', async () => {
    const styleStop = { pos: 709, val: 'left', inherited: true }
    const f = fixture([
      paragraph('Inherited', {
        tabStops: JSON.stringify([styleStop, { pos: 4000, val: 'center' }]),
      }),
    ])
    const missing = await f.ops([
      { op: 'setTabStops', target: { blockIndexes: [0] }, remove: [2000] },
    ])
    expect(missing.isError).toBe(true)
    expect(missing.output).toContain('no tab stop at 2000 twips')
    expect(missing.output).toContain('709 twips left, 4000 twips center')
    await f.ops([{ op: 'setTabStops', target: { blockIndexes: [0] }, remove: [709] }])
    // the ruler's rule: a style stop the paragraph drops becomes a clear
    expect(stopsOf(f.editor, 0)).toEqual([
      { pos: 709, val: 'clear' },
      { pos: 4000, val: 'center' },
    ])
  })
})

it('the ops guide shows the list, tab-stop and row-height recipes', async () => {
  // they load on use, and the guide tool loads them before it answers
  const f = fixture([paragraph('Body')])
  const OPS_GUIDE = (await f.call('guide', { topic: 'ops' })).output
  for (const op of [
    'setListLevel',
    'defineList',
    'editListLevel',
    'setNumberingValue',
    'setTabStops',
    'setTableRowHeight',
  ])
    expect(OPS_GUIDE).toContain(`{ op: "${op}"`)
  // a recipe for each kind
  expect(OPS_GUIDE).toContain('"op":"defineList"')
  expect(OPS_GUIDE).toContain('levels are 0-based (0 = top level)')
  expect(OPS_GUIDE).toContain('"op":"setTabStops"')
  expect(OPS_GUIDE).toContain('{"mode":"restart","value":5}')
  expect(OPS_GUIDE).toContain('"leader":"dot"')
  expect(OPS_GUIDE).toContain('"op":"setTableRowHeight"')
})

describe('row height', () => {
  const grid = () =>
    table([
      ['Name', 'Qty'],
      ['Apple', '1'],
      ['Pear', '3'],
    ])
  const rows = (editor: Editor) => {
    const out: unknown[] = []
    editor.state.doc
      .child(0)
      .forEach((row) => out.push([row.attrs.heightTwips, row.attrs.heightRule]))
    return out
  }

  it('setTableRowHeight sets and clears row heights like Table Properties, and Undo run restores', async () => {
    const f = fixture([grid()])
    const before = f.editor.getJSON()
    const target = { nodeType: 'table' }
    const result = await f.ops([
      { op: 'setTableRowHeight', target, rows: { from: 1, to: 2 }, height: '1cm', rule: 'exact' },
    ])
    expect(result.isError, result.output).toBeUndefined()
    expect(rows(f.editor)).toEqual([
      [null, null],
      [567, 'exact'],
      [567, 'exact'],
    ])
    await f.ops([{ op: 'setTableRowHeight', target, height: 400 }])
    expect(rows(f.editor)).toEqual([
      [400, 'atLeast'],
      [400, 'atLeast'],
      [400, 'atLeast'],
    ])
    await f.ops([{ op: 'setTableRowHeight', target, rows: { from: 0, to: 0 }, height: null }])
    expect(rows(f.editor)[0]).toEqual([null, null])
    for (const bad of [
      { height: 0 },
      { height: '2 parsecs' },
      { height: 400, rule: 'auto' },
      { height: 400, rows: { from: 2, to: 1 } },
      { height: 400, rows: { from: 0, to: 3 } },
      {},
    ])
      expect((await f.ops([{ op: 'setTableRowHeight', target, ...bad }])).isError).toBe(true)
    expect(await f.undo()).toBe('undone')
    expect(f.editor.getJSON()).toEqual(before)
  })
})
