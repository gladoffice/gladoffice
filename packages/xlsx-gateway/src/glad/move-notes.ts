// SPDX-License-Identifier: Apache-2.0
// Notes and threaded comments of a block of cells moved with it.
import {
  officeRelationshipKind,
  readRelationships,
  setAttribute,
  spliceSpans,
  SPREADSHEETML_NAMESPACES,
  xmlElements,
} from '@gladoffice/ooxml-repair/opc'
import { parseAddress } from '../domain/cell-address'
import { relsPathFor, resolveRelTarget } from '../gateway/xlsx-drawing-add'
import { decodeXlsxEscapes } from '../gateway/xlsx-escapes'
import {
  applySheetNotes,
  COMMENTS_REL_TYPE,
  cellRef,
  columnName,
  relTarget,
  type MutableNotePackage,
  type SheetNote,
} from '../gateway/xlsx-notes'
import type { StructuralOp } from '../gateway/xlsx-structure'
import { parseLegacyComments, type LegacyCommentEntry } from '../gateway/xlsx-threaded-comments'
import { cellMover } from './move-references'
import { moveOf } from './sheet-positions'
import { sameWords, settleThreads } from './threads'

/** A note and the cell its comment stands at in the file, where the save knows it. */
type PlacedNote = SheetNote & { readonly from?: string }

const NOTE_SHAPES = /<v:shape\b(?![^>]*\/>)[\s\S]*?<\/v:shape>/g

/// Upstream finds a sheet's notes, their threads and the threads' legacy entries by cell, so
/// what moved goes to its new cell first. `done` when no note is new or edited: the parts are
/// then written, and nothing is left to rewrite.
export async function followNotes(
  pkg: MutableNotePackage,
  parts: { comments: string | null; vml: string | null; threads: string | null },
  notes: readonly PlacedNote[],
  legacy: Map<string, LegacyCommentEntry>,
  touchedEntries: Set<string>,
): Promise<{ readonly notes: readonly SheetNote[]; readonly done: boolean }> {
  if (notes.length === 0) return { notes, done: false }
  if (parts.threads !== null && (await pkg.has(parts.threads)))
    notes = await settleThreads(pkg, parts.threads, notes, legacy, touchedEntries)
  if (parts.comments === null || parts.vml === null || !(await pkg.has(parts.vml)))
    return { notes, done: false }
  if (
    notes.some((note) => note.picture !== undefined) ||
    !(await moveNotes(pkg, parts.comments, parts.vml, notes))
  )
    return { notes, done: false }
  touchedEntries.add(parts.comments).add(parts.vml)
  return { notes, done: true }
}

/// The notes of a sheet whose rows, columns or cells moved: each goes with its cell, or with its
/// deleted row. The editor's own list of notes, where there is one, is written after it.
export async function moveSheetNotes(
  pkg: MutableNotePackage,
  worksheetPath: string,
  sheet: string,
  ops: readonly StructuralOp[],
  touchedEntries: Set<string>,
): Promise<void> {
  const movers = ops.flatMap((op) => {
    const move = moveOf(op, sheet)
    return move ? [cellMover(sheet, move)] : []
  })
  const relsPath = relsPathFor(worksheetPath)
  if (movers.length === 0 || !(await pkg.has(relsPath))) return
  const target = relTarget(await pkg.readText(relsPath), COMMENTS_REL_TYPE)
  const path = target === null ? null : resolveRelTarget(worksheetPath, target)
  if (path === null || !(await pkg.has(path))) return
  let changed = false
  const notes = [...parseLegacyComments(await pkg.readText(path))].flatMap(([ref, entry]) => {
    const from = parseAddress(ref)
    let at: { row: number; column: number } | null = from
    for (const mover of movers) {
      const to: ReturnType<typeof mover> = at && mover(at.row, at.column)
      // a block takes no note to another sheet
      if (!to || to.sheet === sheet) at = to
    }
    changed ||= at?.row !== from.row || at.column !== from.column
    return at ? [{ ...entry, row: at.row, column: at.column, from: ref }] : []
  })
  if (changed) await applySheetNotes(pkg, worksheetPath, notes, touchedEntries)
}

/// The relationship of the drawing that holds a sheet's note boxes: a header's pictures have a
/// drawing of the same type. The worksheet, which may be very large, is read only when in doubt.
export async function notesDrawing(
  pkg: MutableNotePackage,
  worksheetPath: string,
  relsXml: string,
  hasNotes: boolean,
) {
  const drawings = readRelationships(relsXml).filter(
    ({ type }) => officeRelationshipKind(type) === 'vmlDrawing',
  )
  if (drawings.length === 0 || (drawings.length === 1 && hasNotes)) return drawings[0]
  const xml = await pkg.readText(worksheetPath)
  const id = /<legacyDrawing\b[^>]*\br:id="([^"]+)"/.exec(xml)?.[1]
  return drawings.find((rel) => rel.id === id)
}

/** The comments of a part with their authors, and the elements that name those. */
function commentsOf(xml: string) {
  const under = (...path: string[]) =>
    xmlElements(xml, SPREADSHEETML_NAMESPACES, ['comments', ...path])
  const writers = under('authors', 'author')
  const authors = writers.map((author) => decodeXlsxEscapes(author.text))
  // a comment holds more than its text in a strict file: where its box stands
  const texts = under('commentList', 'comment', 'text')
  const written = under('commentList', 'comment').map((comment) => ({
    ...comment,
    ref: comment.attributes.get('ref') ?? '',
    author: authors[Number(comment.attributes.get('authorId'))] ?? '',
    text: (texts[0]?.start ?? comment.end) < comment.end ? texts.shift()!.text : '',
  }))
  return { writers, authors, written }
}

