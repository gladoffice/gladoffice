// SPDX-License-Identifier: Apache-2.0
// Notes and threaded comments of a block of cells moved with it.
import {
  setAttribute,
  spliceSpans,
  SPREADSHEETML_NAMESPACES,
  xmlElements,
} from '@gladoffice/ooxml-repair/opc'
import { decodeXlsxEscapes } from '../gateway/xlsx-escapes'
import { type SheetNote, type MutableNotePackage, columnName } from '../gateway/xlsx-notes'

export const THREADS_REL_TYPE =
  'http://schemas.microsoft.com/office/2017/10/relationships/threadedComment'

const THREADS_NAMESPACE = 'http://schemas.microsoft.com/office/spreadsheetml/2018/threadedcomments'

export const noteRef = (note: SheetNote) => `${columnName(note.column)}${note.row + 1}`

export const NOTE_SHAPES = /<v:shape\b(?![^>]*\/>)[\s\S]*?<\/v:shape>/g

/// Excel keeps a threaded comment twice: a note whose author is `tc={id}`, and the thread
/// in its own part. The thread and its replies follow the note's cell.
export async function moveThreads(
  pkg: MutableNotePackage,
  path: string,
  notes: readonly SheetNote[],
  touchedEntries: Set<string>,
): Promise<void> {
  const cells = new Map(notes.map((note) => [note.author, noteRef(note)]))
  const xml = await pkg.readText(path)
  const threads = xmlElements(xml, [THREADS_NAMESPACE], ['ThreadedComments', 'threadedComment'])
  const moved = spliceSpans(
    xml,
    threads.flatMap(({ start, contentStart, attributes }) => {
      const ref = cells.get(`tc=${attributes.get('parentId') ?? attributes.get('id')}`)
      if (ref === undefined) return []
      const text = setAttribute(xml.slice(start, contentStart), 'ref', ref)
      return [{ start, end: contentStart, text }]
    }),
  )
  if (moved === xml) return
  pkg.write(path, moved)
  touchedEntries.add(path)
}

/// Notes that only moved or went (a sort, an inserted row) keep their fonts and boxes: their
/// comments and shapes change cell in place. False, nothing written, when a note is new or edited.
export async function moveNotes(
  pkg: MutableNotePackage,
  commentsPath: string,
  vmlPath: string,
  notes: readonly SheetNote[],
): Promise<boolean> {
  const xml = await pkg.readText(commentsPath)
  const under = (...path: string[]) =>
    xmlElements(xml, SPREADSHEETML_NAMESPACES, ['comments', ...path])
  const authors = under('authors', 'author').map((author) => decodeXlsxEscapes(author.text))
  const left = [...notes]
  const moved = new Map<string, SheetNote>()
  const comments = under('commentList', 'comment').map((comment) => {
    const { start, end, contentStart, attributes } = comment
    const author = authors[Number(attributes.get('authorId'))] ?? ''
    const text = decodeXlsxEscapes(comment.text)
    const note = left.find((one) => one.author === author && one.text === text)
    if (!note) return { start, end, text: '' }
    left.splice(left.indexOf(note), 1)
    moved.set(attributes.get('ref') ?? '', note)
    const open = setAttribute(xml.slice(start, contentStart), 'ref', noteRef(note))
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
  pkg.write(commentsPath, spliceSpans(xml, comments))
  pkg.write(vmlPath, vml)
  return true
}
