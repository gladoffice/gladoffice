// SPDX-License-Identifier: Apache-2.0
/**
 * A `.glad` document's `info` (docs/format/glad.md, Info; docs/spec/document-info.md):
 * Document properties › Info, the common metadata and Office's subject, category and company.
 */
import {
  METADATA_FIELDS,
  METADATA_LIMITS,
  readMetadata,
  splitKeywords,
  withLegacyAuthor,
} from '@gladoffice/gladformat/metadata'
import {
  OFFICE_INFO_FIELDS,
  cleanDocInfo,
  type DocInfo,
} from '@gladoffice/ooxml-repair/doc-info-fields'

const isObject = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v)

/**
 * Minor 0's names moved into the fields that replaced them, in place: `author` (split at
 * `;`) into `authors`, `keywords` as one string into a list, `comments` into `description`
 * (a newer field already there wins). Run before the checks, so a move is no reset.
 */
export function migrateInfo(raw: Record<string, unknown>): void {
  const i = raw.info
  if (!isObject(i)) return
  const { author, comments, ...info } = i
  if (typeof info.keywords === 'string') info.keywords = splitKeywords(info.keywords)
  if (info.description === undefined && typeof comments === 'string') info.description = comments
  if (typeof author === 'string' && (info.authors === undefined || Array.isArray(info.authors))) {
    const authors = Array.isArray(info.authors) ? info.authors : []
    info.authors = withLegacyAuthor({ authors }, author, 'author', { split: true }).authors
  }
  raw.info = info
}

/**
 * The document's `info` with malformed values left out (tolerant: `readMetadata` for the
 * common fields, Office's three as strings cut at 4,096 characters); an `info` that is not an
 * object or has no field left drops the field.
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
      if (typeof value === 'string' && value) info[field] = value.slice(0, METADATA_LIMITS.text)
    }
  }
  info = cleanDocInfo(info)
  if (Object.keys(info).length) raw.info = info
  else delete raw.info
}

/** what minor 0 had in `info`: these strings; every other field or shape is minor 1 */
const MINOR_0 = new Set<string>(['title', ...OFFICE_INFO_FIELDS])

/**
 * `document.json`'s entries for the document's Info: `info` with only the new fields (an
 * Info in minor 0's shape moved first) and the `minor` it needs (docs/format/glad.md,
 * Versions and extensions); none when it says nothing.
 */
export function infoEntries(info: DocInfo | undefined): { info?: DocInfo; minor?: 1 } {
  if (!info) return {}
  const raw: Record<string, unknown> = { info }
  migrateInfo(raw)
  const clean = cleanDocInfo(raw.info as DocInfo)
  const fields = Object.keys(clean)
  if (!fields.length) return {}
  return fields.some((field) => !MINOR_0.has(field)) ? { info: clean, minor: 1 } : { info: clean }
}
