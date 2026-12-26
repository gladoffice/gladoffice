// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { WorkbookFile, WorkbookNoteState } from '../../shared/desktop-api'
import { isSheetRemoved, resolveDuplicateSource } from '../edit-journal'
import { type UniverRuntime, type LazyWorkbookState, journalSuppression } from '../univer-state'
import { engineChanged, fileNames } from '../formula-parser'

/// Installs the file's defined names into Univer with their scope. Names the
/// engine rejects go to `uninstalledDefinedNames`, which the declarative save
/// preserves verbatim. Installing must not mark the journal dirty.
export function applyDefinedNames(
  runtime: UniverRuntime | null,
  file: WorkbookFile,
  state: LazyWorkbookState,
): void {
  const workbook = runtime?.univerAPI.getActiveWorkbook()
  if (!workbook) return
  // Excel allows one definition per (name, scope) and resolves sheet-scope
  // first, workbook-scope second. Univer's name table is keyed by name alone
  // (first insert wins), so a #REF! sheet-scoped residue — Excel leaves those
  // behind when a sheet is deleted — appearing before the live workbook-level
  // definition used to shadow it for the whole book. Load each name's
  // live workbook-level definition first and push #REF! residues last. This
  // is a stopgap until the engine models (name, scope) pairs.
  const groups = new Map<string, typeof file.definedNames>()
  for (const defined of file.definedNames) {
    const name = defined.name.toLowerCase()
    groups.set(name, [...(groups.get(name) ?? []), defined])
  }
  const rank = (defined: (typeof file.definedNames)[number]): number =>
    defined.formula.includes('#REF!') ? 2 : defined.sheetIndex === undefined ? 0 : 1
  const ordered = [...groups.values()].flatMap((list) =>
    [...list].sort((a, b) => rank(a) - rank(b)),
  )
  fileNames.clear()
  engineChanged()
  journalSuppression.active = true
  try {
    for (const defined of ordered) {
      try {
        const localSheetId =
          defined.sheetIndex === undefined ? undefined : file.sheets[defined.sheetIndex]?.id
        if (defined.sheetIndex !== undefined && localSheetId === undefined) {
          throw new Error('Scope index out of range.')
        }
        const wb = workbook as unknown as {
          newDefinedNameBuilder(): {
            load(param: Record<string, unknown>): { build(): { id: string } }
          }
          insertDefinedNameBuilder(param: { id: string }): void
        }
        const built = wb
          .newDefinedNameBuilder()
          .load({
            name: defined.name,
            formulaOrRefString: defined.formula,
            // Univer's workbook-scope sentinel; sheet scope carries the sheet id.
            localSheetId: localSheetId ?? 'AllDefaultWorkbook',
          })
          .build()
        wb.insertDefinedNameBuilder(built)
        const doubled = groups.get(defined.name.toLowerCase())!.length > 1
        fileNames.set(built.id, localSheetId !== undefined && doubled)
      } catch {
        // Names the engine can't model stay file-only; the save keeps them.
        state.uninstalledDefinedNames.add(defined)
      }
    }
  } finally {
    journalSuppression.active = false
  }
}

/// How a comment's author and text are packed into the single note string
/// Univer holds. An author-less comment is stored verbatim, with no marker -
/// which is exactly why the marker has to be recognised by provenance and not
/// by shape (see collectNoteStates).
function encodeNoteText(author: string, text: string): string {
  return author ? `${author}:\n${text}` : text
}

export function applyWorkbookNotes(runtime: UniverRuntime | null, file: WorkbookFile): void {
  const workbook = runtime?.univerAPI.getActiveWorkbook()
  if (!workbook) return
  // Installing the file's own notes must not mark their sheets note-dirty.
  journalSuppression.active = true
  try {
    applyWorkbookNotesInner(workbook, file)
  } finally {
    journalSuppression.active = false
  }
}

const fileNoteId = (sheetId: string, row: number, column: number) =>
  `note-${sheetId}-${row}-${column}`

function applyWorkbookNotesInner(
  workbook: NonNullable<ReturnType<UniverRuntime['univerAPI']['getActiveWorkbook']>>,
  file: WorkbookFile,
): void {
  for (const sheet of file.sheets) {
    if (sheet.comments.length === 0) continue
    const worksheet = workbook.getSheetBySheetId(sheet.id)
    if (!worksheet) continue
    for (const comment of sheet.comments) {
      try {
        worksheet.getRange(comment.row, comment.column).createOrUpdateNote({
          id: fileNoteId(sheet.id, comment.row, comment.column),
          row: comment.row,
          col: comment.column,
          width: 220,
          height: 90,
          note: encodeNoteText(comment.author, comment.text),
        })
      } catch {
        // Notes are best-effort decoration.
      }
    }
  }
}

