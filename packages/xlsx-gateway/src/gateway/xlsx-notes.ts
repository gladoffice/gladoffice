// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/// Legacy-comment (note) writer: replaces a worksheet's full comment set —
/// the comments part, the note shapes of the VML drawing Excel needs to show
/// them, the worksheet rels, the `<legacyDrawing>` element, and the
/// [Content_Types].xml entries. Non-note VML shapes (checkboxes, buttons)
/// survive a rewrite untouched. Relationships and content types are read and
/// written by span through @gladoffice/ooxml-repair/opc.

import {
  addDefault,
  addOverride,
  addRelationship,
  EMPTY_RELATIONSHIPS,
  readDefaultExtensions,
  readOverrides,
  readRelationships,
  setAttribute,
  spliceSpans,
  SPREADSHEETML_NAMESPACES,
  withoutSpans,
  xmlElements,
} from '@gladoffice/ooxml-repair/opc'
import { decodeXlsxEscapes, encodeXlsxEscapes } from './xlsx-escapes'
import { relativeTarget, relsPathFor, resolveRelTarget } from './xlsx-drawing-add'
import { ensureRelationshipNamespace } from './xlsx-namespace'
import { nextFreeRelationshipId } from './xlsx-sheets'

export class NoteEditError extends Error {}

export interface SheetNote {
  readonly row: number
  readonly column: number
  readonly author: string
  readonly text: string
}

interface MutableNotePackage {
  paths(): Promise<readonly string[]>
  has(path: string): Promise<boolean>
  readText(path: string): Promise<string>
  write(path: string, content: string): void
  add(path: string, content: string): void
  remove(path: string): void
}

const COMMENTS_REL_TYPE =
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments'
const VML_REL_TYPE =
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships/vmlDrawing'
const THREADS_REL_TYPE = 'http://schemas.microsoft.com/office/2017/10/relationships/threadedComment'
const THREADS_NAMESPACE = 'http://schemas.microsoft.com/office/spreadsheetml/2018/threadedcomments'
const COMMENTS_CONTENT_TYPE =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.comments+xml'
const CONTENT_TYPES_PATH = '[Content_Types].xml'

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function columnName(index: number): string {
  let label = ''
  for (let i = index; i >= 0; i = Math.floor(i / 26) - 1) {
    label = String.fromCharCode(65 + (i % 26)) + label
  }
  return label
}

function relTarget(relsXml: string, type: string): string | null {
  return readRelationships(relsXml).find((rel) => rel.type === type)?.target ?? null
}

async function nextFreePath(
  pkg: MutableNotePackage,
  template: (index: number) => string,
): Promise<string> {
  for (let index = 1; index < 10_000; index += 1) {
    const candidate = template(index)
    if (!(await pkg.has(candidate))) return candidate
  }
  throw new NoteEditError('No free part name for the comments part.')
}

const noteRef = (note: SheetNote) => `${columnName(note.column)}${note.row + 1}`

function buildCommentsXml(notes: readonly SheetNote[]): string {
  const authors: string[] = []
  const authorId = (author: string): number => {
    const existing = authors.indexOf(author)
    if (existing !== -1) return existing
    authors.push(author)
    return authors.length - 1
  }
  const comments = notes
    .map((note) => {
      return (
        `<comment ref="${noteRef(note)}" authorId="${authorId(note.author)}">` +
        `<text><t xml:space="preserve">${escapeXml(encodeXlsxEscapes(note.text))}</t></text></comment>`
      )
    })
    .join('')
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<comments xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    `<authors>${authors.map((author) => `<author>${escapeXml(encodeXlsxEscapes(author))}</author>`).join('')}</authors>` +
    `<commentList>${comments}</commentList></comments>`
  )
}

const VML_HEADER =
  '<xml xmlns:v="urn:schemas-microsoft-com:vml"' +
  ' xmlns:o="urn:schemas-microsoft-com:office:office"' +
  ' xmlns:x="urn:schemas-microsoft-com:office:excel">' +
  '<o:shapelayout v:ext="edit"><o:idmap v:ext="edit" data="1"/></o:shapelayout>' +
  '<v:shapetype id="_x0000_t202" coordsize="21600,21600" o:spt="202"' +
  ' path="m,l,21600r21600,l21600,xe">' +
  '<v:stroke joinstyle="miter"/><v:path gradientshapeok="t" o:connecttype="rect"/>' +
  '</v:shapetype>'

const FIRST_NOTE_SHAPE_ID = 1025

function nextShapeId(vmlXml: string): number {
  let next = FIRST_NOTE_SHAPE_ID
  for (const match of vmlXml.matchAll(/\bid="_x0000_s(\d+)"/g)) {
    const id = Number(match[1])
    if (id >= next) next = id + 1
  }
  return next
}

