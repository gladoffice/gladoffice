// SPDX-License-Identifier: Apache-2.0
import type JSZip from 'jszip'
import { countTrackedChangesXml } from '../revision-xml'

const PLACES =
  /^word\/(?:(header|footer|footnotes|endnotes|comments|styles|numbering)\d*|glossary\/document)\.xml$/

/**
 * How many tracked changes the file holds outside the body, by place: its headers, notes, comments,
 * style definitions. The editor lists and settles none.
 */
export async function changesOutsideBody(
  zip: JSZip,
): Promise<{ changesOutsideBody?: Record<string, number> }> {
  const out: Record<string, number> = {}
  for (const file of Object.values(zip.files)) {
    const part = PLACES.exec(file.name)
    const n = part ? countTrackedChangesXml(await file.async('string')) : 0
    if (!n) continue
    const place = part![1] ?? 'building blocks'
    out[place] = (out[place] ?? 0) + n
  }
  return Object.keys(out).length ? { changesOutsideBody: out } : {}
}
