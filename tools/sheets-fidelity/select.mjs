// SPDX-License-Identifier: Apache-2.0
/**
 * Which workbooks the Sheets fidelity harness runs (tools/sheets-fidelity/README.md): the
 * `xlsx` rows of the corpus manifest, filtered by confidence, writing application and flags,
 * and a seeded sample that keeps every feature represented (the Docs harness's sampler).
 */
import { parseManifest, stratifiedSample } from '../docs-fidelity/select.mjs'

export { parseManifest }

/**
 * Flags that say how a file was written or how it looks, not what its cells compute or show:
 * they pick no stratum, so the sample's strata are the features that decide the harness's
 * numbers (formulas, shared and array formulas, number formats, dates, errors, tables…).
 */
export const NEUTRAL_FLAGS = new Set([
  'fileVersion',
  'sharedStrings',
  'inlineStr',
  'calcChain',
  'colWidths',
  'pageSetup',
  'headerFooter',
  'dxfs',
  'drawing',
  'legacyDrawing',
  'images',
  'comments',
  'hyperlinks',
  'freezePane',
  'outline',
  'autoFilter',
  'protection',
  'merges',
  'charts',
  'chartsheets',
  'sparklines',
  'slicers',
  'condFmt',
  'dataValidation',
  'hiddenSheets',
  'gradientFill',
])

/** `excel`: Microsoft's own Excel (desktop, Macintosh, Online), whose cached values are Excel's; `any`; or a substring of the application name. */
export const applicationMatches = (application, wanted) =>
  wanted === 'any' ||
  (wanted === 'excel'
    ? /^Microsoft\b.*\bExcel\b/i.test(application)
    : application.toLowerCase().includes(wanted.toLowerCase()))

/** The corpus' own `xlsx/` folder (the files a Microsoft Office application wrote) at the confidence, application and flags. */
export function xlsxRows(rows, { confidence = 'high', application = 'excel', flags = [] } = {}) {
  return rows.filter(
    (row) =>
      row.kind === 'xlsx' &&
      row.path.startsWith('xlsx/') &&
      (confidence === 'any' || row.confidence === confidence) &&
      applicationMatches(row.application ?? '', application) &&
      flags.every((flag) => row.flags.includes(flag)),
  )
}

/** `n` rows with every feature represented, sorted by path. */
export const sampleRows = (rows, n, seed = 1) => stratifiedSample(rows, n, seed, NEUTRAL_FLAGS)
