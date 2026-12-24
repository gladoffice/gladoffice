// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/// Surgical hyperlink editing for a worksheet part and its .rels sibling.
/// External targets live as TargetMode="External" relationships referenced by
/// r:id; internal anchors use the `location` attribute and need no rel.

import { placeSheetChild } from '../glad/sheet-children'
import {
  addRelationship,
  EMPTY_RELATIONSHIPS,
  readRelationships,
  withoutSpans,
} from '@gladoffice/ooxml-repair/opc'
import { nextFreeRelationshipIds } from './xlsx-sheets'

export { ensureRelationshipNamespace } from './xlsx-namespace'

export class HyperlinkEditError extends Error {}

export interface HyperlinkEdit {
  readonly row: number
  readonly column: number
  /// '#Sheet!A1' = internal anchor (leading '#' stripped into `location`);
  /// anything else = external URL; null removes the link.
  readonly target: string | null
}

export interface HyperlinkPatch {
  readonly worksheetXml: string
  /// null when the sheet had no rels file and still needs none.
  readonly relsXml: string | null
  readonly relsChanged: boolean
}

const HYPERLINK_REL_TYPE =
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink'

export function applyHyperlinkEdits(
  worksheetXml: string,
  relsXml: string | null,
  edits: readonly HyperlinkEdit[],
): HyperlinkPatch {
  // one pass over each part: a sheet may gain thousands of links in one save
  const targets = new Map(edits.map((edit) => [toA1(edit.row, edit.column), edit.target]))
  const unused = new Set<string>()
  let xml = worksheetXml.replace(
    /<hyperlink\b[^>]*?\bref="([^"]+)"[^>]*\/>/g,
    (element, ref: string) => {
      if (!targets.has(ref)) return element
      const relId = /\br:id="([^"]+)"/.exec(element)?.[1]
      if (relId !== undefined) unused.add(relId)
      return ''
    },
  )
  for (const [, relId] of xml.matchAll(/<hyperlink\b[^>]*?\br:id="([^"]+)"/g)) unused.delete(relId!)

  let rels = relsXml
  if (rels !== null && unused.size > 0) {
    // read as XML and removed by span (@gladoffice/ooxml-repair/opc): either quote, any
    // prefix, an end tag; a commented copy is never the one removed
    rels = withoutSpans(
      rels,
      readRelationships(rels).filter(({ id }) => id !== undefined && unused.has(id)),
    )
  }
  const external = [...targets].flatMap(([ref, target]) =>
    target === null || target.startsWith('#') ? [] : [{ ref, target }],
  )
  const relIds = new Map<string, string>()
  if (external.length > 0) {
    rels ??= EMPTY_RELATIONSHIPS
    nextFreeRelationshipIds(rels, external.length).forEach((id, index) =>
      relIds.set(external[index]!.ref, id),
    )
    // inside the root with its prefix, a self-closing root opened
    rels = addRelationship(
      rels,
      ...external.map(({ ref, target }) => ({
        id: relIds.get(ref)!,
        type: HYPERLINK_REL_TYPE,
        target,
        external: true,
      })),
    )
  }
  const elements = [...targets].map(([ref, target]) => {
    if (target === null) return ''
    return target.startsWith('#')
      ? `<hyperlink ref="${ref}" location="${escapeXmlAttribute(target.slice(1))}"/>`
      : `<hyperlink ref="${ref}" r:id="${relIds.get(ref)}"/>`
  })
  xml = insertHyperlinkElement(xml, elements.join(''))

  // An emptied section must go — Excel repairs `<hyperlinks/>` with no children.
  xml = xml.replace(/<hyperlinks>\s*<\/hyperlinks>/, '')
  return { worksheetXml: xml, relsXml: rels, relsChanged: rels !== relsXml }
}

function insertHyperlinkElement(xml: string, element: string): string {
  if (xml.includes('</hyperlinks>')) {
    return xml.replace('</hyperlinks>', () => `${element}</hyperlinks>`)
  }
  const section = `<hyperlinks>${element}</hyperlinks>`
  return placeSheetChild(xml, 'hyperlinks', section)
}

function toA1(row: number, column: number): string {
  let letters = ''
  let remaining = column + 1
  while (remaining > 0) {
    remaining -= 1
    letters = String.fromCharCode(65 + (remaining % 26)) + letters
    remaining = Math.floor(remaining / 26)
  }
  return `${letters}${row + 1}`
}

function escapeXmlAttribute(input: string): string {
  return input
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}
