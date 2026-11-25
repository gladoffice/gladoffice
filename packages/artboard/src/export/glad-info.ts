// SPDX-License-Identifier: Apache-2.0
/**
 * A `.glad` document's `info` (schema 5; docs/spec/document-info.md, Editors, and
 * docs/format/glad.md): Document properties › Info, the fields with a value.
 */
import { DOC_INFO_FIELDS, type DocInfo } from '@gladoffice/ooxml-repair/doc-info-fields'

/** a value longer than this is cut */
const MAX_LENGTH = 4096

/**
 * The document's `info` with malformed values left out: a field that is not a string or is
 * empty is dropped, an `info` that is not an object or has no field left drops the field.
 */
export function sanitizeInfo(raw: Record<string, unknown>): void {
  if (raw.info === undefined) return
  const i = raw.info as Record<string, unknown> | null
  const info: DocInfo = {}
  if (i && typeof i === 'object' && !Array.isArray(i))
    for (const field of DOC_INFO_FIELDS) {
      const value = i[field]
      if (typeof value === 'string' && value) info[field] = value.slice(0, MAX_LENGTH)
    }
  if (Object.keys(info).length) raw.info = info
  else delete raw.info
}

/** `info` that says nothing: absent or every field empty */
export const isEmptyInfo = (info: DocInfo | undefined): boolean =>
  !info || DOC_INFO_FIELDS.every((field) => !info[field])
