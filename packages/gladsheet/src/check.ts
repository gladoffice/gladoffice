// SPDX-License-Identifier: Apache-2.0
// checkGladsheet: every reason a .gladsheet is refused (or repaired on read), with the entry and
// line, and the review issues of its layout marks: rows of one sheet moved on two branches, and
// references written against an older row layout; and what a merge left pointing at nothing
// (lost-refs.ts). It reads only the files, never git.
import { badMedia, conflictLines, dec, lfEntries, safePath } from '@gladoffice/gladformat'
import { checkedFormat, PACKAGE_ENTRY } from '@gladoffice/platform/package-entries'
import { rowRanges } from './a1'
import { GladsheetError, type GladsheetIssue } from './errors'
import { filesToWorkbook, isTextEntry } from './files'
import { isNewerMinor, readWorkbookJson } from './workbook'
import { cellName, currentMove, readMarks } from './marks'
import { danglingRels, missingSheets } from './lost-refs'
import { isRow, rowsOf, type Sheet } from './model'
import { GLADSHEET_MIMETYPE } from './sniff'
import { quoteSheet } from './a1'
import type { GladsheetFiles } from './index'

const MAX_CELLS = 50

/** Whether the entries are of a newer minor than this reader's: they open read-only. */
export function hasNewerMinor(files: GladsheetFiles): boolean {
  try {
    return isNewerMinor(readWorkbookJson(dec(files.get('workbook.json') ?? new Uint8Array())))
  } catch {
    return false
  }
}

export function checkGladsheet(entries: GladsheetFiles): GladsheetIssue[] {
  // a checkout may have given the text files CRLF line ends: read them as LF
  const files = lfEntries(entries, isTextEntry)
  const issues: GladsheetIssue[] = []
  const error = (code: GladsheetIssue['code'], path: string, message: string, line?: number) =>
    issues.push({ code, severity: 'error', path, message, ...(line ? { line } : {}) })
  const mt = files.get('mimetype')
  if (!mt || dec(mt).trim() !== GLADSHEET_MIMETYPE)
    error('not-gladsheet', 'mimetype', `the mimetype entry is not ${GLADSHEET_MIMETYPE}`)
  for (const name of files.keys())
    if (!safePath(name)) error('zip', name, 'an entry name that leaves the workbook')
  // conflict markers first: they explain every other error in a merged file; only in the files
  // the reader reads, never in a note beside the workbook
  for (const [name, line] of conflictLines(files, (n) => isTextEntry(n) && OWN_ENTRY.test(n)))
    error('conflict', name, 'a git conflict marker: resolve the conflict, then check again', line)
  if (issues.some((i) => i.code === 'conflict')) return issues
  for (const name of badMedia(files)) error('media', name, `${name} does not match its contents`)
  let sheets: Sheet[]
  try {
    const r = filesToWorkbook(files)
    issues.push(
      ...r.warnings,
      ...unknownEntries(files),
      ...missingSheets(r.wb),
      ...danglingRels(r.wb),
    )
    sheets = r.wb.sheets
  } catch (e) {
    const g = e as GladsheetError
    if (!(g instanceof GladsheetError)) throw e
    error(g.code, g.path ?? 'workbook.json', g.detail, g.line)
    return issues
  }
  let marks
  try {
    marks = readMarks(files)
  } catch (e) {
    const g = e as GladsheetError
    if (!(g instanceof GladsheetError)) throw e
    error(g.code, g.path ?? 'marks', g.detail, g.line)
    return issues
  }
  const byId = new Map(sheets.map((s) => [s.id, s]))
  for (const [sid, ms] of marks) {
    const sh = byId.get(sid)
    if (!sh) continue
    const S = quoteSheet(sh.name)
    const moves = ms.filter((m) => m.kind === 'move')
    if (moves.length > 1) {
      const nums = new Map(
        rowsOf(sh)
          .filter(isRow)
          .map((r) => [r.id, r.num]),
      )
      const inserted = moves.flatMap((m) =>
        m.rows.map((id) => nums.get(id)).filter((n): n is number => n !== undefined),
      )
      const cells = rowRanges(inserted).map((r) => `${S}!${r}`)
      issues.push({
        code: 'rows-moved',
        severity: 'review',
        path: moves[1]!.path,
        sheet: sh.name,
        message:
          `both branches inserted or deleted rows of sheet "${sh.name}"` +
          (cells.length ? `; inserted: ${cells.slice(0, 8).join(', ')}` : '') +
          '; check the formulas, merged ranges and rules that refer to its rows',
        cells: cells.slice(0, MAX_CELLS),
      })
    }
    const cur = currentMove(ms)
    for (const m of ms) {
      if (m.kind !== 'refs' || m.after[0] === cur) continue
      const cells = [
        ...m.cells.map((c) => cellName(byId, c)).filter((c): c is string => !!c),
        ...m.names.map(([, n]) => n),
        ...m.lines.map(([s, t]) => `${quoteSheet(byId.get(s)?.name ?? s)}: ${t}`),
      ]
      issues.push({
        code: 'stale-refs',
        severity: 'review',
        path: m.path,
        sheet: sh.name,
        message:
          `written against an older row layout of sheet "${sh.name}"` +
          (cells.length ? `: ${cells.slice(0, 8).join(', ')}` : ''),
        cells: cells.slice(0, MAX_CELLS),
      })
    }
  }
  return issues
}

