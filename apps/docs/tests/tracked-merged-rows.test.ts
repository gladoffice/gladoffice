// SPDX-License-Identifier: Apache-2.0
// Rows deleted and inserted under Track Changes in blocks of vertically merged cells
// (docs-word-fidelity.md, 10, Recording).
import {
  acceptAllRevisions,
  collectRevisions,
  rejectAllRevisions,
} from '@gladoffice/docs-core/editor/revisions'
import {
  acceptCurrentRevision,
  rejectCurrentRevision,
} from '@gladoffice/docs-core/editor/settle-current'
import { executeOps } from '@gladoffice/docs-core/ai/ops'
import type { Editor } from '@tiptap/core'
import type { Node as PmNode } from '@tiptap/pm/model'
import { EditorState, TextSelection, type Transaction } from '@tiptap/pm/state'
import {
  addRowAfter,
  addRowBefore,
  CellSelection,
  deleteColumn,
  deleteTable,
} from '@tiptap/pm/tables'
import { deleteRow } from '@gladoffice/docs-core/editor/table-ops'
import { describe, expect, it } from 'vitest'
import { after, editAndSave, run, saved } from './helpers/checked-save'

const p = (text: string) => `<w:p>${run(text)}</w:p>`
const START = '<w:vMerge w:val="restart"/>'
/** `V x` begins a vertical merge, `|` goes on with it, `2 x` spans two columns */
const cell = (text: string) => {
  const [, span, merge, words] = /^(2 )?(V |\|)?(.*)$/.exec(text)!
  const props = `${span ? '<w:gridSpan w:val="2"/>' : ''}${merge ? (merge === '|' ? '<w:vMerge/>' : START) : ''}`
  return `<w:tc><w:tcPr><w:tcW w:w="${span ? 1800 : 900}" w:type="dxa"/>${props}</w:tcPr>${words ? p(words) : '<w:p/>'}</w:tc>`
}
const table = (rows: string[][]) =>
  `<w:tbl><w:tblPr/><w:tblGrid>${'<w:gridCol w:w="900"/>'.repeat(4)}</w:tblGrid>${rows
    .map((cells) => `<w:tr>${cells.map(cell).join('')}</w:tr>`)
    .join('')}</w:tbl>${p('Tail')}`

const BUDGET = table([
  ['V Region', '2 2025', 'V Note'],
  ['|', 'Plan', 'Actual', '|'],
  ['V North', 'n1', 'n2', 'n3'],
  ['|', 'm1', 'm2', 'm3'],
  ['South', 's1', 's2', 's3'],
])
  .replace(
    p('s1'),
    `<w:p><w:bookmarkStart w:id="5" w:name="here"/>${run('s1')}<w:bookmarkEnd w:id="5"/></w:p>`,
  )
  .replace(START, `${START}<w:tcBorders><w:bottom w:val="double" w:sz="4"/></w:tcBorders>`)
/** what a table that is made anew loses; the writer repeats a border in each row of a merged cell */
const kept = (xml: string) => new Set(xml.match(/w:name="here"|<w:bottom w:val="double"/g))
const THREE = table([
  ['V Long', 'a1', 'V Right', 'a3'],
  ['|', 'b1', '|', 'b3'],
  ['|', 'V c1', 'c2', 'c3'],
  ['End', '|', 'd2', 'd3'],
])

const track = (editor: Editor, author = 'Ann') =>
  Object.assign(editor.storage.trackChanges, { enabled: true, author })
/** the rows with the text and the spans of each cell, and what follows the table */
const shape = ({ state: { doc } }: Editor) =>
  doc.children.map((block) =>
    block.type.name === 'docTable'
      ? block.children.map((row) =>
          row.children.map(
            ({ attrs, textContent }) => `${textContent} ${attrs.colspan}x${attrs.rowspan}`,
          ),
        )
      : block.textContent,
  )
type Edit = (editor: Editor) => unknown
const none: Edit = () => {}
/** the document after `edit`, in the editor and saved */
async function act(body: string, edit: Edit) {
  let live: unknown
  const { xml } = saved(
    await editAndSave(body, (editor) => {
      edit(editor)
      live = shape(editor)
    }),
  )
  return { live, xml, body: xml.slice('<w:body>'.length) }
}
const reopened = async (body: string, edit: Edit = none) => (await act(body, edit)).live

