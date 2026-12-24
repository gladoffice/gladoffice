// SPDX-License-Identifier: Apache-2.0
// Threaded comments. Excel keeps each one twice: in the sheet's thread part with its replies,
// and as a note by `tc={id}` whose text repeats them behind a notice (the mirror), the only
// one our reader shows. The people who wrote or are mentioned stand in a list of the workbook.
import {
  readOverrides,
  readRelationships,
  setAttribute,
  spliceSpans,
  withoutSpans,
  xmlElements,
  type XmlElementSpan,
} from '@gladoffice/ooxml-repair/opc'
import { resolveRelTarget } from '../gateway/xlsx-drawing-add'
import { decodeXlsxEscapes } from '../gateway/xlsx-escapes'
import { cellRef, type MutableNotePackage, type SheetNote } from '../gateway/xlsx-notes'
import { removePartOverride } from '../gateway/xlsx-sheets'
import type { LegacyCommentEntry } from '../gateway/xlsx-threaded-comments'
import type { SavePackage } from './save-parts'
import { PartNames } from './xlsx-part-names'

const NAMESPACES = ['http://schemas.microsoft.com/office/spreadsheetml/2018/threadedcomments']
const PERSON_TYPE = 'http://schemas.microsoft.com/office/2017/10/relationships/person'
const WORKBOOK_RELS = 'xl/_rels/workbook.xml.rels'
const CONTENT_TYPES = '[Content_Types].xml'
const THREADS_CONTENT = 'application/vnd.ms-excel.threadedcomments+xml'

const lines = (text: string) =>
  decodeXlsxEscapes(text)
    .replace(/\r\n?/g, () => '\n')
    .trim()

/** Excel stores a note's line breaks as CR LF and rare characters as `_x000D_`; the editor's
 *  reader gives LF and leaves the escapes. */
export const sameWords = (one: string, other: string) => lines(one) === lines(other)

async function people(pkg: Pick<MutableNotePackage, 'has' | 'readText'>) {
  if (!(await pkg.has(WORKBOOK_RELS))) return null
  const rel = readRelationships(await pkg.readText(WORKBOOK_RELS)).find(
    (one) => one.type === PERSON_TYPE,
  )
  const path = rel && resolveRelTarget('xl/workbook.xml', rel.target)
  if (!path || !(await pkg.has(path))) return null
  const xml = await pkg.readText(path)
  return { rel, path, xml, list: xmlElements(xml, NAMESPACES, ['personList', 'person']) }
}

interface Remark {
  readonly text: string
  readonly writer: string
}

/** What an edited mirror says as an ordinary note: without the notice, and with the writer's
 *  name before each reply where the mirror has only "Reply:" (in the language of the Excel that
 *  wrote it). `kept`: something of the conversation is left. */
function asNote(edited: string, mirror: string, root: Remark, replies: readonly Remark[]) {
  const whole = lines(mirror)
  const at = whole.indexOf(`\n    ${lines(root.text)}`)
  if (at < 0) return { text: edited, kept: true }
  const start = at + 5
  const noticed = edited.startsWith(whole.slice(0, start))
  const told = noticed ? edited.slice(start) : edited
  const mark = /^\n[^\n]+\n {4}/.exec(whole.slice(start + lines(root.text).length))?.[0]
  const [first = '', ...rest] = mark ? told.split(mark) : [told]
  const said = rest.map((text, n) => {
    // after a reply was taken out or added, only its words tell whose one is
    const theirs =
      rest.length === replies.length
        ? [replies[n]!]
        : replies.filter((reply) => sameWords(reply.text, text))
    const [writer, other] = new Set(theirs.map((reply) => reply.writer))
    return writer && other === undefined ? `\n${writer}: ${text}` : mark + text
  })
  const kept = noticed || rest.length > 0 || told.includes(lines(root.text))
  return { text: first + said.join(''), kept }
}

