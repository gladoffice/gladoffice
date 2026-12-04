// SPDX-License-Identifier: Apache-2.0
// xlsxToGladsheet: an Excel package to .gladsheet entries, carrying ids from the previous files
// and writing layout marks (docs/spec/gladsheet.md).
import { lfEntries } from '@gladoffice/gladformat'
import type { Metadata } from '@gladoffice/gladformat/metadata'
import { assignRowIds, assignSheetIds } from './carry'
import { filesToWorkbook, isTextEntry, workbookToFiles } from './files'
import { writeMarks } from './marks'
import type { Sheet, Workbook } from './model'
import { readXlsx } from './read-xlsx'
import type { GladsheetFiles } from './index'

export interface EncodeOptions {
  /** what the file held before this save: ids carried over, layout marks written */
  previous?: GladsheetFiles
  /** the workbook's name, kept in workbook.json */
  name?: string
  /** a person checked the review issues: the marks the check reports collapse */
  reviewed?: boolean
  /** write the `cache/<sid>.tsv` sidecar from the xlsx's cached values */
  cache?: boolean
  /**
   * the workbook's Info as the editor or the CLI set it, written into `info` as it is, with
   * what Excel cannot hold (roles, license, source, further languages, keywords with a comma).
   * Without it, the previous version's `info` is kept where the xlsx says the same.
   */
  info?: Metadata
}

/** Encode an xlsx as .gladsheet entries. Throws GladsheetError('xlsx') when it is not an xlsx. */
export function xlsxToGladsheet(xlsx: Uint8Array, options: EncodeOptions = {}): GladsheetFiles {
  let prev: Workbook | undefined
  // previous files a checkout gave CRLF line ends are read as LF
  const previous = options.previous && lfEntries(options.previous, isTextEntry)
  if (previous)
    try {
      prev = filesToWorkbook(previous).wb
    } catch {
      // previous files that do not read give no ids (a first import)
    }
  const r = readXlsx(
    xlsx,
    !!options.cache,
    prev?.styles ?? new Map(),
    options.info ?? prev?.info,
    !!options.info,
  )
  assignSheetIds(r.wb.sheets, prev?.sheets ?? []).forEach((p, s) => assignRowIds(s as Sheet, p))
  const sheets = r.wb.sheets as Sheet[]
  const name = options.name ?? prev?.name
  const wb: Workbook = {
    ...r.wb,
    ...(name ? { name } : {}),
    ...(r.activeIndex > 0 && sheets[r.activeIndex]
      ? { activeSheet: sheets[r.activeIndex]!.id }
      : {}),
    ...(prev?.extensions ? { extensions: prev.extensions } : {}),
    sheets,
    names: r.names.map(({ scope, ...n }) => ({
      ...n,
      ...(scope !== undefined && sheets[scope] ? { scope: sheets[scope]!.id } : {}),
    })),
  }
  // style files are never removed by the writer: a merge can only add them
  if (prev) for (const [n, rec] of prev.styles) if (!wb.styles.has(n)) wb.styles.set(n, rec)
  const files = workbookToFiles(wb, !!options.cache)
  if (prev && previous) writeMarks(files, wb, prev, previous, !!options.reviewed)
  return files
}
