// SPDX-License-Identifier: Apache-2.0
// Sheets' side of the .gladsheet codec (docs/spec/gladsheet.md, Sheets editor): a lazy module,
// loaded only when a .gladsheet is opened or saved, so no first-open chunk carries the codec.
import {
  checkGladsheet,
  GladsheetError,
  gladsheetToXlsx,
  packGladsheet,
  readGladsheetInfo,
  unpackGladsheet,
  xlsxToGladsheet,
} from '@gladoffice/gladsheet'
import type { DocInfo } from '@gladoffice/ooxml-repair/doc-info-fields'
import { t } from '../renderer/i18n/locale'

/** A codec error in the words the workbook's opening shows (`appGladsheetInvalid`). */
function worded(error: unknown): unknown {
  if (!(error instanceof GladsheetError)) return error
  return new Error(t('appGladsheetInvalid', { details: error.message }), { cause: error })
}

/** review issues that need no marks: they stay until the reference is fixed (gladsheet.md) */
const LASTING = new Set<string>(['missing-sheet', 'dangling-ref'])

/** What a `.gladsheet` opens as: its Excel package and the cells a person should review. */
interface OpenedGladsheet {
  xlsx: Uint8Array
  /** the cells, rows and names of the check's review issues (`Summary!B2`), each once */
  review: string[]
  /** those of `missing-sheet` and `dangling-ref`: no save clears them, only fixing them */
  lasting: string[]
  /** a newer GladOffice made it (same schema, higher minor): read-only until Save As */
  newer: boolean
}

/**
 * The Excel package a `.gladsheet` (its ZIP form) holds, after the check: an error refuses
 * the file with its entry and line, review issues name their cells.
 */
export function openGladsheet(bytes: Uint8Array): OpenedGladsheet {
  try {
    const files = unpackGladsheet(bytes)
    const issues = checkGladsheet(files)
    const error = issues.find((issue) => issue.severity === 'error')
    if (error) throw new GladsheetError(error.code, error.message, error.path, error.line)
    const named = (lasting: boolean) => [
      ...new Set(
        issues
          .filter((i) => i.severity === 'review' && LASTING.has(i.code) === lasting)
          .flatMap((i) => (i.cells?.length ? i.cells : i.sheet ? [i.sheet] : [])),
      ),
    ]
    return {
      xlsx: gladsheetToXlsx(files),
      review: named(false),
      lasting: named(true),
      newer: issues.some((issue) => issue.code === 'newer-minor'),
    }
  } catch (error) {
    throw worded(error)
  }
}

/**
 * The current Excel package as a `.gladsheet`. `previous` is the `.gladsheet` the file held
 * (opened or last saved): sheets and rows that survive keep their ids. A save by the person
 * marks the check's review issues as reviewed; a recovery copy does not (`reviewed`). `info`
 * is the Info chosen in the session, kept with what Excel cannot hold; without it the previous
 * file's is kept (docs/spec/gladsheet.md, Info).
 */
export function encodeGladsheet(
  xlsx: Uint8Array,
  previous: Uint8Array | undefined,
  reviewed: boolean,
  info?: DocInfo | null,
): Uint8Array {
  try {
    return packGladsheet(
      xlsxToGladsheet(xlsx, {
        ...(previous ? { previous: unpackGladsheet(previous) } : {}),
        reviewed,
        ...(info ? { info } : {}),
      }),
    )
  } catch (error) {
    throw worded(error)
  }
}

/**
 * The Info a `.gladsheet` (its ZIP form) holds, with the roles, license, source and every
 * language Excel cannot hold (docs/spec/gladsheet.md, Info).
 */
export function gladsheetInfo(bytes: Uint8Array): DocInfo {
  try {
    return readGladsheetInfo(unpackGladsheet(bytes))
  } catch (error) {
    throw worded(error)
  }
}