function noteShape(note: SheetNote, index: number, firstId: number): string {
  // Anchor: from one column right of the cell, spanning ~3 columns / 4 rows.
  const anchor = [note.column + 1, 15, note.row, 2, note.column + 4, 15, note.row + 4, 2].join(',')
  return (
    `<v:shape id="_x0000_s${firstId + index}" type="#_x0000_t202"` +
    ' style="position:absolute;margin-left:80pt;margin-top:2pt;width:108pt;height:60pt;' +
    `z-index:${index + 1};visibility:hidden" fillcolor="#ffffe1" o:insetmode="auto">` +
    '<v:fill color2="#ffffe1"/><v:shadow on="t" color="black" obscured="t"/>' +
    '<v:path o:connecttype="none"/>' +
    '<v:textbox style="mso-direction-alt:auto"><div style="text-align:left"></div></v:textbox>' +
    '<x:ClientData ObjectType="Note"><x:MoveWithCells/><x:SizeWithCells/>' +
    `<x:Anchor>${anchor}</x:Anchor>` +
    '<x:AutoFill>False</x:AutoFill>' +
    `<x:Row>${note.row}</x:Row><x:Column>${note.column}</x:Column></x:ClientData>` +
    '</v:shape>'
  )
}

const NOTE_SHAPES = /<v:shape\b(?![^>]*\/>)[\s\S]*?<\/v:shape>/g

/// Drops every Note-typed shape, keeping other legacy objects verbatim.
function stripNoteShapes(vmlXml: string): string {
  return vmlXml.replace(NOTE_SHAPES, (shape) => (shape.includes('ObjectType="Note"') ? '' : shape))
}

function ensureContentTypeOverride(contentTypes: string, partName: string): string {
  const wanted = partName.toLowerCase()
  if (readOverrides(contentTypes).some((override) => override.partName.toLowerCase() === wanted))
    return contentTypes
  return addOverride(contentTypes, partName, COMMENTS_CONTENT_TYPE)
}

function ensureVmlDefault(contentTypes: string): string {
  if (readDefaultExtensions(contentTypes).has('vml')) return contentTypes
  return addDefault(contentTypes, 'vml', 'application/vnd.openxmlformats-officedocument.vmlDrawing')
}

function appendRel(relsXml: string, id: string, type: string, target: string): string {
  return addRelationship(relsXml, { id, type, target })
}

/// The first relationship of `type`, removed by its span.
function removeRel(relsXml: string, type: string): string {
  const found = readRelationships(relsXml).find((rel) => rel.type === type)
  return found ? withoutSpans(relsXml, [found]) : relsXml
}

/// CT_Worksheet order: legacyDrawing follows drawing and precedes these.
const AFTER_LEGACY_DRAWING =
  /<legacyDrawingHF\b|<picture\b|<oleObjects\b|<controls\b|<webPublishItems\b|<tableParts\b|<extLst\b/

function ensureLegacyDrawingElement(worksheetXml: string, rid: string): string {
  if (/<legacyDrawing\b/.test(worksheetXml)) return worksheetXml
  worksheetXml = ensureRelationshipNamespace(worksheetXml)
  const element = `<legacyDrawing r:id="${rid}"/>`
  const anchor = AFTER_LEGACY_DRAWING.exec(worksheetXml)
  if (anchor) {
    return worksheetXml.slice(0, anchor.index) + element + worksheetXml.slice(anchor.index)
  }
  const end = worksheetXml.lastIndexOf('</worksheet>')
  if (end === -1) throw new NoteEditError('Worksheet has no closing element.')
  return worksheetXml.slice(0, end) + element + worksheetXml.slice(end)
}

