// SPDX-License-Identifier: Apache-2.0
// Apart from changes-outside.ts, which the page loads at once: this needs the zip reader.
import JSZip from 'jszip'
import type { RevisionXmlMode } from '../revision-xml'
import { placeOf, settleInBody, settleXml } from './changes-outside'
import { replaceInPart, type FindHits } from './replace-text'

/**
 * The file with the body (`place` null) and the parts outside it changed, but for the places `kept`
 * names (what a session has edited); null when nothing changes. A part left alone keeps its bytes.
 */
async function rewriteOutside(
  bytes: Uint8Array,
  kept: string,
  change: (xml: string, place: string | null) => string,
): Promise<Uint8Array | null> {
  const zip = await JSZip.loadAsync(bytes)
  let changed = false
  for (const file of Object.values(zip.files)) {
    const body = /^word\/document\d*\.xml$/.test(file.name)
    const place = placeOf(file.name)
    if (!body && (!place || kept.includes(place))) continue
    const xml = await file.async('string')
    const next = change(xml, body ? null : place)
    if (next === xml) continue
    zip.file(file.name, next, { date: file.date })
    changed = true
  }
  return changed ? zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }) : null
}

export const settleOutside = (
  bytes: Uint8Array,
  mode: RevisionXmlMode,
  kept = '',
): Promise<Uint8Array | null> =>
  rewriteOutside(bytes, kept, (xml, place) =>
    place ? settleXml(xml, mode) : settleInBody(xml, mode, kept),
  )

/** Replace All in the headers, footers, notes, text boxes and nested tables of the file. */
export async function replaceOutside(
  bytes: Uint8Array,
  hits: FindHits,
  author?: string,
  kept = '',
): Promise<{ bytes: Uint8Array; count: number } | null> {
  let count = 0
  const next = await rewriteOutside(bytes, kept, (xml, place) => {
    if (place && !/^(?:header|footer|footnotes|endnotes)$/.test(place)) return xml
    const done = replaceInPart(xml, hits, author, !place)
    count += done.count
    return done.xml
  })
  return next && { bytes: next, count }
}
