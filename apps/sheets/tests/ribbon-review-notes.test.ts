// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Review › Notes on an opened file with Univer's note plugin: Delete Note runs set_note
// (text null) through the shared executor, Previous/Next step through the sheet's notes in
// reading order with wrap-around, and Edit/Show hand the popup to Univer's note UI. The
// notes the save writes are collectNoteStates (docs/spec/editors.md, Spreadsheet).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { UniverSheetsNotePlugin } from '@univerjs/preset-sheets-note'
import { collectNoteStates } from '../src/renderer/univer-sync'
import { t } from '../src/renderer/i18n/locale'
import { ribbonOpsFixture, settle } from './ribbon-ops-harness'

const fixtures: ReturnType<typeof ribbonOpsFixture>[] = []
type Fixture = ReturnType<typeof ribbonOpsFixture>

afterEach(() => {
  fixtures.splice(0).forEach((entry) => entry.dispose())
})

/** An opened file with the note plugin, and the commands the ribbon sends Univer recorded. */
async function withNotes(notes: [string, string][] = []) {
  const f = ribbonOpsFixture()
  fixtures.push(f)
  f.runtime.univer.registerPlugin(UniverSheetsNotePlugin)
  await settle()
  const executed: string[] = []
  const api = f.runtime.univerAPI as unknown as {
    executeCommand: (id: string, params?: unknown) => Promise<unknown>
  }
  const real = api.executeCommand
  // The popup operations belong to the note UI plugin (it needs the rendered grid);
  // record them, and pass everything else through.
  api.executeCommand = vi.fn(async (id: string, params?: unknown) => {
    executed.push(id)
    if (id === 'sheet.operation.add-note-popup' || id === 'sheet.command.toggle-note-popup') {
      return true
    }
    return real(id, params)
  })
  if (notes.length > 0) {
    await f.runOps(
      notes.map(([address, text]) => ({ op: 'set_note', sheetId: 'data', address, text })),
    )
    await settle()
  }
  return { f, executed }
}

const live = (f: Fixture) =>
  f
    .sheet()
    .getNotes()
    .map((note) => [note.row, note.col, note.note])

const active = (f: Fixture) => f.workbook.getActiveRange()?.getA1Notation()

const undo = async (f: Fixture) => {
  await f.runtime.univerAPI.undo()
  await settle()
}

describe('Review notes on an opened file', () => {
  it('note-delete deletes the note at the active cell for the grid and the save', async () => {
    const { f } = await withNotes([
      ['B2', 'check this'],
      ['D4', 'keep me'],
    ])
    f.select('B2')
    await f.run('note-delete')
    expect(f.applied.at(-1)).toEqual([
      { op: 'set_note', sheetId: 'data', address: 'B2', text: null },
    ])
    expect(live(f)).toEqual([[3, 3, 'keep me']])
    expect(f.state.editJournal.noteDirty.has('data')).toBe(true)
    expect(collectNoteStates(f.runtime, f.state)).toEqual([
      {
        sheetId: 'data',
        notes: [{ row: 3, column: 3, author: '', text: 'keep me' }],
      },
    ])
  })

  // BUG: set_note deletes through the note facade, whose delete takes no undo step,
  // so Undo does not bring the note back (every op is one undo step:
  // docs/spec/sheets-agent.md, Editor operations).
  it.fails(
    'BUG: Undo after note-delete brings the note back for the grid and the save',
    async () => {
      const { f } = await withNotes([
        ['B2', 'check this'],
        ['D4', 'keep me'],
      ])
      f.select('B2')
      await f.run('note-delete')
      expect(live(f)).toEqual([[3, 3, 'keep me']])
      await undo(f)
      expect(live(f)).toContainEqual([1, 1, 'check this'])
      expect(collectNoteStates(f.runtime, f.state)[0]?.notes).toContainEqual({
        row: 1,
        column: 1,
        author: '',
        text: 'check this',
      })
    },
  )

  it('note-delete on a demo workbook (no file) runs Univer delete-note on the selection', async () => {
    const { f, executed } = await withNotes([['B2', 'demo note']])
    f.refs.lazyWorkbookRef.current = null
    f.select('B2')
    await f.run('note-delete')
    expect(executed).toContain('sheet.command.delete-note')
    expect(live(f)).toEqual([])
    f.refs.lazyWorkbookRef.current = f.state
  })

  it('note-next activates the next note in reading order, wraps around and opens its popup', async () => {
    const { f, executed } = await withNotes([
      ['C5', 'third'],
      ['B2', 'first'],
      ['E2', 'second'],
    ])
    f.select('A1')
    await f.run('note-next')
    expect(active(f)).toBe('B2')
    expect(executed.at(-1)).toBe('sheet.operation.add-note-popup')
    await f.run('note-next')
    expect(active(f)).toBe('E2')
    await f.run('note-next')
    expect(active(f)).toBe('C5')
    // past the last note: back to the first
    await f.run('note-next')
    expect(active(f)).toBe('B2')
  })

  it('note-prev activates the previous note in reading order and wraps around', async () => {
    const { f, executed } = await withNotes([
      ['C5', 'third'],
      ['B2', 'first'],
      ['E2', 'second'],
    ])
    f.select('D3')
    await f.run('note-prev')
    expect(active(f)).toBe('E2')
    expect(executed.at(-1)).toBe('sheet.operation.add-note-popup')
    await f.run('note-prev')
    expect(active(f)).toBe('B2')
    // before the first note: on to the last
    await f.run('note-prev')
    expect(active(f)).toBe('C5')
  })

  it('note-next and note-prev on a sheet without notes say so and stay put', async () => {
    const { f, executed } = await withNotes()
    f.select('C3')
    await f.run('note-next')
    expect(f.messages.at(-1)).toBe(t('appNoNotesOnSheet'))
    await f.run('note-prev')
    expect(active(f)).toBe('C3')
    expect(executed).not.toContain('sheet.operation.add-note-popup')
  })

  it('note-open asks Univer for the note editor popup at the active cell', async () => {
    const { f, executed } = await withNotes()
    f.select('C3')
    await f.run('note-open')
    expect(executed).toEqual(['sheet.operation.add-note-popup'])
    expect(active(f)).toBe('C3')
  })

  it('note-show-toggle asks Univer to pin or unpin the note popup at the selection', async () => {
    const { f, executed } = await withNotes([['C3', 'pinned']])
    f.select('C3')
    await f.run('note-show-toggle')
    expect(executed.at(-1)).toBe('sheet.command.toggle-note-popup')
    // the note itself is untouched
    expect(live(f)).toEqual([[2, 2, 'pinned']])
  })
})
