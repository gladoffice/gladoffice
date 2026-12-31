// SPDX-License-Identifier: Apache-2.0
import type { UniverRuntime, UniverWorksheet } from './univer-state'
import { pushVisualUndo } from './univer-sync'

/** Writes, changes or (null) deletes a cell's note. */
export function setNote(
  runtime: UniverRuntime,
  sheet: UniverWorksheet,
  row: number,
  col: number,
  text: string | null,
): void {
  const range = sheet.getRange(row, col)
  const before = range.getNote()
  // the save tells an edited note of the file from a new one by its id
  const after =
    text === null
      ? null
      : { id: before?.id ?? crypto.randomUUID(), row, col, width: 220, height: 90, note: text }
  const show = (note: typeof before) => () => {
    if (note) range.createOrUpdateNote(note)
    else if (range.getNote()) range.deleteNote()
  }
  // The note facade writes mutations without history: take one undo step (sheets-agent.md, Undo).
  show(after)()
  pushVisualUndo(runtime, { undo: show(before && { ...before }), redo: show(after) })
}