const caretIn = (editor: Editor, word: string) =>
  editor.commands.setTextSelection(after(editor, word))
const rowOf =
  (word: string): Edit =>
  (editor) => {
    caretIn(editor, word)
    deleteRow(editor.state, editor.view.dispatch)
  }
const rowsOver =
  (from: string, to: string, command = deleteRow): Edit =>
  (editor) => {
    const { doc, tr } = editor.state
    const at = (word: string) => doc.resolve(after(editor, word)).before(-1)
    editor.view.dispatch(tr.setSelection(CellSelection.create(doc, at(from), at(to))))
    command(editor.state, editor.view.dispatch)
  }

/** Reject All gives the table of before, Accept All that of the edit without tracking, in the
 *  session and after save and reopen */
async function settles(body: string, edit: Edit) {
  const [was, plain] = [await reopened(body), await act(body, edit)]
  const pending = await act(body, (editor) => {
    track(editor)
    edit(editor)
    expect(collectRevisions(editor.state.doc)).not.toHaveLength(0)
  })
  for (const [settle, wanted, source] of [
    [rejectAllRevisions, was, body],
    [acceptAllRevisions, plain.live, plain.xml],
  ] as const) {
    const inSession = await act(body, (editor) => {
      track(editor)
      edit(editor)
      settle(editor)
      expect(collectRevisions(editor.state.doc)).toHaveLength(0)
    })
    expect(inSession.live).toEqual(wanted)
    expect(kept(inSession.xml)).toEqual(kept(source))
    expect(await reopened(inSession.body)).toEqual(wanted)
    const later = await act(pending.body, settle)
    expect(later.live).toEqual(wanted)
    expect(kept(later.xml)).toEqual(kept(source))
    expect(later.xml).not.toMatch(/<w:(?:ins|del)\b/)
  }
  return pending
}

