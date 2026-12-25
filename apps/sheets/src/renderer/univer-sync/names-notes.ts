// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { FWorkbook } from '@univerjs/sheets/facade'
import type { WorkbookFile, WorkbookNoteState } from '../../shared/desktop-api'
import { isSheetRemoved, resolveDuplicateSource } from '../edit-journal'
import { type UniverRuntime, type LazyWorkbookState, journalSuppression } from '../univer-state'
import { engineChanged, engineHasFunction, fileNames } from '../formula-parser'

/** What no name may be (xlsx-defined-names.ts); Univer lets LOG10 pass as no cell. */
const RESERVED = /^([a-z]{1,3}\d+|r\d*c\d*|r|c|true|false)$/i

const { newDefinedNameBuilder } = FWorkbook.prototype
/** Univer's builder refuses a name spelled like a function or a sheet; Excel and Univer's engine
 *  take it. The builder judges the rest of it under another name. */
FWorkbook.prototype.newDefinedNameBuilder = function () {
  const builder = newDefinedNameBuilder.call(this)
  const { build } = builder
  builder.build = () => {
    const { name } = (builder as unknown as { _definedNameParam: { name: string } })
      ._definedNameParam
    const isFree =
      (engineHasFunction(name) || this.getSheetByName(name)) &&
      !this.getDefinedName(name) &&
      !RESERVED.test(name)
    if (isFree) builder.setName(`${name}__`)
    return { ...build.call(builder), name }
  }
  return builder
}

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
        fileNames.set(built.id, groups.get(defined.name.toLowerCase())!.length > 1)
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
    // The marker is only ever written for a comment that HAS an author, so its
    // shape is not evidence: an author-less note whose first line happens to
    // end in a colon ("Status:\nOn track") was read as author="Status" and lost
    // that line. Decide by provenance instead. A note still byte-identical to
    // the file's encoding is that file comment, so its author and text are
    // recovered exactly; anything else was written this session (the AI
    // set_note op and the note editor never write a marker) and is taken whole.
    const fileId = resolveDuplicateSource(state.editJournal, sheetId) ?? sheetId
    const comments = state.file.sheets.find((sheet) => sheet.id === fileId)?.comments ?? []
    const fromFile = new Map(
      comments.map((comment) => [fileNoteId(fileId, comment.row, comment.column), comment]),
    )
    // a copied sheet's notes have new ids: one that moved is known by its words
    const byWords = new Map(
      (fileId === sheetId ? [] : comments).map((comment) => [
        encodeNoteText(comment.author, comment.text),
        comment,
      ]),
    )
    const notes = worksheet.getNotes().map((note) => {
      const cell = { row: note.row, column: note.col }
      // the id outlives a move of the note; a note typed anew may have another one
      const comment =
        fromFile.get(note.id ?? '') ??
        byWords.get(note.note) ??
        fromFile.get(fileNoteId(fileId, note.row, note.col)) ??
        // a thread's name is its own, so it tells an edited note of a copied sheet too
        comments.find(
          ({ author }) => author.startsWith('tc=') && note.note.startsWith(`${author}:\n`),
        )
      // Untouched since the load: that IS the file comment, so take it exactly.
      if (comment && encodeNoteText(comment.author, comment.text) === note.note) {
        return { ...cell, author: comment.author, text: comment.text }
      }
      // Edited in this session. The note editor rewrites the string in place, so
      // an authored note still carries its "Author:\n" prefix and the author
      // must not be folded into the text; split it off the known author rather
      // than by shape, so a label like "Status:" is never mistaken for one.
      if (comment && comment.author && note.note.startsWith(`${comment.author}:\n`)) {
        return { ...cell, author: comment.author, text: note.note.slice(comment.author.length + 2) }
      }
      // the line that names a thread is no name of a person: without it the note is still
      // that thread's, and the save says who wrote which words (threads.ts in the gateway)
      const thread = fromFile.get(note.id ?? '')?.author
      return { ...cell, author: thread?.startsWith('tc=') ? thread : '', text: note.note }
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