/** the entries of a package (docs/format/gladsheet.md, The package; the platform's one copy);
 * `marks/` is checked apart */
const OWN_ENTRY = PACKAGE_ENTRY[GLADSHEET_MIMETYPE]!

/**
 * The paths of a package's entries its `workbook.json` makes its own (docs/spec/gladdoc.md,
 * Ownership): the files a folder save may replace or remove. From the package's entries
 * (the reader finds the sheets by their files): what the reader reads the workbook from,
 * `mimetype`, `workbook.json`, `names.txt`, `media.txt` and the media it lists, each sheet's
 * file and the cache of a sheet that is there, the styles, the parts (the reader takes each;
 * no list names them) and the layout marks. Null unless the reader reads the workbook: then
 * none is.
 */
export function gladsheetListedEntries(entries: GladsheetFiles): Set<string> | null {
  let wb: ReturnType<typeof filesToWorkbook>['wb']
  let marks: ReturnType<typeof readMarks>
  try {
    wb = filesToWorkbook(entries).wb
    marks = readMarks(lfEntries(entries, isTextEntry))
  } catch {
    return null
  }
  const owned = new Set(['mimetype', 'workbook.json'])
  for (const name of ['names.txt', 'media.txt']) if (entries.has(name)) owned.add(name)
  for (const sheet of wb.sheets) {
    owned.add(`sheets/${sheet.id}.gst`)
    if (entries.has(`cache/${sheet.id}.tsv`)) owned.add(`cache/${sheet.id}.tsv`)
  }
  for (const style of wb.styles.keys()) owned.add(`styles/${style}.txt`)
  for (const media of wb.media.keys()) owned.add(media)
  for (const sheetMarks of marks.values()) for (const mark of sheetMarks) owned.add(mark.path)
  for (const name of entries.keys()) if (name.startsWith('parts/')) owned.add(name)
  return owned
}

/**
 * The entries the decoder never reads (a note someone put in the folder), as `unknown-entry`
 * warnings: a folder save keeps them in place, a ZIP save leaves them out
 * (docs/format/gladsheet.md, Validation). Dot-files of the
 * folder form are never entries.
 */
function unknownEntries(entries: GladsheetFiles): GladsheetIssue[] {
  return [...entries.keys()]
    .filter((name) => !OWN_ENTRY.test(name))
    .map((name) => ({
      code: 'unknown-entry' as const,
      severity: 'warning' as const,
      path: name,
      message: `${name} is not part of the workbook: GladOffice never reads it; a folder save keeps it in place, a ZIP save leaves it out`,
    }))
}

/** What a folder save asks the `.gladsheet` format (the shell's table, `setPackageFormats`):
 * what the previous package lists, and the first error the checker finds in the folder as the
 * save leaves it; both from the text entries its reader reads, never a medium. */
export const gladsheetFolderFormat = checkedFormat({
  mimetype: GLADSHEET_MIMETYPE,
  manifest: 'workbook.json',
  listedEntries: gladsheetListedEntries,
  check: checkGladsheet,
  isText: isTextEntry,
  // a sheet's cache is read only for a sheet that is there: a stale one is never read nor scanned
  later: {
    test: /^cache\//,
    named: (entries) => filesToWorkbook(entries).wb.sheets.map((s) => `cache/${s.id}.tsv`),
  },
})