describe('a row deleted in a vertical merge while tracking', () => {
  for (const [name, body, edit] of [
    ['the upper row', BUDGET, rowOf('n1')],
    ['the lower row', BUDGET, rowOf('m1')],
    ['the first row of the table', BUDGET, rowOf('2025')],
    ['both rows at once', BUDGET, rowsOver('n1', 'm1')],
    ['two rows, the merge of each going past them', BUDGET, rowsOver('Plan', 'n1')],
    ['the middle row of three', THREE, rowOf('b1')],
    ['the first two rows of three', THREE, rowsOver('a1', 'b1')],
    ['the row one merge ends in and another begins in', THREE, rowOf('c2')],
    [
      'one row after the other, from above',
      THREE,
      (editor) => {
        rowOf('a1')(editor)
        rowOf('b1')(editor)
      },
    ],
    [
      'one row after the other, from below',
      THREE,
      (editor) => {
        rowOf('c2')(editor)
        rowOf('b1')(editor)
      },
    ],
  ] as Array<[string, string, Edit]>)
    it(`${name}: Reject All gives the table of before, Accept All what the deletion gives`, async () => {
      const { live, xml } = await settles(body, edit)
      // the rows are struck in the table as it was
      expect(live).toEqual(await reopened(body))
      expect(xml.match(/<w:tr[ >]/g)).toHaveLength(body.match(/<w:tr>/g)!.length)
    })

  type Command = (state: EditorState, dispatch: (tr: Transaction) => void) => unknown
  /** the commands in one step, as an assistant's batch is */
  const atOnce =
    (commands: Command[]): Edit =>
    (editor) => {
      const { tr } = editor.state
      for (const command of commands)
        command(EditorState.create({ doc: tr.doc }), (made) => {
          for (const step of made.steps) tr.step(step)
        })
      editor.view.dispatch(tr)
    }
  const placeIn = (doc: PmNode, word: string) => {
    let at = -1
    doc.descendants((node, pos) => {
      if (at < 0 && node.text?.includes(word)) at = pos
    })
    return at
  }
  const inRow =
    (word: string, command = deleteRow): Command =>
    (state, dispatch) => {
      const caret = TextSelection.create(state.doc, placeIn(state.doc, word))
      command(state.apply(state.tr.setSelection(caret)), dispatch)
    }
  const typed =
    (word: string): Command =>
    ({ doc, tr }, dispatch) =>
      dispatch(tr.insertText('new ', placeIn(doc, word)))

  for (const [name, commands] of [
    ['a word typed in another row', [typed('n1'), inRow('m1')]],
    ['a word typed in the cell that moves down', [inRow('n1'), typed('North')]],
    ['a word typed in the cell that gets shorter', [inRow('m1'), typed('North')]],
    ['a row inserted above it', [inRow('n1', addRowBefore), inRow('n1')]],
    ['a row inserted below it', [inRow('n1', addRowAfter), inRow('n1')]],
    ['a row inserted in its place', [inRow('n1'), inRow('m1', addRowBefore)]],
    ['a row inserted between two', [inRow('n1', addRowAfter), inRow('n1'), inRow('m1')]],
  ] as Array<[string, Command[]]>)
    it(`in one step with ${name}, both are tracked and the table stays itself`, async () => {
      const { xml } = await settles(BUDGET, atOnce(commands))
      expect(xml.match(/<w:tbl>/g)).toHaveLength(1)
    })

  it('together with one the author inserted in the merge, which goes for good', async () => {
    const { xml } = await settles(BUDGET, (editor) => {
      caretIn(editor, 'n1')
      addRowAfter(editor.state, editor.view.dispatch)
      const { doc, selection, tr } = editor.state
      const inserted = selection.$from.after(-2) + 1
      const last = doc.resolve(after(editor, 'm1')).before(-1)
      editor.view.dispatch(tr.setSelection(CellSelection.create(doc, inserted, last)))
      deleteRow(editor.state, editor.view.dispatch)
    })
    expect(xml.match(/<w:tr[ >]/g)).toHaveLength(5)
  })

  it('leaves the caret in the row that follows, so that a second press deletes that one', async () => {
    await settles(BUDGET, (editor) => {
      rowOf('n1')(editor)
      deleteRow(editor.state, editor.view.dispatch)
      expect(shape(editor)[0]).not.toContainEqual(expect.arrayContaining(['m1 1x1', 'North 1x1']))
    })
  })

  it('that the author inserted there goes for good and leaves no change', async () => {
    const { live, xml } = await act(BUDGET, (editor) => {
      track(editor)
      caretIn(editor, 'n1')
      addRowAfter(editor.state, editor.view.dispatch)
      const { doc } = editor.state
      caretIn(editor, 'n1')
      const inserted = editor.state.selection.$from.after(-2)
      editor.commands.setTextSelection(inserted + 3)
      expect(doc.nodeAt(inserted)!.attrs.rowRevision.kind).toBe('ins')
      deleteRow(editor.state, editor.view.dispatch)
      expect(collectRevisions(editor.state.doc)).toHaveLength(0)
    })
    expect(live).toEqual(await reopened(BUDGET))
    expect(xml).not.toMatch(/<w:(?:ins|del)\b/)
  })
})

it('rows an agent deletes, with another edit of the table in the same batch, are settled too', async () => {
  const target = { blockIndexes: [0] }
  const rows = { op: 'deleteTableRow', target, row: 2 }
  const word = { op: 'setTableCell', target, row: 2, col: 1, text: 'new' }
  for (const ops of [[rows], [rows, word], [{ ...rows, count: 2 }]])
    await settles(BUDGET, (editor) => {
      const track = editor.storage.trackChanges.enabled ? { author: 'AI' } : null
      expect(executeOps(editor, ops, { track }).error).toBeUndefined()
    })
})

it('a row inserted in a vertical merge while tracking is settled with the merge', async () => {
  await settles(BUDGET, (editor) => {
    caretIn(editor, 'n1')
    addRowAfter(editor.state, editor.view.dispatch)
  })
})

