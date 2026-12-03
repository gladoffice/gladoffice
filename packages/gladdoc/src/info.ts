// SPDX-License-Identifier: Apache-2.0
// A .gladdoc's Info (docs/format/gladdoc.md, Info; docs/spec/document-info.md) without decoding
// the document: `info` over the values `docProps/core.xml` still holds, and Word's subject,
// category and company.
import { lfEntries } from '@gladoffice/gladformat'
import type { DocInfo } from '@gladoffice/ooxml-repair/doc-info-fields'
import { storedDocInfo } from '@gladoffice/ooxml-repair/doc-info-lift'
import { isTextEntry, readChecked } from './check'
import { dec, packagePart } from './opc'
import { parseXml } from './xml'
import type { GladdocFiles } from './index'

/** The document's Info; throws GladdocError as the reader does on a bad document.json. */
export function readGladdocInfo(entries: GladdocFiles): DocInfo {
  const files = lfEntries(entries, isTextEntry)
  const doc = readChecked(files)
  const rels = files.get('rels.txt')
  const lines = rels ? dec(rels).split('\n') : []
  const root = (short: string, usual: string) => {
    const entry = 'parts/' + (packagePart(lines, short) ?? usual)
    const bytes = files.get(entry)
    return bytes ? parseXml(dec(bytes), entry) : undefined
  }
  return storedDocInfo(
    doc.info,
    root('core-properties', 'docProps/core.xml'),
    root('extended-properties', 'docProps/app.xml'),
  )
}
