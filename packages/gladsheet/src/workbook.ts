// SPDX-License-Identifier: Apache-2.0
// workbook.json: the envelope of a .gladsheet (docs/format/gladsheet.md, workbook.json). Strict:
// an unknown field is refused with its path, a newer schema is refused, a newer minor of the
// same schema opens with the fields it does not know ignored (`@gladoffice/gladformat`'s
// version rule); `extensions` is kept verbatim. It holds nothing a save changes, so concurrent
// saves never conflict on it.
import { isObj, readInfoBlock, readVersion, safePath, stableJson } from '@gladoffice/gladformat'
import type { Metadata } from '@gladoffice/gladformat/metadata'
import { GladsheetError } from './errors'
import { GLADSHEET_MINOR, GLADSHEET_SCHEMA, INFO_MINOR, WORKBOOK_FIELDS } from './fields'
import { ID } from './ids'

export { GLADSHEET_MINOR, GLADSHEET_SCHEMA, INFO_MINOR, WORKBOOK_FIELDS }

interface WorkbookJson {
  format: 'gladsheet'
  schema: number
  /** the additions within `schema` the file uses; absent is 0 */
  minor?: number
  /** the workbook's name */
  name?: string
  /** the common metadata (docs/format/gladsheet.md, Info); minor 1 */
  info?: Metadata
  /** where the main part lives in the xlsx (`xl/workbook.xml`) */
  workbookPart: string
  /** the style name of the default cell format (cellXfs 0) */
  defaultStyle?: string
  /** the id of the sheet the workbook opens on, when it is not the first */
  activeSheet?: string
  /** data of other programs, kept verbatim (reverse-domain keys) */
  extensions?: Record<string, unknown>
}

const PATH = 'workbook.json'
const fail = (code: 'field' | 'schema', msg: string): never => {
  throw new GladsheetError(code, msg, PATH)
}

/** Whether a workbook is of a newer minor than this reader's: it opens read-only. */
export const isNewerMinor = (w: WorkbookJson): boolean => (w.minor ?? 0) > GLADSHEET_MINOR

/**
 * Parse and check workbook.json. A file of a newer minor opens with the fields this reader does
 * not know left out; at its own minor or lower an unknown field is an error with its path.
 */
export function readWorkbookJson(text: string): WorkbookJson {
  let v: unknown
  try {
    v = JSON.parse(text.replace(/^\uFEFF/, ''))
  } catch (error) {
    return fail('field', `not JSON (${(error as Error).message})`)
  }
  if (!isObj(v)) return fail('field', 'not a JSON object')
  if (v.format !== 'gladsheet') fail('field', 'format is not "gladsheet"')
  const newer = readVersion(
    v,
    { format: 'gladsheet', schema: GLADSHEET_SCHEMA, minor: GLADSHEET_MINOR },
    fail,
  )
  for (const k of Object.keys(v))
    if (!(WORKBOOK_FIELDS as readonly string[]).includes(k)) {
      if (!newer) fail('field', `unknown field "${k}"`)
      delete v[k]
    }
  if (v.name !== undefined && typeof v.name !== 'string') fail('field', 'name is not a string')
  const info = readInfoBlock(v.info, newer, (message) => fail('field', message))
  if (info) v.info = info
  if (typeof v.workbookPart !== 'string' || !safePath(v.workbookPart))
    fail('field', 'workbookPart is not a part name')
  if (
    v.defaultStyle !== undefined &&
    (typeof v.defaultStyle !== 'string' || !/^[0-9a-f]{6,64}$/.test(v.defaultStyle))
  )
    fail('field', 'defaultStyle is not a style name')
  if (v.activeSheet !== undefined && (typeof v.activeSheet !== 'string' || !ID.test(v.activeSheet)))
    fail('field', 'activeSheet is not a sheet id')
  if (v.extensions !== undefined && !isObj(v.extensions))
    fail('field', 'extensions is not an object')
  return v as unknown as WorkbookJson
}

export const workbookJsonText = (w: WorkbookJson): string =>
  stableJson(Object.fromEntries(WORKBOOK_FIELDS.map((k) => [k, w[k]]))) + '\n'
