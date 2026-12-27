// SPDX-License-Identifier: Apache-2.0
// Footnotes and endnotes: what our page draws of them beyond upstream's reader, and ids in
// reference order (docs/spec/docs-source-roundtrip.md, Writer hygiene).
import type JSZip from 'jszip'
import { parseNotesXml, type NoteKind, type NoteParagraphReader } from '../notes'
import { drawingSize } from './drawing-images'
import type { NoteInfo, NoteRun, Run } from '../types'
import { escapeXmlAttr } from '../xml-utils'
import { emptyFieldLabel } from './field-code'
import { leftOutPieces, markLeftOut, type DisplayStyles } from './left-out-text'
import { firstElement } from './values'

export function separatorOf(paras: string[], read: NoteParagraphReader) {
  return paras.map((xml) => {
    const { styleId, spacing } = read(xml)
    const pictureHeights = xml.split(/<w:(?:br|cr)\b[^>]*>/).map((line) => {
      let height = 0
      for (const [image] of line.matchAll(/<wp:inline\b.*?<\/wp:inline>/gs))
        height = Math.max(height, drawingSize(image).heightPx ?? 0)
      return height
    })
    return { styleId, spacing, pictureHeights }
  })
}

/** the note's display run, raised, lowered or hidden as the run it was read from, an empty field labelled */
export function withRaise(note: NoteRun, run: Run): NoteRun {
  const vertAlign = run.effective?.vertAlign
  const label = emptyFieldLabel(run)
  return {
    ...note,
    ...(run.link?.href ? { href: run.link.href } : {}),
    ...(vertAlign ? { vertAlign } : {}),
    ...(run.vanish ? { hidden: true } : {}),
    ...(label ? { label } : {}),
  }
}

/** the notes with what an export leaves out of their texts */
export function withLeftOut(
  notes: NoteInfo[],
  xml: string,
  kind: NoteKind,
  styles?: DisplayStyles,
): NoteInfo[] {
  const paragraphs = /<w:p(?:\s[^>]*)?\/>|<w:p[\s>][\s\S]*?<\/w:p>/g
  const marked = parseNotesXml(
    xml.replace(paragraphs, (para) => markLeftOut(para, styles)),
    kind,
  )
  return notes.map((note, i) => {
    const leftOut = leftOutPieces(marked[i]!.text)
    return leftOut ? { ...note, leftOut } : note
  })
}

/** the paragraph's own w:ind, which wins over its style's */
export function directIndent(pXml: string): Pick<NoteInfo, 'indent'> {
  const ind = /<w:ind\s[^>]*>/.exec(firstElement(pXml, 'w:pPr'))?.[0]
  const twips = (attr: string): number | undefined => {
    const value = ind && new RegExp(`\\bw:${attr}=["'](-?\\d+)["']`).exec(ind)?.[1]
    return value ? Number(value) : undefined
  }
  const leftTwips = twips('left') ?? twips('start')
  const hanging = twips('hanging')
  const firstLineTwips = hanging !== undefined ? -hanging : twips('firstLine')
  if (leftTwips === undefined && firstLineTwips === undefined) return {}
  return {
    indent: {
      ...(leftTwips !== undefined ? { leftTwips } : {}),
      ...(firstLineTwips !== undefined ? { firstLineTwips } : {}),
    },
  }
}

export function separatorIds(xml: string, kind: NoteKind) {
  const ids: number[] = []
  const structuralRe = new RegExp(`<w:${kind}\\s[^>]*w:type=[^>]*>`, 'g')
  for (const tag of xml.match(structuralRe) ?? []) {
    const id = /w:id=(?:"(-?\d+)"|'(-?\d+)')/.exec(tag)
    if (id) ids.push(Number(id[1] ?? id[2]))
  }
  return ids
}

/** the entry's opening tag with its w:id set to `id` */
function withEntryId(xml: string, id: string): string {
  return xml.replace(
    /^(<w:(?:foot|end)note\b[^>]*?\bw:id=)(?:"[^"]*"|'[^']*')/,
    (_m, head: string) => `${head}"${escapeXmlAttr(id)}"`,
  )
}

/**
 * LibreOffice pairs each footnote or endnote reference with the note of the same rank by
 * id, not with the note of that id: a note inserted before older ones (and given the next
 * free id) showed an older note's text. This returns new ids that follow the references in
 * `documentXml` (unreferenced notes last), numbered after the structural entries (Word's
 * separators are -1 and 0, so notes start at 1), or null when the ids already follow them.
 */
