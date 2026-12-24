// SPDX-License-Identifier: Apache-2.0
// Ids a save gives out: revisions, drawings, media names (docs/spec/docs-source-roundtrip.md,
// Writer hygiene).
import type JSZip from 'jszip'
import { loadSha256Hex } from './sha256-hex'

// One sequence of new revision ids for every paragraph, never lowered: a sequence per paragraph
// gave two paragraphs of one save the same ids. A save raises it above its part's w:ids first.
let revisionIdSeq = 9000
export const nextRevisionId = (): string => String(++revisionIdSeq)
export function raiseRevisionIds(above: number): void {
  revisionIdSeq = Math.max(revisionIdSeq, above)
}
// a kept id is written once per save: a revision written in two parts (both sides of a
// control's edge, a paragraph split inside it) takes a new id for the second
const keptRevisionIds = new Set<string>()
export const startRevisionIds = (): void => keptRevisionIds.clear()

/** the id a kept revision is written with: its own the first time in a save, then a new one */
export function keptRevisionId(id: string | undefined): string {
  if (id === undefined || keptRevisionIds.has(id)) return nextRevisionId()
  keptRevisionIds.add(id)
  return id
}

/** wp:docPr/@id of a new picture or chart: from its bytes, in [DOCPR_ID_MIN, DOCPR_ID_MAX] */
const DOCPR_ID_MIN = 10000
/** a signed 32-bit int: LibreOffice and older Word read the id as one */
const DOCPR_ID_MAX = 0x7fffffff
/** the parts besides the body that hold drawings */
const STORY_PART = /^word\/(?:(?:header|footer)\d*|footnotes|endnotes|comments)\.xml$/

/**
 * wp:docPr/@id values the document's story parts already use (the body, headers, footers,
 * notes, comments), as `idPattern` finds them. Word wants them unique across the document.
 */
export async function usedDocPrIds(
  zip: JSZip,
  docPath: string,
  documentXml: string,
  idPattern: RegExp,
): Promise<Set<number>> {
  const used = new Set<number>()
  const read = (xml: string) => {
    for (const m of xml.matchAll(idPattern)) used.add(parseInt(m[2], 10))
  }
  read(documentXml)
  for (const [name, entry] of Object.entries(zip.files)) {
    if (entry.dir || name === docPath || !STORY_PART.test(name)) continue
    read(await entry.async('string'))
  }
  return used
}

/**
 * Ids for new drawings: taken from a hash of what the drawing shows (in DOCPR_ID_MIN to
 * DOCPR_ID_MAX), the next free one when that is taken, so that two edits adding different
 * pictures do not both take the same id the way a counter does (docs-source-roundtrip.md,
 * Writer hygiene).
 */
export function docPrIdAllocator(used: Set<number>): (hashHex: string) => number {
  const span = DOCPR_ID_MAX - DOCPR_ID_MIN + 1
  return (hashHex) => {
    let id = DOCPR_ID_MIN + (parseInt(hashHex.slice(0, 8), 16) % span)
    while (used.has(id)) id = id === DOCPR_ID_MAX ? DOCPR_ID_MIN : id + 1
    used.add(id)
    return id
  }
}

/** SHA-256 as hex, loaded by the first save that writes new parts (not at Docs' opening) */
let sha256Hex: ((bytes: Uint8Array) => string) | undefined

export async function loadHash(): Promise<void> {
  sha256Hex ??= await loadSha256Hex()
}

/** SHA-256 of bytes as hex (after loadHash) */
export function bytesHash(bytes: Uint8Array): string {
  return sha256Hex!(bytes)
}

/** SHA-256 of base64-encoded bytes as hex */
export function mediaHash(base64: string): string {
  return bytesHash(Uint8Array.from(atob(base64.replace(/\s+/g, '')), (c) => c.charCodeAt(0)))
}