/// Makes a sheet's notes say what becomes of its threads, before upstream's writer looks at
/// them by cell: an untouched thread goes to its note's cell with its replies; an edited one
/// becomes an ordinary note of its author that names who wrote each reply, since a thread's
/// words are signed and nobody else may change them; any other note on a thread's cell stands
/// in its place.
export async function settleThreads(
  pkg: MutableNotePackage,
  path: string,
  notes: readonly SheetNote[],
  legacy: Map<string, LegacyCommentEntry>,
  touchedEntries: Set<string>,
): Promise<readonly SheetNote[]> {
  const xml = await pkg.readText(path)
  const threads = xmlElements(xml, NAMESPACES, ['ThreadedComments', 'threadedComment'])
  const rootOf = ({ attributes }: XmlElementSpan) =>
    `tc=${attributes.get('parentId') ?? attributes.get('id')}`
  const roots = new Map(
    threads.filter((one) => !one.attributes.has('parentId')).map((one) => [rootOf(one), one]),
  )
  const names = new Map(
    (await people(pkg))?.list.map(({ attributes }) => [
      attributes.get('id'),
      attributes.get('displayName') ?? '',
    ]),
  )
  const remark = (one: XmlElementSpan | undefined): Remark => ({
    text: one?.text ?? '',
    writer: names.get(one?.attributes.get('personId')) ?? '',
  })
  const mirrors = [...legacy].filter(([, entry]) => roots.has(entry.author))
  const plain = new Set([...legacy.values()].map(({ author, text }) => `${author}\n${lines(text)}`))
  const cells = new Map<string, string>()

  const settled = notes.map((note): SheetNote => {
    if (note.thread !== undefined) return note
    const ref = cellRef(note)
    if (!note.author.startsWith('tc=')) {
      const here = legacy.get(ref)?.author ?? ''
      // upstream's callers name the thread's own author: an edit of theirs, which it writes
      const own = note.author !== '' && note.author === remark(roots.get(here)).writer
      return own && !plain.has(`${note.author}\n${lines(note.text)}`)
        ? note
        : { ...note, thread: null }
    }
    const find = (test: (entry: LegacyCommentEntry, at: string) => boolean) =>
      mirrors.find(([at, entry]) => !cells.has(entry.author) && test(entry, at))?.[1]
    const same = (entry: LegacyCommentEntry) => sameWords(entry.text, note.text)
    // the threads of a sheet copied in this save have new ids, which the editor cannot know
    const mirror =
      find((entry) => entry.author === note.author) ??
      find((entry, at) => at === ref && same(entry)) ??
      find(same) ??
      find((_entry, at) => at === ref)
    if (!mirror) return note
    if (same(mirror)) {
      cells.set(mirror.author, ref)
      return { ...note, ...mirror }
    }
    const root = remark(roots.get(mirror.author))
    const replies = threads
      .filter((one) => one.attributes.has('parentId') && rootOf(one) === mirror.author)
      .map(remark)
    const { text, kept } = asNote(note.text, mirror.text, root, replies)
    return { ...note, author: kept ? root.writer : '', text, thread: null }
  })

  for (const [, entry] of mirrors) {
    const ref = cells.get(entry.author)
    if (ref !== undefined) legacy.set(ref, entry)
  }
  const taken = new Set(cells.values())
  const moved = spliceSpans(
    xml,
    threads.flatMap((one) => {
      const { start, end, contentStart, attributes } = one
      const ref = cells.get(rootOf(one))
      if (ref === undefined)
        return taken.has(attributes.get('ref') ?? '') ? [{ start, end, text: '' }] : []
      const text = setAttribute(xml.slice(start, contentStart), 'ref', ref)
      return [{ start, end: contentStart, text }]
    }),
  )
  if (moved !== xml) {
    pkg.write(path, moved)
    touchedEntries.add(path)
  }
  return settled
}

/// The last step of a save that changed or removed threads: a person no thread names any more
/// leaves the workbook's list, and an empty list leaves the file.
export async function dropUnnamedPeople(
  pkg: SavePackage & { removedPaths(): readonly string[] },
  touchedEntries: Set<string>,
): Promise<void> {
  const changed = [...touchedEntries, ...pkg.removedPaths()]
  if (!changed.some((path) => /threadedcomment/i.test(path))) return
  const persons = await people(pkg)
  if (!persons) return
  const types = await pkg.readText(CONTENT_TYPES)
  const parts = new PartNames(await pkg.paths())
  const named = new Set<string>()
  for (const { partName, contentType } of readOverrides(types)) {
    const path = contentType === THREADS_CONTENT ? parts.override(partName) : undefined
    const xml = path === undefined ? '' : await pkg.readText(path)
    for (const [, id] of xml.matchAll(/person[iI]d\s*=\s*["']([^"']*)/g)) named.add(id!)
  }
  const gone = persons.list.filter(({ attributes }) => !named.has(attributes.get('id') ?? ''))
  if (gone.length === 0) return
  if (gone.length < persons.list.length) {
    pkg.write(persons.path, withoutSpans(persons.xml, gone))
    touchedEntries.add(persons.path)
    return
  }
  pkg.remove(persons.path)
  pkg.write(WORKBOOK_RELS, withoutSpans(await pkg.readText(WORKBOOK_RELS), [persons.rel!]))
  pkg.write(CONTENT_TYPES, removePartOverride(types, persons.path))
  touchedEntries.add(persons.path).add(WORKBOOK_RELS).add(CONTENT_TYPES)
}