/** A comments part written anew keeps the root of the old one, transitional or strict, and with
 *  its fonts every comment that says the same, in the same cell or where a sort took it: `went`
 *  has the old cell of each with its new one. */
export const asBefore = (old: string, xml: string) => {
  const went = new Map<string, string>()
  const root = /<comments\b[^>]*?\sxmlns="[^>]*>/.exec(old)?.[0]
  if (!root) return { xml, went }
  const left = new Set(commentsOf(old).written.filter(({ prefix }) => !prefix))
  const anew = new Set(commentsOf(xml).written)
  const same = [true, false].flatMap((own) =>
    [...anew].flatMap((note) => {
      const { ref, author, text, attributes, start, end } = note
      const was = [...left].find(
        (one) => (!own || one.ref === ref) && one.author === author && sameWords(one.text, text),
      )
      if (!was) return []
      left.delete(was)
      anew.delete(note)
      went.set(was.ref, ref)
      const kept = setAttribute(old.slice(was.start, was.end), 'ref', ref)
      return [{ start, end, text: setAttribute(kept, 'authorId', attributes.get('authorId')) }]
    }),
  )
  return { xml: spliceSpans(xml, same).replace(/<comments\b[^>]*>/, () => root), went }
}

function cellOfBox(shape: string) {
  const row = Number(/<x:Row>\s*(\d+)/.exec(shape)?.[1])
  const column = Number(/<x:Column>\s*(\d+)/.exec(shape)?.[1])
  return { row, column, ref: `${columnName(column)}${row + 1}` }
}

/** The box moved with its note, as far as the note went. */
function boxAt(shape: string, note: { readonly row: number; readonly column: number }): string {
  const { row, column } = cellOfBox(shape)
  if (note.row === row && note.column === column) return shape
  const by = [note.column - column, 0, note.row - row, 0]
  return shape
    .replace(/<x:Row>[^<]*/, () => `<x:Row>${note.row}`)
    .replace(/<x:Column>[^<]*/, () => `<x:Column>${note.column}`)
    .replace(/(<x:Anchor>)([^<]*)/, (_match, open: string, marks: string) => {
      const shifted = marks.split(',').map((mark, i) => Math.max(0, Number(mark) + by[i % 4]!))
      return open + shifted.join(', ')
    })
}

/** The boxes of a drawing's notes by the cells their notes `went` to; an edited note, which is
 *  not in there, finds the box of its cell. One the caller knows to be new does not take the box
 *  of the deleted note that was in its cell. */
export function boxesOf(
  vml: string,
  went: ReadonlyMap<string, string>,
  notes: readonly (SheetNote & { readonly isNew?: boolean | undefined })[],
): Map<string, string> {
  const taken = new Set(notes.filter(({ isNew }) => isNew).map(cellRef))
  const boxes = (vml.match(NOTE_SHAPES) ?? [])
    .filter((shape) => shape.includes('ObjectType="Note"'))
    .map((shape) => [cellOfBox(shape).ref, shape] as const)
  return new Map([
    ...boxes.filter(([ref]) => !went.has(ref) && !taken.has(ref)),
    ...boxes.flatMap(([ref, shape]) => {
      const to = went.get(ref)
      return to === undefined ? [] : [[to, boxAt(shape, parseAddress(to))] as const]
    }),
  ])
}

/// Notes that only moved or went (a sort, an inserted row) keep their fonts and boxes: their
/// comments and shapes change cell in place. Of notes with the same words the one of the
/// comment's own cell is taken, before any other. False, nothing written, when a note is new or edited.
async function moveNotes(
  pkg: MutableNotePackage,
  commentsPath: string,
  vmlPath: string,
  notes: readonly PlacedNote[],
): Promise<boolean> {
  const xml = await pkg.readText(commentsPath)
  const { writers, authors, written } = commentsOf(xml)
  const signed = new Set<string>()
  const moved = new Map<string, SheetNote>()
  const left = [...notes]
  for (const own of [true, false])
    for (const { ref, author, text } of written) {
      const at = left.findIndex(
        (note) =>
          (!own || (note.from ?? cellRef(note)) === ref) &&
          note.author === author &&
          sameWords(note.text, text),
      )
      if (at >= 0 && !moved.has(ref)) moved.set(ref, left.splice(at, 1)[0]!)
    }
  const comments = written.map(({ start, end, contentStart, ref, author }) => {
    const note = moved.get(ref)
    if (!note) return { start, end, text: '' }
    signed.add(author)
    const open = setAttribute(xml.slice(start, contentStart), 'ref', cellRef(note))
    return { start, end: contentStart, text: open }
  })
  let boxes = 0
  const vml = (await pkg.readText(vmlPath)).replace(NOTE_SHAPES, (shape) => {
    if (!shape.includes('ObjectType="Note"')) return shape
    const note = moved.get(cellOfBox(shape).ref)
    if (!note) return ''
    boxes += 1
    return boxAt(shape, note)
  })
  if (left.length > 0 || boxes !== notes.length) return false
  // the name of a deleted note's writer goes too; its place in the list stays, as the others count
  const names = writers.flatMap(({ start, end }, at) =>
    signed.has(authors[at]!) || comments.every(({ text }) => text !== '')
      ? []
      : [{ start, end, text: xml.slice(start, end).replace(/>[^<]*</, () => '><') }],
  )
  pkg.write(commentsPath, spliceSpans(xml, [...names, ...comments]))
  pkg.write(vmlPath, vml)
  return true
}