/// Excel keeps a threaded comment twice: a note whose author is `tc={id}`, and the thread
/// in its own part. The thread and its replies follow the note's cell.
async function moveThreads(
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
async function moveNotes(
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

/// Replaces the worksheet's whole comment set (empty list removes it).
export async function applySheetNotes(
  pkg: MutableNotePackage,
  worksheetPath: string,
  notes: readonly SheetNote[],
  touchedEntries: Set<string>,
): Promise<void> {
  const relsPath = relsPathFor(worksheetPath)
  const hasRels = await pkg.has(relsPath)
  let relsXml = hasRels ? await pkg.readText(relsPath) : EMPTY_RELATIONSHIPS
  const existingCommentsTarget = relTarget(relsXml, COMMENTS_REL_TYPE)
  const existingCommentsPath =
    existingCommentsTarget === null ? null : resolveRelTarget(worksheetPath, existingCommentsTarget)
  const existingVmlTarget = relTarget(relsXml, VML_REL_TYPE)
  const existingVmlPath =
    existingVmlTarget === null ? null : resolveRelTarget(worksheetPath, existingVmlTarget)
  let relsChanged = false

  if (notes.length === 0) {
    if (existingCommentsPath === null) return
    pkg.remove(existingCommentsPath)
    touchedEntries.add(existingCommentsPath)
    relsXml = removeRel(relsXml, COMMENTS_REL_TYPE)
    const contentTypes = await pkg.readText(CONTENT_TYPES_PATH)
    const wanted = existingCommentsPath.toLowerCase()
    const stripped = withoutSpans(
      contentTypes,
      readOverrides(contentTypes).filter((override) => override.partName.toLowerCase() === wanted),
    )
    if (stripped !== contentTypes) {
      pkg.write(CONTENT_TYPES_PATH, stripped)
      touchedEntries.add(CONTENT_TYPES_PATH)
    }
    if (existingVmlPath !== null && (await pkg.has(existingVmlPath))) {
      const remaining = stripNoteShapes(await pkg.readText(existingVmlPath))
      if (/<v:shape\b/.test(remaining)) {
        pkg.write(existingVmlPath, remaining)
      } else {
        pkg.remove(existingVmlPath)
        relsXml = removeRel(relsXml, VML_REL_TYPE)
        const worksheetXml = await pkg.readText(worksheetPath)
        const withoutLegacy = worksheetXml.replace(/<legacyDrawing\b[^>]*\/>/, '')
        if (withoutLegacy !== worksheetXml) {
          pkg.write(worksheetPath, withoutLegacy)
          touchedEntries.add(worksheetPath)
        }
      }
      touchedEntries.add(existingVmlPath)
    }
    pkg.write(relsPath, relsXml)
    touchedEntries.add(relsPath)
    return
  }

  const threads = relTarget(relsXml, THREADS_REL_TYPE)
  if (threads !== null)
    await moveThreads(pkg, resolveRelTarget(worksheetPath, threads), notes, touchedEntries)

  if (existingCommentsPath !== null && existingVmlPath !== null && (await pkg.has(existingVmlPath)))
    if (await moveNotes(pkg, existingCommentsPath, existingVmlPath, notes)) {
      touchedEntries.add(existingCommentsPath).add(existingVmlPath)
      return
    }

  // Comments part: rewrite in place, or allocate a fresh one. Only a part added here needs
  // a content type, so a text edit on existing parts never reads [Content_Types].xml.
  let partAdded = false
  let commentsPath = existingCommentsPath
  if (commentsPath === null) {
    partAdded = true
    commentsPath = await nextFreePath(pkg, (index) => `xl/comments${index}.xml`)
    const rid = nextFreeRelationshipId(relsXml)
    // relative to the worksheet's own folder (the package root for a root-level part)
    const target = relativeTarget(worksheetPath, commentsPath)
    relsXml = appendRel(relsXml, rid, COMMENTS_REL_TYPE, target)
    relsChanged = true
    pkg.add(commentsPath, buildCommentsXml(notes))
  } else {
    pkg.write(commentsPath, buildCommentsXml(notes))
  }
  touchedEntries.add(commentsPath)

  // VML part: keep foreign shapes, replace the note shapes.
  if (existingVmlPath !== null && (await pkg.has(existingVmlPath))) {
    const vml = stripNoteShapes(await pkg.readText(existingVmlPath))
    const end = vml.lastIndexOf('</xml>')
    if (end === -1) throw new NoteEditError(`${existingVmlPath} is not a VML drawing.`)
    const firstId = nextShapeId(vml)
    const shapes = notes.map((note, index) => noteShape(note, index, firstId)).join('')
    pkg.write(existingVmlPath, vml.slice(0, end) + shapes + vml.slice(end))
    touchedEntries.add(existingVmlPath)
  } else {
    partAdded = true
    const vmlPath = await nextFreePath(pkg, (index) => `xl/drawings/vmlDrawing${index}.vml`)
    const rid = nextFreeRelationshipId(relsXml)
    relsXml = appendRel(relsXml, rid, VML_REL_TYPE, relativeTarget(worksheetPath, vmlPath))
    relsChanged = true
    const shapes = notes.map((note, index) => noteShape(note, index, FIRST_NOTE_SHAPE_ID)).join('')
    pkg.add(vmlPath, `${VML_HEADER}${shapes}</xml>`)
    touchedEntries.add(vmlPath)
    const worksheetXml = await pkg.readText(worksheetPath)
    const withLegacy = ensureLegacyDrawingElement(worksheetXml, rid)
    if (withLegacy !== worksheetXml) {
      pkg.write(worksheetPath, withLegacy)
      touchedEntries.add(worksheetPath)
    }
  }

  if (partAdded) {
    const contentTypes = await pkg.readText(CONTENT_TYPES_PATH)
    const updatedTypes = ensureVmlDefault(ensureContentTypeOverride(contentTypes, commentsPath))
    if (updatedTypes !== contentTypes) {
      pkg.write(CONTENT_TYPES_PATH, updatedTypes)
      touchedEntries.add(CONTENT_TYPES_PATH)
    }
  }

  if (relsChanged) {
    if (hasRels) pkg.write(relsPath, relsXml)
    else pkg.add(relsPath, relsXml)
    touchedEntries.add(relsPath)
  }
}
