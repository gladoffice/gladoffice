// SPDX-License-Identifier: Apache-2.0
// Apart from changes-outside.ts, which the page loads at once: this needs the zip reader.
import JSZip from 'jszip'
import { resolveMainDocumentPath } from '../parse-package'
import type { RevisionXmlMode } from '../revision-xml'
import { placeOf, settleInBody, settleXml } from './changes-outside'
import { replaceInPart, type FindHits } from './replace-text'
import { dropUnreachable } from './unreachable'

type Rewritten = Promise<{ bytes: Uint8Array; count: number } | null>

/**
 * The file with the body (`place` null) and the parts outside it changed, but for the places `kept`
 * names (what a session has edited), and the sum of the counts; null when nothing changes. A part
 * left alone keeps its bytes.
 */
async function rewriteOutside(
  bytes: Uint8Array,
  kept: string,
  change: (xml: string, place: string | null) => { xml: string; count: number },
): Rewritten {
  const zip = await JSZip.loadAsync(bytes)
  const docPath = (await resolveMainDocumentPath(zip))!
  const was = new JSZip()
  Object.assign(was.files, zip.files)
  let changed = false
  let count = 0
  for (const file of Object.values(zip.files)) {
    const body = file.name === docPath
    const place = placeOf(file.name)
    if (!body && (!place || kept.includes(place))) continue
    const xml = await file.async('string')
    const next = change(xml, body ? null : place)
    if (next.xml === xml) continue
    zip.file(file.name, next.xml, { date: file.date })
    changed = true
    count += next.count
  }
  if (!changed) return null
  // The next save sees this file as its original, with the old anchors already gone.
  await dropUnreachable(was, zip, docPath)
  return { bytes: await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }), count }
}

/** `whole`: the paragraphs of the body the editor holds as a whole */
export const settleOutside = (
  bytes: Uint8Array,
  mode: RevisionXmlMode,
  kept = '',
  whole?: ReadonlySet<string>,
): Rewritten =>
  rewriteOutside(bytes, kept, (xml, place) => ({
    xml: place ? settleXml(xml, mode) : settleInBody(xml, mode, kept, whole),
    count: 0,
  }))

/** Replace All in the headers, footers, notes, text boxes and nested tables of the file. */
export const replaceOutside = (
  bytes: Uint8Array,
  hits: FindHits,
  author?: string,
  kept = '',
): Rewritten =>
  rewriteOutside(bytes, kept, (xml, place) => {
    if (!place) return replaceInPart(xml, hits, author, true)
    return /^(?:header|footer|footnotes|endnotes)$/.test(place)
      ? replaceInPart(xml, hits, author)
      : { xml, count: 0 }
  })
