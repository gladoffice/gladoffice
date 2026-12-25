// SPDX-License-Identifier: Apache-2.0
// Apart from changes-outside.ts, which the page loads at once: this needs the zip reader.
import JSZip from 'jszip'
import type { RevisionXmlMode } from '../revision-xml'
import { placeOf, settleInBody, settleXml } from './changes-outside'

/**
 * The file with those changes settled, but for the places `kept` names (what a session has edited);
 * null when it holds none of them. Parts without a change keep their bytes.
 */
export async function settleOutside(
  bytes: Uint8Array,
  mode: RevisionXmlMode,
  kept = '',
): Promise<Uint8Array | null> {
  const zip = await JSZip.loadAsync(bytes)
  let changed = false
  for (const file of Object.values(zip.files)) {
    const body = /^word\/document\d*\.xml$/.test(file.name)
    const place = placeOf(file.name)
    if (!body && (!place || kept.includes(place))) continue
    const xml = await file.async('string')
    const settled = body ? settleInBody(xml, mode, kept) : settleXml(xml, mode)
    if (settled === xml) continue
    zip.file(file.name, settled, { date: file.date })
    changed = true
  }
  return changed ? zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }) : null
}
