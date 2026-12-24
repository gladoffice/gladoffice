// SPDX-License-Identifier: Apache-2.0
// Footnotes and endnotes beyond upstream's: ids in reference order, direct indents and
// character styles (docs/spec/docs-source-roundtrip.md, docs-word-fidelity.md).
import { parseNotesXml, type NoteKind } from '../notes'
import type { NoteInfo, NoteRun, StyleDisplay } from '../types'
import { escapeXmlAttr } from '../xml-utils'

/** character styles by id (StyleInfo subset): a note run's w:rStyle formats it */
export type NoteCharStyles = ReadonlyMap<string, { display?: StyleDisplay }>

/** direct w:ind of the first note paragraph (hanging kept as a negative first line) */
export function noteDirectIndent(entryXml: string): NoteInfo['indent'] {
  const pPr = /<w:pPr>[\s\S]*?<\/w:pPr>/.exec(entryXml)?.[0]
  const ind = pPr && /<w:ind\s[^>]*\/?>/.exec(pPr)?.[0]
  if (!ind) return undefined
  const num = (attr: string): number | undefined => {
    const v = new RegExp(`\\bw:${attr}="(-?\\d+)"`).exec(ind)?.[1]
    return v === undefined ? undefined : parseInt(v, 10)
  }
  const left = num('left') ?? num('start')
  const hanging = num('hanging')
  const firstLine = hanging !== undefined ? -hanging : num('firstLine')
  if (left === undefined && firstLine === undefined) return undefined
  return {
    ...(left !== undefined ? { leftTwips: left } : {}),
    ...(firstLine !== undefined ? { firstLineTwips: firstLine } : {}),
  }
}

/** the run's character style fills what its own rPr leaves unset (Word: direct formatting wins) */
export function withCharStyle(run: NoteRun, rPr: string, style: StyleDisplay): void {
  const own = (tag: string) => new RegExp(`<w:${tag}\\b`).test(rPr)
  if (!own('b') && style.bold) run.bold = true
  if (!own('i') && style.italic) run.italic = true
  if (!own('u') && style.underline) run.underline = true
  if (!own('strike') && style.strike) run.strike = true
  if (!own('color') && style.color && style.color !== 'auto') run.color = style.color.toUpperCase()
  if (!own('sz') && style.sizeHalfPoints) run.sizeHalfPoints = style.sizeHalfPoints
  if (!own('rFonts') && style.fontAscii) run.fontAscii = style.fontAscii
  if (!own('caps') && !own('smallCaps') && style.caps && style.caps !== 'none')
    run.caps = style.caps
}

/** the entry's opening tag with its w:id set to `id` */
export function withEntryId(xml: string, entry: string, id: string): string {
  return xml.replace(
    new RegExp(`^(<${entry}\\b[^>]*?\\bw:id=)(?:"[^"]*"|'[^']*')`),
    (_m, head: string) => `${head}"${escapeXmlAttr(id)}"`,
  )
}

/**
 * LibreOffice pairs each footnote or endnote reference with the note of the same rank by
 * id, not with the note of that id: a note inserted before older ones (and given the next
 * free id) showed an older note's text. This returns new ids that follow the references in
 * `documentXml` (unreferenced notes last), numbered after the structural entries (Word's
 * separators are -1 and 0, so notes start at 1), or null when the ids already follow them
 * (docs/spec/docs-source-roundtrip.md, Writer hygiene).
 */
export function noteIdsInReferenceOrder(
  kind: NoteKind,
  notes: NoteInfo[],
  documentXml: string,
  originalXml: string | null,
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
  if (wanted.every((id, i) => id === ranked[i])) return null
  let base = 0
  const structuralRe = new RegExp(`<w:${kind}\\s[^>]*w:type=[^>]*>`, 'g')
  for (const tag of originalXml?.match(structuralRe) ?? []) {
    const id = /w:id=(?:"(-?\d+)"|'(-?\d+)')/.exec(tag)
    if (id) base = Math.max(base, Number(id[1] ?? id[2]))
  }
  return new Map(wanted.map((id, i) => [id, String(base + 1 + i)]))
}

/** the notes are the part's own entries, in order and with the same text: nothing to write */
export function notesUnchanged(kind: NoteKind, notes: NoteInfo[], originalXml: string): boolean {
  const entries = parseNotesXml(originalXml, kind)
  return (
    entries.length === notes.length &&
    entries.every((e, i) => e.id === notes[i].id && e.text === notes[i].text)
  )
}

/** Rewrite the ids of the `kind` references in `xml` (old id to new id). */
export function renumberNoteReferences(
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