interface UniverDefinedName {
  getName(): string
  getFormulaOrRefString(): string
  getLocalSheetId(): string | undefined
  setName(name: string): void
  setRef(ref: string): void
  setScopeToWorkbook(): void
  delete(): void
}

export function univerDefinedNames(runtime: UniverRuntime | null): UniverDefinedName[] {
  const workbook = runtime?.univerAPI.getActiveWorkbook()
  if (!workbook) return []
  return (
    workbook as unknown as {
      getDefinedNames(): UniverDefinedName[]
    }
  ).getDefinedNames()
}

/// Snapshots the full defined-name model when it changed this session. A scope is the
/// sheet's position in the final tab order: a save with sheet changes writes the names
/// after the tabs. A deleted sheet's names go with it.
export function collectDefinedNamesState(
  runtime: UniverRuntime | null,
  state: LazyWorkbookState,
): {
  names: { name: string; formula: string; sheetIndex?: number }[]
  preserveNames: { name: string; sheetIndex?: number }[]
} | null {
  if (!state.editJournal.definedNames.dirty) return null
  const names: { name: string; formula: string; sheetIndex?: number }[] = []
  const tabs = runtime?.univerAPI.getActiveWorkbook()?.getSheets() ?? []
  const position = (id: string) => tabs.findIndex((sheet) => sheet.getSheetId() === id)
  for (const defined of univerDefinedNames(runtime)) {
    const localSheetId = defined.getLocalSheetId()
    // Univer reports workbook scope as the literal string 'AllDefaultWorkbook'.
    const scoped = localSheetId !== undefined && localSheetId !== 'AllDefaultWorkbook'
    const sheetIndex = scoped ? position(localSheetId) : -1
    if (scoped && sheetIndex === -1) continue
    names.push({
      name: defined.getName(),
      formula: defined.getFormulaOrRefString().replace(/^=/, ''),
      ...(scoped ? { sheetIndex } : {}),
    })
  }
  const preserveNames = [...state.uninstalledDefinedNames].flatMap(({ name, sheetIndex }) => {
    if (sheetIndex === undefined) return [{ name }]
    const sheet = state.file.sheets[sheetIndex]
    // a scope outside the file's sheets stays as the file has it
    const at = sheet ? position(sheet.id) : sheetIndex
    return at === -1 ? [] : [{ name, sheetIndex: at }]
  })
  return { names, preserveNames }
}

/// Snapshots the live note set of every note-dirty sheet. Notes installed
/// from the file carry an "Author:\n" first line (see encodeNoteText);
/// splitting it back keeps the author column on round-trip.
export function collectNoteStates(
  runtime: UniverRuntime | null,
  state: LazyWorkbookState,
): WorkbookNoteState[] {
  const workbook = runtime?.univerAPI.getActiveWorkbook()
  if (!workbook) return []
  const noteStates: WorkbookNoteState[] = []
  for (const sheetId of state.editJournal.noteDirty) {
    if (isSheetRemoved(state.editJournal, sheetId)) continue
    const worksheet = workbook.getSheetBySheetId(sheetId)
    if (!worksheet) continue
    const fileId = resolveDuplicateSource(state.editJournal, sheetId) ?? sheetId
    const comments = state.file.sheets.find((sheet) => sheet.id === fileId)?.comments ?? []
    const fromFile = new Map(
      comments.map((comment) => [fileNoteId(fileId, comment.row, comment.column), comment]),
    )
    const notes = worksheet.getNotes().map((note) => {
      const cell = { row: note.row, column: note.col }
      const comment = fromFile.get(note.id)
      if (!comment) return { ...cell, author: '', text: note.note, picture: null }
      const { author } = comment
      if (author && note.note.startsWith(`${author}:\n`))
        return { ...cell, author, text: note.note.slice(author.length + 2) }
      // A thread's id still identifies it when the first line was edited away.
      return { ...cell, author: author.startsWith('tc=') ? author : '', text: note.note }
    })
    noteStates.push({ sheetId, notes })
  }
  return noteStates
}

/** How many threaded comments (their note's author is `tc={id}`) a save turns into ordinary
 *  notes, as their words were edited. */
export function editedThreads(
  file: Pick<WorkbookFile, 'sheets'>,
  noteStates: readonly WorkbookNoteState[],
): number {
  const inFile = (author: string, text: string) =>
    file.sheets.some(({ comments }) => comments.some((c) => c.author === author && c.text === text))
  return noteStates
    .flatMap(({ notes }) => notes)
    .filter(({ author, text }) => author.startsWith('tc=') && !inFile(author, text)).length
}
