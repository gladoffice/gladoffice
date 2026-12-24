// SPDX-License-Identifier: Apache-2.0
/**
 * A `.glad` document's `info` (docs/format/glad.md, Info; docs/spec/document-info.md):
 * Document properties › Info, the common metadata and Office's subject, category and company.
 */
import { cutText } from '@gladoffice/platform/cut-text'
import {
  METADATA_FIELDS,
  METADATA_LIMITS,
  readMetadata,
  unwritable,
} from '@gladoffice/gladformat/metadata'
import {
  OFFICE_INFO_FIELDS,
  cleanDocInfo,
  type DocInfo,
} from '@gladoffice/ooxml-repair/doc-info-fields'

const isObject = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v)

/**
 * The document's `info` with malformed values left out (tolerant: `readMetadata` for the
 * common fields; Office's three as strings XML can hold, cut at 4,096 characters at a whole
 * character; any other key dropped);
 * an `info` that is not an object or has no field left drops the field.
 */
export function sanitizeInfo(raw: Record<string, unknown>): void {
  if (raw.info === undefined) return
  const i = raw.info
  let info: DocInfo = {}
  if (isObject(i)) {
    const common = Object.fromEntries(METADATA_FIELDS.flatMap((f) => (f in i ? [[f, i[f]]] : [])))
    info = readMetadata(common)
    for (const field of OFFICE_INFO_FIELDS) {
      const value = i[field]
      if (typeof value === 'string' && value && !unwritable(value))
        info[field] = cutText(value, METADATA_LIMITS.text)
    }
  }
  info = cleanDocInfo(info)
  if (Object.keys(info).length) raw.info = info
  else delete raw.info
}

/** `document.json`'s `info` entry: the fields with a value, in field order; none when empty. */
export function infoEntry(info: DocInfo | undefined): { info?: DocInfo } {
  const clean = info && cleanDocInfo(info)
  return clean && Object.keys(clean).length ? { info: clean } : {}
}
