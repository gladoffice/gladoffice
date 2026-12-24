// SPDX-License-Identifier: Apache-2.0
// A block index stays with its block (docs/spec/docs-shared-agent.md, Block numbers).
import { describe, expect, it } from 'vitest'
import { flushSync } from 'svelte'
import type { JSONContent } from '@tiptap/core'
import { Fragment, Slice } from '@tiptap/pm/model'
import { joinBackward } from '@tiptap/pm/commands'
import { closeHistory } from '@tiptap/pm/history'
import { TextSelection } from '@tiptap/pm/state'
import { blockAt, blockNumber } from '@gladoffice/docs-core/ai/block-numbers'
import { isTrackedDeleted } from '@gladoffice/docs-core/ai/doc-utils'
import { collectRevisions } from '@gladoffice/docs-core/editor/revisions'
import type { DocsAgentOptions } from '../src/renderer/ai/agent-surface'
import { fixture, value } from './helpers/agent-controller-fixture'

const paragraph = (text: string): JSONContent => ({
  type: 'docParagraph',
  content: [{ type: 'text', text }],
})
const WORDS = ['Alpha', 'Beta', 'Gamma', 'Delta', 'Eps']
async function numbered(
  options: Partial<DocsAgentOptions> = {},
  content: JSONContent[] | string = WORDS.map(paragraph),
) {
  const f = await fixture(content, options)
  const { editor } = f.controller
  value(await f.adapter.surface.inspect({}))
  const doc = () => editor.state.doc
  const list = () => doc().children.map((node, i) => `${blockNumber(doc(), i)}:${node.textContent}`)
  const start = (index: number) => doc().resolve(0).posAtIndex(index)
  const op = (given: Record<string, unknown>) => f.call('apply_ops', { ops: [given] })
  return { ...f, editor, doc, list, start, op }
}
const move = (from: number, after: number) => ({
  op: 'moveBlocks',
  blockIndexes: [from],
  afterBlockIndex: after,
})
const track = () => ({ author: 'AI' })

describe('a block keeps its number', () => {
  it('while the user types, adds, joins and moves blocks', async () => {
    const f = await numbered()
    f.editor.commands.insertContentAt(0, paragraph('Typed'))
    f.editor.commands.insertContentAt(f.start(2) + 1, 'x')
    expect(f.list()).toEqual(['5:Typed', '0:Alpha', '1:xBeta', '2:Gamma', '3:Delta', '4:Eps'])
    // dragged, as the browser does it: out and in again in one step
    const { tr } = f.editor.state
    const alpha = f.doc().child(1)
    tr.delete(f.start(1), f.start(2))
    f.editor.view.dispatch(tr.insert(tr.doc.content.size, alpha))
    // the last word of Gamma goes with the paragraph mark: Delta's words stand in its place
    f.editor.commands.setTextSelection({ from: f.start(2) + 1, to: f.start(3) + 1 })
    f.editor.commands.deleteSelection()
    expect(f.list()).toEqual(['5:Typed', '1:xBeta', '3:Delta', '4:Eps', '0:Alpha'])
  })

  it('when blocks are pasted at its start', async () => {
    const f = await numbered()
    const pasted = Fragment.from(
      ['One', 'Two '].map((text) => f.editor.schema.nodeFromJSON(paragraph(text))),
    )
    f.editor.commands.setTextSelection(f.start(1) + 1)
    f.editor.view.dispatch(f.editor.state.tr.replaceSelection(new Slice(pasted, 1, 1)))
    expect(f.list().slice(0, 4)).toEqual(['0:Alpha', '5:One', '1:Two Beta', '2:Gamma'])
  })

  it('when a move is undone and redone', async () => {
    const f = await numbered()
    await f.op(move(0, 3))
    const moved = ['1:Beta', '2:Gamma', '3:Delta', '0:Alpha', '4:Eps']
    expect(f.list()).toEqual(moved)
    f.editor.commands.undo()
    expect(f.list()).toEqual(WORDS.map((word, i) => `${i}:${word}`))
    f.editor.commands.redo()
    expect(f.list()).toEqual(moved)
  })

  it('and a deleted one has it again after Undo', async () => {
    const f = await numbered()
    await f.op({ op: 'deleteBlocks', target: { blockIndexes: [1] } })
    const gone = await f.adapter.surface.execute({
      runId: 'run',
      call: { id: 'gone', name: 'insert_content', input: { afterBlockIndex: 1, html: '<p>x</p>' } },
    })
    expect(value(gone)).toMatchObject({ isError: true, mutated: false })
    expect(value(gone).output).toContain('Block 1 is no longer in the document')
    f.editor.commands.undo()
    expect(f.list()[1]).toBe('1:Beta')
  })

  it('and the ops of one batch and the calls of one turn never shift it', async () => {
    const f = await numbered()
    const replace = (index: number, html: string) =>
      f.call('replace_blocks', { startBlockIndex: index, endBlockIndex: index, html })
    const [first] = await Promise.all([
      replace(0, '<p>A1</p><p>A2</p>'),
      replace(2, '<p>New Gamma</p>'),
    ])
    expect(first!.output).toContain('New block indexes, in order: 5.')
    const ops = [
      { op: 'deleteBlocks', target: { blockIndexes: [1] } },
      move(3, -1),
      { op: 'setParagraphFormat', target: { blockIndexes: [4] }, align: 'center' },
    ]
    await f.call('apply_ops', { ops })
    expect(f.list()).toEqual(['3:Delta', '0:A1', '5:A2', '2:New Gamma', '4:Eps'])
    expect(
      f
        .doc()
        .children.map((node) => node.attrs.align ?? '')
        .join(),
    ).toBe(',,,,center')
  })
})

