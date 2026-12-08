// SPDX-License-Identifier: Apache-2.0
// Keys of ../strings.ts whose English lives here, so it loads with the conversion and stays out
// of Code's first open (its time budget); tools/i18n-untranslated.mjs reads it as `moreEn`.
import { format } from '@gladoffice/i18n'
import type { CodeStrings } from '../strings'

/** @public tools/i18n-untranslated.mjs reads the first exported object as the English */
export const CONVERT_ENGLISH = {
  convertCsvRecords: 'CSV needs a list of records (an array of objects or of arrays).',
  convertTomlObject: 'TOML needs an object at the top level.',
  convertXmlName: '“{name}” cannot be an XML name.',
}

/**
 * Why a data conversion wrote nothing (a `ConvertError` of ./error.ts): Save As's status line
 * and the CLI's `convert` (English) say the same.
 */
export function convertReason(error: unknown, strings?: CodeStrings): string {
  const { code, params } = error as { code?: string; params?: Record<string, string> }
  const say = (key: keyof typeof CONVERT_ENGLISH) =>
    format(strings?.[key] ?? CONVERT_ENGLISH[key], params)
  if (code === 'csvRecords') return say('convertCsvRecords')
  if (code === 'tomlObject') return say('convertTomlObject')
  if (code === 'xmlName') return say('convertXmlName')
  return error instanceof Error ? error.message : String(error)
}
