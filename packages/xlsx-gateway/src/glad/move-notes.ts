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

export const NOTE_SHAPES = /<v:shape\b(?![^>]*\/>)[\s\S]*?<\/v:shape>/g

/// Upstream finds a sheet's notes, their threads and the threads' legacy entries by cell, so
/// what moved goes to its new cell first. `done` when no note is new or edited: the parts are
/// then written, and nothing is left to rewrite.
export async function followNotes(
  pkg: MutableNotePackage,
  parts: { comments: string | null; vml: string | null; threads: string | null },
  notes: readonly SheetNote[],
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

/// The notes of a sheet whose rows, columns or cells moved in a save that says nothing of its
/// notes (the CLI's): each goes with its cell, or with its deleted row.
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
    for (const mover of movers) at = at && mover(at.row, at.column)
    changed ||= at?.row !== from.row || at.column !== from.column
    return at ? [{ ...entry, row: at.row, column: at.column }] : []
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

/** A comments part written anew keeps the namespace of the old one, transitional or strict. */
export const asBefore = (old: string, xml: string) => {
  const namespace = /<comments\b[^>]*?\sxmlns="([^"]*)"/.exec(old)?.[1]
  return namespace ? xml.replace(/xmlns="[^"]*"/, () => `xmlns="${namespace}"`) : xml
}

/// Notes that only moved or went (a sort, an inserted row) keep their fonts and boxes: their
/// comments and shapes change cell in place. False, nothing written, when a note is new or edited.
async function moveNotes(
  pkg: MutableNotePackage,
  commentsPath: string,
  vmlPath: string,
  notes: readonly SheetNote[],
): Promise<boolean> {
  const xml = await pkg.readText(commentsPath)
  const under = (...path: string[]) =>
    xmlElements(xml, SPREADSHEETML_NAMESPACES, ['comments', ...path])
  const writers = under('authors', 'author')
  const authors = writers.map((author) => decodeXlsxEscapes(author.text))
  const signed = new Set<string>()
  const left = [...notes]
  // a comment holds more than its text in a strict file: where its box stands
  const texts = under('commentList', 'comment', 'text')
  const moved = new Map<string, SheetNote>()
  const comments = under('commentList', 'comment').map((comment) => {
    const { start, end, contentStart, attributes } = comment
    const text = (texts[0]?.start ?? end) < end ? texts.shift()!.text : ''
    const author = authors[Number(attributes.get('authorId'))] ?? ''
    const note = left.find((one) => one.author === author && sameWords(one.text, text))
    if (!note) return { start, end, text: '' }
    left.splice(left.indexOf(note), 1)
    signed.add(author)
    moved.set(attributes.get('ref') ?? '', note)
    const open = setAttribute(xml.slice(start, contentStart), 'ref', cellRef(note))
    return { start, end: contentStart, text: open }
  })
  let boxes = 0
  const vml = (await pkg.readText(vmlPath)).replace(NOTE_SHAPES, (shape) => {
    if (!shape.includes('ObjectType="Note"')) return shape
    const row = Number(/<x:Row>\s*(\d+)/.exec(shape)?.[1])
    const column = Number(/<x:Column>\s*(\d+)/.exec(shape)?.[1])
    const note = moved.get(`${columnName(column)}${row + 1}`)
    if (!note) return ''
    boxes += 1
    if (note.row === row && note.column === column) return shape
    const by = [note.column - column, 0, note.row - row, 0]
    return shape
      .replace(/<x:Row>[^<]*/, () => `<x:Row>${note.row}`)
      .replace(/<x:Column>[^<]*/, () => `<x:Column>${note.column}`)
      .replace(/(<x:Anchor>)([^<]*)/, (_match, open: string, marks: string) => {
        const shifted = marks.split(',').map((mark, i) => Math.max(0, Number(mark) + by[i % 4]!))
        return open + shifted.join(', ')
      })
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