it('a word struck in a merged cell stays struck when the deletion of its row is rejected', async () => {
  const strikeBoth: Edit = (editor) => {
    track(editor)
    const end = after(editor, 'North')
    editor.view.dispatch(editor.state.tr.delete(end - 2, end))
    rowOf('n1')(editor)
  }
  const settleBoth: Edit = (editor) => {
    const { doc, tr } = editor.state
    const row = collectRevisions(doc).find(({ kind }) => kind === 'rowDel')!
    const highlight = TextSelection.between(doc.resolve(row.from), doc.resolve(row.to))
    editor.view.dispatch(tr.setSelection(highlight))
    rejectCurrentRevision(editor)
    expect(collectRevisions(editor.state.doc).map(({ kind }) => kind)).toEqual(['del'])
    acceptAllRevisions(editor)
  }
  const wanted = await reopened(BUDGET.replace('North', 'Nor'))
  const { body } = await act(BUDGET, strikeBoth)
  expect(await reopened(body, settleBoth)).toEqual(wanted)
  const inSession = await act(BUDGET, (editor) => {
    strikeBoth(editor)
    settleBoth(editor)
  })
  expect(inSession.live).toEqual(wanted)
})

it('a table with vertical merges deleted while tracking is struck as a whole', async () => {
  await settles(BUDGET, (editor) => {
    caretIn(editor, 'n1')
    deleteTable(editor.state, editor.view.dispatch)
  })
})

describe('a deleted row of a file whose merged cell goes on below it', () => {
  const by = (id: number, author = 'Bob') =>
    `w:id="${id}" w:author="${author}" w:date="2026-12-01T00:00:00Z"`
  const struckRow = BUDGET.replace(
    `<w:tr>${cell('V North')}`,
    `<w:tr><w:trPr><w:del ${by(5)}/></w:trPr>${cell('V North')}`,
  )

  it('struck words of the merged cell go too, as in Word', async () => {
    // Word strikes the text of the row beside the row itself
    const words = struckRow.replace(
      p('North'),
      `<w:p><w:pPr><w:rPr><w:del ${by(6)}/></w:rPr></w:pPr><w:del ${by(7)}><w:r><w:delText>North</w:delText></w:r></w:del></w:p>`,
    )
    const { live, xml } = await act(words, acceptAllRevisions)
    expect((live as string[][][])[0]![2]).toEqual([' 1x1', 'm1 1x1', 'm2 1x1', 'm3 1x1'])
    expect(xml).not.toMatch(/<w:(?:ins|del)\b/)
    expect(await reopened(words, rejectAllRevisions)).toEqual(await reopened(BUDGET))
  })

  it("another author's paragraph mark in the merged cell is settled with the rest", async () => {
    const split = struckRow.replace(
      p('North'),
      `<w:p><w:pPr><w:rPr><w:ins ${by(6, 'Ann')}/></w:rPr></w:pPr>${run('No')}</w:p>${p('rth')}`,
    )
    const { xml } = await act(split, acceptAllRevisions)
    expect(xml).not.toMatch(/<w:(?:ins|del)\b/)
    expect(xml.match(/>(?:No|rth)<\/w:t>/g)).toHaveLength(2)
    expect((await act(split, rejectAllRevisions)).live).toEqual(await reopened(BUDGET))
  })

  it('accepted alone, it goes as Delete Row takes it', async () => {
    const accepted = await reopened(struckRow, (editor) => {
      caretIn(editor, 'n1')
      acceptCurrentRevision(editor)
    })
    expect(accepted).toEqual(await reopened(BUDGET, rowOf('n1')))
  })
})

it('a column deleted in a table with vertical merges is not tracked and keeps the merges', async () => {
  const edit: Edit = (editor) => {
    caretIn(editor, 'n1')
    deleteColumn(editor.state, editor.view.dispatch)
  }
  const tracked = await act(BUDGET, (editor) => {
    track(editor)
    edit(editor)
  })
  expect(tracked.live).toEqual(await reopened(BUDGET, edit))
  expect(await reopened(tracked.body)).toEqual(tracked.live)
})

it('a row deleted beside a cell merged both ways: Reject All gives the table of before', async () => {
  const wide = table([
    ['2 V A', 'x', 'V B'],
    ['2 |', 'y', '|'],
    ['1', '2', '3', '4'],
  ])
  for (const word of ['x', 'y'])
    for (const later of [false, true]) {
      const edit: Edit = (editor) => {
        track(editor)
        rowOf(word)(editor)
        if (!later) rejectAllRevisions(editor)
      }
      const { live, body } = await act(wide, edit)
      const rejected = later ? await reopened(body, rejectAllRevisions) : live
      expect(rejected).toEqual(await reopened(wide))
    }
})
