// SPDX-License-Identifier: Apache-2.0
// What a transaction changed, in its last document (docs/spec/docs-navigation-ui.md, Replace All).
import { Schema } from '@tiptap/pm/model'
import { EditorState } from '@tiptap/pm/state'
import { StepMap } from '@tiptap/pm/transform'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { changedRanges } from '../src/editor/carried-ranges'

const schema = new Schema({
  nodes: { doc: { content: 'p+' }, p: { content: 'text*' }, text: {} },
  marks: { strong: {} },
})
const stateOf = (...texts: string[]) =>
  EditorState.create({
    doc: schema.node(
      'doc',
      null,
      texts.map((text) => schema.node('p', null, schema.text(text))),
    ),
  })
afterEach(() => vi.restoreAllMocks())

describe('changedRanges', () => {
  it.each(['last', 'first'])('Replace All with the %s hit first maps no position', (order) => {
    const text = 'a fox and '
    const state = stateOf(text.repeat(500))
    const hits = Array.from({ length: 500 }, (_, i) => i * text.length + 3)
    const { tr } = state
    if (order === 'last') for (const at of hits.reverse()) tr.insertText('wolf', at, at + 3)
    else hits.forEach((at, i) => tr.insertText('wolf', at + i, at + i + 3))
    const map = vi.spyOn(StepMap.prototype, 'map')
    const ranges = changedRanges([tr])!
    expect(map).not.toHaveBeenCalled()
    expect(ranges).toHaveLength(500)
    for (const { from, to } of ranges) expect(tr.doc.textBetween(from, to)).toBe('wolf')
  })

  it('new text is found after edits before, behind, inside and across it, in later transactions too', () => {
    // an upper-case letter is new; the ranges must hold every one, whatever came after it
    let seed = 7
    const upTo = (n: number) => (seed = (seed * 48271) % 2147483647) % n
    for (let run = 0; run < 200; run++) {
      let state = stateOf('one two three', 'four five six')
      const trs = [0, 1].map(() => {
        const { tr } = state
        for (let i = 0; i < 6; i++) {
          const block = tr.doc.childBefore(tr.doc.content.size)
          const start = upTo(2) ? 1 : block.offset + 1
          const size = tr.doc.resolve(start).parent.content.size
          const from = start + upTo(size + 1)
          const to = Math.min(start + size, from + upTo(4))
          tr.insertText('XYZ'.slice(0, 1 + upTo(3)), from, to)
        }
        state = state.apply(tr)
        return tr
      })
      const ranges = changedRanges(trs)!
      state.doc.descendants((node, pos) => {
        for (const { index } of node.text?.matchAll(/[XYZ]/g) ?? [])
          expect(ranges.some(({ from, to }) => from <= pos + index && to > pos + index)).toBe(true)
      })
    }
  })

  it('a mark counts, and a step that says no place makes all of it unknown', () => {
    const state = stateOf('one two')
    const tr = state.tr.addMark(5, 8, schema.marks.strong!.create()).insertText('zero ', 1)
    expect(changedRanges([tr])).toEqual([
      { from: 10, to: 13 },
      { from: 1, to: 6 },
    ])
    expect(changedRanges([state.tr.setDocAttribute('x', 1)])).toBeNull()
  })
})
