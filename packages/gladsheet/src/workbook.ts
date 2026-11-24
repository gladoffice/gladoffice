// SPDX-License-Identifier: Apache-2.0
// workbook.json: the envelope of a .gladsheet (docs/format/gladsheet.md, workbook.json). Strict:
// an unknown field is refused with its path, a newer schema is refused; `extensions` is kept
// verbatim. It holds nothing a save changes, so concurrent saves never conflict on it.
import { isObj, safePath, stableJson } from '@gladoffice/gladformat'
import { GladsheetError } from './errors'
import { ID } from './ids'

export const GLADSHEET_SCHEMA = 1

export interface WorkbookJson {
  format: 'gladsheet'
  schema: number
  /** the workbook's name */
  name?: string
  /** where the main part lives in the xlsx (`xl/workbook.xml`) */
  workbookPart: string
  /** the style name of the default cell format (cellXfs 0) */
  defaultStyle?: string
  /** the id of the sheet the workbook opens on, when it is not the first */
  activeSheet?: string
  /** data of other programs, kept verbatim (reverse-domain keys) */
  extensions?: Record<string, unknown>
}

/** the fields of workbook.json, in the order the writer emits them */
export const WORKBOOK_FIELDS = [
  'format',
  'schema',
  'name',
  'workbookPart',
  'defaultStyle',
  'activeSheet',
  'extensions',
] as const

const PATH = 'workbook.json'
const fail = (code: 'field' | 'schema', msg: string): never => {
  throw new GladsheetError(code, msg, PATH)
}

/** Parse and check workbook.json. */
export function readWorkbookJson(text: string): WorkbookJson {
  let v: unknown
  try {
    v = JSON.parse(text.replace(/^﻿/, ''))
  } catch (error) {
    return fail('field', `not JSON (${(error as Error).message})`)
  }
  if (!isObj(v)) return fail('field', 'not a JSON object')
  if (v.format !== 'gladsheet') fail('field', 'format is not "gladsheet"')
  if (typeof v.schema !== 'number') fail('field', 'schema is not a number')
  if ((v.schema as number) > GLADSHEET_SCHEMA)
    fail(
      'schema',
      `this workbook was made with a newer GladOffice (schema ${v.schema}; this version reads ${GLADSHEET_SCHEMA})`,
    )
  if (v.schema !== GLADSHEET_SCHEMA) fail('schema', `schema is not ${GLADSHEET_SCHEMA}`)
  for (const k of Object.keys(v))
    if (!(WORKBOOK_FIELDS as readonly string[]).includes(k)) fail('field', `unknown field "${k}"`)
  if (v.name !== undefined && typeof v.name !== 'string') fail('field', 'name is not a string')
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