it('an index written as text is the number too, not a place', async () => {
  const f = await numbered()
  await f.op(move(0, 3))
  // refused if it meant the first paragraph, now Beta
  await f.call('add_comment', { blockIndex: '0', text: 'Alpha', comment: 'Here' })
})

it('a moved paragraph without words keeps its number', async () => {
  const f = await numbered({}, [...WORDS.map(paragraph), { type: 'docParagraph' }])
  await f.op(move(5, 1))
  expect(f.list().slice(1, 4)).toEqual(['1:Beta', '5:', '2:Gamma'])
})

it('a range whose blocks were moved apart is not replaced', async () => {
  const f = await numbered()
  await f.op(move(3, 4))
  const before = f.doc()
  const input = { startBlockIndex: 1, endBlockIndex: 3, html: '<p>One</p>' }
  const call = { id: 'torn', name: 'replace_blocks', input }
  const reply = value(await f.adapter.surface.execute({ runId: 'run', call }))
  expect(reply).toMatchObject({ isError: true, output: expect.stringContaining('side by side') })
  expect(f.doc()).toBe(before)
})

it('a section keeps its number when a section break is added before it', async () => {
  const f = await numbered({}, '09-sections-orientation.docx')
  const lines = async () =>
    (await f.call('get_document_context', {})).output.match(/(?<=^- )section \d+/gm)
  expect((await lines())!.slice(0, 2)).toEqual(['section 0', 'section 1'])
  const count = f.controller.sections.length
  const [, set] = await Promise.all([
    f.call('insert_section_break', { afterBlockIndex: 0, type: 'nextPage' }),
    f.call('set_page_setup', { section: 1, margins: { top: '5cm' } }),
  ])
  expect(set!.output).toMatch(/section 1 \(.*margins top 5cm/)
  await f.call('set_header_footer', { kind: 'header', section: 1, text: 'Second' })
  const changed = f.controller.sections.map(({ settings }) => settings.marginTop === 2835)
  expect(changed.indexOf(true)).toBe(2)
  expect(changed.filter(Boolean)).toHaveLength(1)
  expect((await lines())!.slice(0, 3)).toEqual([`section ${count}`, 'section 0', 'section 1'])
  const find = { op: 'findReplace', find: 'Second', replace: 'Third' }
  expect((await f.op(find)).output).toContain('header of section 1')
})

it('the answer of setCoverPage gives the numbers its blocks have', async () => {
  const f = await numbered()
  const { output } = await f.op({ op: 'setCoverPage', preset: 'classic' })
  expect(output).toContain('the "classic" cover is blocks 5-10 (5 cover paragraphs')
  expect(f.list().slice(5, 8)).toEqual(['10:', '0:Alpha', '1:Beta'])
})

it('a tracked move marks only the moved block, and its number goes with it', async () => {
  const f = await numbered({ getTrack: track })
  await f.op(move(0, 1))
  // one deletion and one insertion
  expect(collectRevisions(f.doc())).toHaveLength(2)
  expect(f.list()).toHaveLength(6)
  const [first, second] = f.doc().children.filter((node) => node.textContent === 'Alpha')
  expect([first!, second!].map(isTrackedDeleted)).toEqual([true, false])
  expect(f.doc().child(blockAt(f.doc(), 0))).toBe(second)
  expect(f.list().filter((block) => /^[1-4]:/.test(block))).toEqual([
    '1:Beta',
    '2:Gamma',
    '3:Delta',
    '4:Eps',
  ])
  await f.call('accept_changes', { all: true })
  expect(f.list()).toEqual(['1:Beta', '0:Alpha', '2:Gamma', '3:Delta', '4:Eps'])
})

it('a tracked change keeps its id while others are accepted, a changed one is refused', async () => {
  const marks = [{ type: 'ins', attrs: { author: 'Carol', date: '' } }]
  const content = ['First', 'Second', 'Third', 'Fourth'].map((text) => ({
    type: 'docParagraph',
    content: [{ type: 'text', text, marks }],
  }))
  const f = await numbered({}, content)
  await f.call('read_revisions', {})
  // the user accepts the first and writes in the last
  f.editor.view.dispatch(f.editor.state.tr.removeMark(0, 7, f.editor.schema.marks.ins))
  f.editor.commands.insertContentAt(f.doc().content.size - 3, 'x')
  await f.adapter.surface.inspect({})
  // two calls of one turn
  await Promise.all([
    f.call('reject_changes', { ids: ['r2'] }),
    f.call('accept_changes', { ids: ['r3'] }),
  ])
  // the rejected text goes; whether its paragraph stays is its mark's own change
  const texts = f.doc().children.flatMap((node) => node.textContent || [])
  expect(texts).toEqual(['First', 'Third', 'Fourxth'])
  for (const id of ['r1', 'r4']) {
    const call = { id, name: 'reject_changes', input: { ids: [id] } }
    const refused = value(await f.adapter.surface.execute({ runId: 'run', call }))
    expect(refused).toMatchObject({ isError: true, mutated: false })
    expect(refused.output).toContain('call read_revisions')
  }
  expect((await f.call('read_revisions', {})).output).not.toMatch(/- r[1-4] /)
})

it('find_text, setLink and add_comment count the same matches, without tracked deletions', async () => {
  const text = (value: string, mark?: string) => ({
    type: 'text',
    text: value,
    ...(mark ? { marks: [{ type: mark, attrs: { author: 'Carol', date: '' } }] } : {}),
  })
  const content = [text('cost ', 'del'), text('cost of the co'), text('st', 'ins')]
  const f = await numbered({}, [{ type: 'docParagraph', content }])
  const { output } = await f.call('find_text', { query: 'cost' })
  expect(output.match(/offset .*?:/g)).toEqual([
    'offset 0, tracked deletion:',
    'offset 5, occurrence 1:',
    'offset 17, occurrence 2:',
  ])
  const match = { text: 'cost', occurrence: 2 }
  const target = { blockIndexes: [0] }
  await f.op({ op: 'setLink', url: 'https://example.com', ...match, target })
  await f.call('add_comment', { blockIndex: 0, ...match, comment: 'Here' })
  const marked = (name: string) =>
    f
      .doc()
      .child(0)
      .children.filter((node) => node.marks.some(({ type }) => type.name === name))
      .map((node) => node.text)
  expect(marked('link')).toEqual(['co', 'st'])
  expect(marked('comment')).toEqual(['co', 'st'])
})

// Every word is unique, so a wrong place shows: a printed number leads to a block that still has
// a word it was printed with, or is gone.
it.each([1, 2, 3, 4, 5, 6])(
  'random steps of a person and an agent, run %i',
  async (seed) => {
    let state = seed * 7919
    const rnd = (n: number) => ((state = (state * 1103515245 + 12345) & 0x7fffffff) >> 8) % n
    let count = 0
    const word = () => `w${++count}q`
    const words = () => [word(), word(), word()].join(' ')
    const tokens = (text: string) => text.match(/w\d+q/g) ?? []
    const f = await numbered(
      seed % 2 ? {} : { getTrack: track },
      Array.from({ length: 8 }, () => paragraph(words())),
    )
    const { editor, doc, start } = f
    const log: string[] = []
    const block = () => rnd(doc().childCount)
    /** the places between two words */
    const spots = () => {
      const found: number[] = []
      doc().descendants((node, pos) => {
        if (!node.isTextblock) return
        const text = node.textBetween(0, node.content.size, ' ', ' ')
        for (let i = 0; i <= text.length; i++)
          if (!i || i === text.length || text[i] === ' ') found.push(pos + 1 + i)
      })
      return found
    }
    const place = () => spots()[rnd(spots().length)]!
    const node = () => editor.schema.nodeFromJSON(paragraph(words()))
    const person: Array<() => unknown> = [
      () => editor.view.dispatch(editor.state.tr.insertText(` ${word()} `, place())),
      () => editor.chain().setTextSelection(place()).splitBlock().run(),
      () => {
        editor.commands.setTextSelection(start(block()) + 1)
        joinBackward(editor.state, editor.view.dispatch, editor.view)
      },
      () => {
        const at = rnd(spots().length)
        const [from, to] = [spots()[at]!, spots()[at + 1 + rnd(6)]]
        if (to) editor.view.dispatch(editor.state.tr.delete(from, to))
      },
      () => editor.commands.undo(),
      () => editor.commands.undo(),
      () => editor.commands.redo(),
      () => {
        const [i, { tr }] = [block(), editor.state]
        const dragged = doc().child(i)
        tr.delete(start(i), start(i) + dragged.nodeSize)
        editor.view.dispatch(
          tr.insert(tr.doc.resolve(0).posAtIndex(rnd(tr.doc.childCount)), dragged),
        )
      },
      () => {
        const at = editor.state.tr.setSelection(TextSelection.create(doc(), place()))
        editor.view.dispatch(at.replaceSelection(new Slice(Fragment.from([node(), node()]), 1, 1)))
      },
      // dragged with Ctrl: a copy
      () => {
        const i = block()
        editor.view.dispatch(editor.state.tr.insert(start(i), doc().child(i)))
      },
    ]
    let id = 0
    const call = async (name: string, input: Record<string, unknown>) => {
      const reply = await f.adapter.surface.execute({
        runId: 'run',
        call: { id: `c${++id}`, name, input },
      })
      flushSync()
      log.push(`${name} ${JSON.stringify(input)}: ${reply.ok ? reply.value.output : reply.message}`)
      return value(reply)
    }
    /** the words of every block, a struck one's left out: its text may stand in the live copy */
    const blocks = (): string[][] =>
      doc().children.map((child) => (isTrackedDeleted(child) ? [] : tokens(child.textContent)))
    /** the words each number had last, and how often a word stood then */
    const known = new Map<number, string[]>()
    let before = blocks().flat()
    /**
     * A step leaves a number at a block that still has a word of its own, or has lost all of
     * them; a word that stood twice (a copy) tells nothing.
     */
    const check = () => {
      const all = blocks()
      const once = (token: string) => before.filter((word) => word === token).length === 1
      expect(new Set(all.map((_, i) => blockNumber(doc(), i))).size).toBe(all.length)
      for (const [number, had] of known) {
        const at = blockAt(doc(), number)
        const now = at < 0 ? had : tokens(doc().child(at).textContent)
        if (had.some((token) => now.includes(token))) continue
        if (had.some((token) => once(token) && all.flat().includes(token)))
          expect.fail(`${number} is another block now
${log.slice(-6).join('\n')}
${f.list().join('\n')}`)
      }
      all.forEach((had, i) => known.set(blockNumber(doc(), i), had))
      before = all.flat()
    }
    /** each number is printed for the block it leads to */
    const read = async () => {
      const { output } = await call('get_document_context', {})
      const lines = [...output.matchAll(/^(\d+)\|[^|\n]*\|(.*)$/gm)]
      expect(lines).toHaveLength(doc().childCount)
      for (const [, number, text] of lines) {
        const words = tokens(doc().child(blockAt(doc(), Number(number))).textContent)
        // a long line is cut, and struck words are left out
        for (const token of tokens(text!)) expect(words).toContain(token)
      }
    }
    let done = 0
    for (let step = 0; step < 40; step++) {
      const act = rnd(person.length)
      log.push(`person ${act}: ${f.list().join(' | ')}`)
      // the same undo steps however slow the machine is
      editor.view.dispatch(closeHistory(editor.state.tr))
      person[act]!()
      flushSync()
      check()
      if (step % 2) continue
      await read()
      const [number, other] = [block(), block()].map((i) => blockNumber(doc(), i)) as [
        number,
        number,
      ]
      const target = { blockIndexes: [number] }
      const html = `<p>${words()}</p><p>${words()}</p>`
      const found = tokens(doc().child(blockAt(doc(), number)).textContent)[0] ?? 'none'
      const agent: Array<[string, Record<string, unknown>]> = [
        ['apply_ops', { ops: [{ op: 'setParagraphFormat', target, align: 'center' }] }],
        ['replace_blocks', { startBlockIndex: number, endBlockIndex: number, html }],
        ['insert_content', { afterBlockIndex: number, html }],
        ['apply_ops', { ops: [{ op: 'deleteBlocks', target }] }],
        ['apply_ops', { ops: [move(number, number === other ? -1 : other)] }],
        ['apply_ops', { ops: [{ op: 'findReplace', find: found, replace: word(), target }] }],
        ['insert_footnote', { blockIndex: number, text: 'A note' }],
        ['add_comment', { blockIndex: number, text: found, comment: 'A remark' }],
        ['set_header_footer', { kind: 'header', text: words() }],
        ['accept_changes', rnd(2) ? { all: true } : { blockIndex: number }],
        ['reject_changes', { blockIndex: number }],
      ]
      const [name, input] = agent[rnd(agent.length)]!
      // new words under the same number
      if (/replace_blocks|findReplace/.test(name + JSON.stringify(input))) known.delete(number)
      if ((await call(name, input)).mutated) done++
      check()
    }
    expect(done).toBeGreaterThan(5)
  },
  120_000,
)
