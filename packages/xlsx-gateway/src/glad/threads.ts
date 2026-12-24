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

/** The workbook's lists of people; Excel writes one. */
async function people(pkg: Pick<MutableNotePackage, 'has' | 'readText'>) {
  const lists = []
  const rels = (await pkg.has(WORKBOOK_RELS)) ? await pkg.readText(WORKBOOK_RELS) : ''
  for (const rel of readRelationships(rels)) {
    const path = rel.type === PERSON_TYPE && resolveRelTarget('xl/workbook.xml', rel.target)
    if (!path || !(await pkg.has(path))) continue
    const xml = await pkg.readText(path)
    lists.push({ rel, path, xml, list: xmlElements(xml, NAMESPACES, ['personList', 'person']) })
  }
  return lists
}

/** By package, the author of a copied thread's note → the one of the thread it was copied from:
 *  the editor knows a copied sheet's notes by those. */
const copies = new WeakMap<object, Map<string, string>>()
export function rememberThreadCopies(pkg: object, ids: ReadonlyMap<string, string>): void {
  const known = copies.get(pkg) ?? new Map<string, string>()
  for (const [from, to] of ids) known.set(`tc=${to}`, known.get(`tc=${from}`) ?? `tc=${from}`)
  copies.set(pkg, known)
}

interface Remark {
  readonly text: string
  readonly writer: string
}

/** What an edited mirror says as an ordinary note: without the notice, and with a writer's name
 *  before a reply only where its words are exactly theirs, and signed only with the first
 *  comment's words whole. Between the replies the mirror has "Reply:", in the language of the
 *  Excel that wrote it. */
function asNote(edited: string, mirror: string, root: Remark, replies: readonly Remark[]) {
  const whole = lines(mirror)
  const start = whole.indexOf(`\n    ${lines(root.text)}`) + 5
  if (start < 5) return { author: '', text: edited }
  const told = edited.startsWith(whole.slice(0, start)) ? edited.slice(start) : edited
  const mark = /^\n[^\n]+\n {4}/.exec(whole.slice(start + lines(root.text).length))?.[0]
  const [first = '', ...rest] = mark ? told.split(mark) : [told]
  const left = [...replies]
  const said = rest.map((text) => {
    const theirs = replies.filter((reply) => sameWords(reply.text, text))
    const sure =
      new Set(theirs.map(({ writer }) => writer)).size === 1 ||
      theirs.length === rest.filter((other) => sameWords(other, text)).length
    const at = sure ? left.findIndex((reply) => sameWords(reply.text, text)) : -1
    const writer = at < 0 ? '' : left.splice(at, 1)[0]!.writer
    return writer ? `\n${writer}: ${text}` : mark + text
  })
  return { author: sameWords(first, root.text) ? root.writer : '', text: first + said.join('') }
}

/// Makes a sheet's notes say what becomes of its threads, before upstream's writer looks at
/// them by cell: an untouched thread goes to its note's cell with its replies; an edited one
/// becomes an ordinary note, since a thread's words are signed and nobody else may change them;
/// any other note on a thread's cell stands in its place.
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
    (await people(pkg))
      .flatMap(({ list }) => list)
      .map(({ attributes }) => [attributes.get('id'), attributes.get('displayName') ?? '']),
  )
  const remark = ({ text, attributes }: XmlElementSpan): Remark => ({
    text,
    writer: names.get(attributes.get('personId')) ?? '',
  })
  const mirrors = [...legacy].filter(([, entry]) => roots.has(entry.author))
  const left = new Set(mirrors.map(([, entry]) => entry))
  const cells = new Map<string, string>()

  const settled = notes.map((note): SheetNote => {
    if (note.thread !== undefined) return note
    const mirror = [...left].find(({ author }) =>
      [author, copies.get(pkg)?.get(author)].includes(note.author),
    )
    if (!mirror) return { ...note, thread: null }
    left.delete(mirror)
    if (sameWords(mirror.text, note.text)) {
      cells.set(mirror.author, cellRef(note))
      return { ...note, ...mirror }
    }
    const replies = threads.filter(
      (one) => one.attributes.has('parentId') && rootOf(one) === mirror.author,
    )
    const root = remark(roots.get(mirror.author)!)
    return { ...note, ...asNote(note.text, mirror.text, root, replies.map(remark)), thread: null }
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
  const types = await pkg.readText(CONTENT_TYPES)
  const parts = new PartNames(await pkg.paths())
  const named = new Set<string>()
  for (const { partName, contentType } of readOverrides(types)) {
    const path = contentType === THREADS_CONTENT ? parts.override(partName) : undefined
    const xml = path === undefined ? '' : await pkg.readText(path)
    for (const [, id] of xml.matchAll(/person[iI]d\s*=\s*["']([^"']*)/g)) named.add(id!)
  }
  for (const { rel, path, xml, list } of await people(pkg)) {
    const gone = list.filter(({ attributes }) => !named.has(attributes.get('id') ?? ''))
    if (gone.length === 0) continue
    touchedEntries.add(path)
    if (gone.length < list.length) {
      pkg.write(path, withoutSpans(xml, gone))
      continue
    }
    pkg.remove(path)
    const rels = await pkg.readText(WORKBOOK_RELS)
    const own = readRelationships(rels).filter((one) => one.id === rel.id)
    pkg.write(WORKBOOK_RELS, withoutSpans(rels, own))
    pkg.write(CONTENT_TYPES, removePartOverride(await pkg.readText(CONTENT_TYPES), path))
    touchedEntries.add(WORKBOOK_RELS).add(CONTENT_TYPES)
  }
}