export function noteIdsInReferenceOrder(
  kind: NoteKind,
  notes: NoteInfo[],
  documentXml: string,
  reserved: number[],
): Map<string, string> | null {
  const ids = notes.map((n) => n.id)
  if (ids.some((id) => !/^-?\d+$/.test(id)) || new Set(ids).size !== ids.length) return null
  const known = new Set(ids)
  const referenced: string[] = []
  const seen = new Set<string>()
  const refRe = new RegExp(`<w:${kind}Reference\\b[^>]*?\\bw:id=(?:"([^"]*)"|'([^']*)')`, 'g')
  for (const m of documentXml.matchAll(refRe)) {
    const id = m[1] ?? m[2]
    if (known.has(id) && !seen.has(id)) {
      seen.add(id)
      referenced.push(id)
    }
  }
  const byNumber = (a: string, b: string) => Number(a) - Number(b)
  const wanted = [...referenced, ...ids.filter((id) => !seen.has(id)).sort(byNumber)]
  const ranked = [...ids].sort(byNumber)
  const base = Math.max(0, ...reserved)
  if (!ids.some((id) => reserved.includes(Number(id))) && wanted.every((id, i) => id === ranked[i]))
    return null
  return new Map(wanted.map((id, i) => [id, String(base + 1 + i)]))
}

/** the notes are the part's own entries, in order and with the same text: nothing to write */
function notesUnchanged(kind: NoteKind, notes: NoteInfo[], originalXml: string): boolean {
  const entries = parseNotesXml(originalXml, kind)
  return (
    entries.length === notes.length &&
    entries.every(
      (e, i) =>
        e.id === notes[i].id &&
        e.text === notes[i].text &&
        !notes[i].origin &&
        !notes[i].revisionsResolved?.length,
    )
  )
}

/** the ids of the `kind` references in `xml` rewritten (old id to new id) */
function renumberReferences(
  xml: string,
  kind: NoteKind,
  newIds: ReadonlyMap<string, string>,
): string {
  return xml.replace(
    new RegExp(`(<w:${kind}Reference\\b[^>]*?\\bw:id=)(?:"([^"]*)"|'([^']*)')`, 'g'),
    (whole, head: string, dq?: string, sq?: string) => {
      const id = newIds.get(dq ?? sq ?? '')
      return id === undefined ? whole : `${head}"${id}"`
    },
  )
}

/** the part's notes with their new ids, in the order of those */
function renumberEntries(xml: string, kind: NoteKind, newIds: ReadonlyMap<string, string>): string {
  const entries: { id: number; xml: string }[] = []
  const rest = xml.replace(
    new RegExp(`<w:${kind}\\s(?![^>]*w:type=)[^>]*[^/>]>[\\s\\S]*?</w:${kind}>`, 'g'),
    (entry) => {
      const id = newIds.get(/\bw:id=(["'])(.*?)\1/.exec(entry)?.[2] ?? '')
      if (id === undefined) return entry
      entries.push({ id: Number(id), xml: withEntryId(entry, id) })
      return ''
    },
  )
  const sorted = entries.sort((a, b) => a.id - b.id).map((e) => e.xml)
  return rest.replace(`</w:${kind}s>`, () => `${sorted.join('')}</w:${kind}s>`)
}

/**
 * The written notes parts once the body is final: ids follow the references, and a part whose
 * notes did not change keeps its bytes. Returns the body with its references renumbered.
 */
export async function settleNotes(
  documentXml: string,
  parts: { kind: NoteKind; path: string; xml: string }[],
  notesOf: Record<NoteKind, NoteInfo[] | undefined>,
  zip: JSZip,
  separators?: Record<NoteKind, number[]>,
): Promise<string> {
  for (const part of parts) {
    const { kind } = part
    const notes = notesOf[kind] ?? []
    const originalXml = (await zip.file(part.path)?.async('string')) ?? null
    const newIds = noteIdsInReferenceOrder(kind, notes, documentXml, separators?.[kind] ?? [])
    if (newIds) {
      documentXml = renumberReferences(documentXml, kind, newIds)
      part.xml = renumberEntries(part.xml, kind, newIds)
    } else if (originalXml !== null && notesUnchanged(kind, notes, originalXml))
      part.xml = originalXml
    const declaration = /^<\?xml[^>]*\?>\s*/.exec(originalXml ?? '')?.[0]
    if (declaration) part.xml = part.xml.replace(/^<\?xml[^>]*\?>\s*/, () => declaration)
  }
  return documentXml
}
