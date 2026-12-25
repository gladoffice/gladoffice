// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { describe, expect, it } from 'vitest'

import { collectNoteStates, editedThreads } from '../src/renderer/univer-sync'
import type { LazyWorkbookState, UniverRuntime } from '../src/renderer/univer-state'

interface Comment {
  row: number
  column: number
  author: string
  text: string
}

const encodeNoteText = (author: string, text: string): string =>
  author ? `${author}:\n${text}` : text

function harness(
  comments: Comment[],
  live: { id?: string; row: number; col: number; note: string }[],
  sheetId = 'sheet1',
) {
  const worksheet = { getNotes: () => live }
  const workbook = { getSheetBySheetId: (id: string) => (id === sheetId ? worksheet : undefined) }
  const runtime = {
    univerAPI: { getActiveWorkbook: () => workbook },
  } as unknown as UniverRuntime
  const state = {
    editJournal: {
      noteDirty: new Set([sheetId]),
      sheets: {
        removed: new Set<string>(),
        added: new Map([['copy', { name: 'Copy', sourceSheetId: 'sheet1' }]]),
      },
    },
    file: { sheets: [{ id: 'sheet1', comments }] },
  } as unknown as LazyWorkbookState
  return { runtime, state }
}

describe('collectNoteStates author marker', () => {
  it('keeps a note that was authored this session whole', () => {
    // Neither the AI set_note op nor the note editor writes an "Author:\n"
    // marker, so an author-less note whose first line ends in a colon used to be
    // read as author="Status" and lost that line on save.
    const authored = { row: 0, col: 0, note: 'Status:\nOn track' }
    const { runtime, state } = harness(
      [{ row: 0, column: 0, author: '', text: authored.note }],
      [authored],
    )
    const [sheet] = collectNoteStates(runtime, state)
    expect(sheet?.notes).toEqual([{ row: 0, column: 0, author: '', text: 'Status:\nOn track' }])
  })

  it('tells a new note in a deleted one’s cell from the file’s note with other words', () => {
    const comment = { row: 1, column: 2, author: 'Dana', text: 'check Q3' }
    const saved = (id: string, sheetId = 'sheet1') => {
      const live = { id, row: 1, col: 2, note: 'other words' }
      const { runtime, state } = harness([comment], [live], sheetId)
      return collectNoteStates(runtime, state)[0]?.notes[0]?.isNew
    }
    expect(saved('x7Kq2p')).toBe(true)
    expect(saved('note-sheet1-1-2')).toBeUndefined()
    expect(saved('x7Kq2p', 'copy')).toBeUndefined()
  })

  it('still recovers the author of a note the file installed', () => {
    const comment = { row: 1, column: 2, author: 'Dana', text: 'check Q3\nand Q4' }
    const live = { row: 1, col: 2, note: encodeNoteText(comment.author, comment.text) }
    const { runtime, state } = harness([comment], [live])
    const [sheet] = collectNoteStates(runtime, state)
    expect(sheet?.notes).toEqual([{ row: 1, column: 2, author: 'Dana', text: 'check Q3\nand Q4' }])
  })

  it('keeps an author-less note the file installed verbatim', () => {
    const comment = { row: 0, column: 0, author: '', text: 'TODO:\n- call Bob' }
    const live = { row: 0, col: 0, note: comment.text }
    const { runtime, state } = harness([comment], [live])
    const [sheet] = collectNoteStates(runtime, state)
    expect(sheet?.notes).toEqual([{ row: 0, column: 0, author: '', text: 'TODO:\n- call Bob' }])
  })

  it('keeps the author of a session-edited note and does not fold it into the text', () => {
    // The note editor rewrites the note string in place, so an authored note the
    // user edited still starts with "Author:\n". Taking the note whole would
    // fold "Dana:" into the text and lose the author column permanently.
    const comment = { row: 1, column: 2, author: 'Dana', text: 'original' }
    const live = { row: 1, col: 2, note: 'Dana:\nedited this session' }
    const { runtime, state } = harness([comment], [live])
    const [sheet] = collectNoteStates(runtime, state)
    expect(sheet?.notes).toEqual([
      { row: 1, column: 2, author: 'Dana', text: 'edited this session' },
    ])
  })

  it('keeps the author of a file note that moved, edited or not', () => {
    const comments = [
      { row: 6, column: 6, author: 'Ann', text: 'check this one' },
      { row: 0, column: 0, author: 'Dana', text: 'original' },
    ]
    const { runtime, state } = harness(comments, [
      { id: 'note-sheet1-6-6', row: 0, col: 0, note: 'Ann:\ncheck this one' },
      { id: 'note-sheet1-0-0', row: 9, col: 1, note: 'Dana:\nedited' },
    ])
    expect(collectNoteStates(runtime, state)[0]?.notes).toEqual([
      { row: 0, column: 0, author: 'Ann', text: 'check this one' },
      { row: 9, column: 1, author: 'Dana', text: 'edited' },
    ])
  })

  it('keeps the authors of the notes of a copied sheet, where a note has a new id', () => {
    const comments = [
      { row: 6, column: 6, author: 'Ann', text: 'check this one' },
      { row: 0, column: 0, author: 'Dana', text: 'original' },
    ]
    const live = [
      { id: 'x1', row: 3, col: 3, note: 'Ann:\ncheck this one' },
      { id: 'x2', row: 0, col: 0, note: 'Dana:\nedited' },
    ]
    const { runtime, state } = harness(comments, live, 'copy')
    expect(collectNoteStates(runtime, state)[0]?.notes).toEqual([
      { row: 3, column: 3, author: 'Ann', text: 'check this one' },
      { row: 0, column: 0, author: 'Dana', text: 'edited' },
    ])
  })

  it('knows a thread whose first line was taken out, and counts the edited ones', () => {
    const thread = (n: number, text: string) => ({ row: n, column: 0, author: `tc={${n}}`, text })
    const comments = [thread(0, 'a'), thread(1, 'b'), thread(2, 'c')]
    const { runtime, state } = harness(comments, [
      { id: 'note-sheet1-0-0', row: 0, col: 0, note: 'tc={0}:\na' },
      { id: 'note-sheet1-1-0', row: 1, col: 0, note: 'b, edited' },
      { id: 'note-sheet1-2-0', row: 5, col: 0, note: 'tc={2}:\nother' },
      { id: 'typed anew', row: 7, col: 0, note: 'mine' },
    ])
    const states = collectNoteStates(runtime, state)
    expect(states[0]?.notes.map(({ author, text }) => [author, text])).toEqual([
      ['tc={0}', 'a'],
      ['tc={1}', 'b, edited'],
      ['tc={2}', 'other'],
      ['', 'mine'],
    ])
    expect(editedThreads(state.file, states)).toBe(2)
  })

  it('does not mistake a label first line for the author of an authored note', () => {
    // the author's name must be the one the file recorded, not a shape match
    const comment = { row: 1, column: 2, author: 'Dana', text: 'original' }
    const live = { row: 1, col: 2, note: 'Status:\nOn track' }
    const { runtime, state } = harness([comment], [live])
    const [sheet] = collectNoteStates(runtime, state)
    expect(sheet?.notes).toEqual([{ row: 1, column: 2, author: '', text: 'Status:\nOn track' }])
  })
})
