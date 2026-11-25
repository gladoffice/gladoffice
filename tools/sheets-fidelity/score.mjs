// SPDX-License-Identifier: Apache-2.0
/**
 * The scores of the Sheets fidelity harness (tools/sheets-fidelity/README.md), all pure:
 *
 * - formulas: our recomputed value of a formula cell against the value Excel cached in the
 *   file (`compareFormula`), the functions a formula calls (`extractFunctionNames` of
 *   sheets-core), which mismatches are root causes and which only inherit a wrong precedent
 *   (`refsOf`, `rootCauses`), and a file's summary (`summarizeFormulas`);
 * - text: the text the grid shows for a stored value against LibreOffice's CSV export
 *   (`compareTexts`), classified as exact, whitespace only, punctuation only (both
 *   cosmetic) or different, and grouped by number-format code;
 * - `parseCsv`, `loPairs`: LibreOffice's CSV files read back as grids.
 */
import { extractFunctionNames } from '@gladoffice/sheets-core/formula-functions'

/** Excel's error values as the cached `<v>` of a formula spells them. */
export const EXCEL_ERRORS = new Set([
  '#NULL!',
  '#DIV/0!',
  '#VALUE!',
  '#REF!',
  '#NAME?',
  '#NUM!',
  '#N/A',
  '#SPILL!',
  '#CALC!',
  '#GETTING_DATA',
])

/** Functions whose result differs on every run or on every machine: never compared. */
export const VOLATILE = new Set(['NOW', 'TODAY', 'RAND', 'RANDBETWEEN', 'RANDARRAY', 'INFO'])

/** The engine's own answers: `#NAME?` is a function or name it lacks, `#ERROR!` a formula it cannot parse. */
const NAME_ERROR = '#NAME?'
const PARSE_ERROR = '#ERROR!'

/** Kinds that count as a difference between the engine and Excel. */
export const MISMATCH_KINDS = [
  'name',
  'unparsed',
  'error-for-value',
  'value-for-error',
  'error-kind',
  'type',
  'number',
  'text',
  'bool',
]

const isMismatch = (kind) => MISMATCH_KINDS.includes(kind)

/** a mismatch, or an error the editor hides by showing the file's value (`fallback`): a wrong engine answer either way */
const isCause = (kind) => isMismatch(kind) || kind === 'fallback'

/**
 * The functions a formula calls. A cell address before a parenthesis (`F26 (A1:B2)`, the
 * intersection of two references) is not a call; `LOG10` is the one function that reads like one.
 */
export const functionsOf = (formula) =>
  extractFunctionNames(formula).filter((name) => name === 'LOG10' || !/^[A-Z]{1,3}\d+$/.test(name))

const lineFeeds = (text) => text.replace(/\r\n?/g, '\n')

/**
 * How our recomputed value of one formula cell compares with the cached one.
 * `expected` is the file's cached value (string, number, boolean, null or undefined);
 * `ours` the engine's answer (`{ formatted, number?, boolean?, isError }`, or undefined when
 * it returned none). The kind is `ok`, `no-cache` (the file holds no value to compare with),
 * `not-returned`, or one of MISMATCH_KINDS.
 */
export function compareFormula(expected, ours, tolerance = 1e-9) {
  const expectedError = typeof expected === 'string' && EXCEL_ERRORS.has(expected)
  const noCache = expected === null || expected === undefined || expected === ''
  if (!ours) return { kind: 'not-returned' }
  if (ours.isError) {
    if (expectedError && expected === ours.formatted) return { kind: 'ok' }
    if (ours.formatted === NAME_ERROR) return { kind: 'name' }
    if (ours.formatted === PARSE_ERROR) return { kind: 'unparsed' }
    if (expectedError) return { kind: 'error-kind' }
    return { kind: noCache ? 'no-cache' : 'error-for-value' }
  }
  if (noCache) return { kind: ours.formatted === '' ? 'ok' : 'no-cache' }
  if (expectedError) return { kind: 'value-for-error' }
  if (typeof expected === 'boolean')
    return typeof ours.boolean === 'boolean'
      ? { kind: ours.boolean === expected ? 'ok' : 'bool' }
      : { kind: 'type' }
  if (typeof expected === 'number') {
    if (typeof ours.number !== 'number') return { kind: 'type' }
    const scale = Math.max(1, Math.abs(expected), Math.abs(ours.number))
    return { kind: Math.abs(expected - ours.number) <= tolerance * scale ? 'ok' : 'number' }
  }
  if (typeof ours.boolean === 'boolean' || typeof ours.number === 'number') return { kind: 'type' }
  return { kind: lineFeeds(expected) === lineFeeds(ours.formatted) ? 'ok' : 'text' }
}

/** What a formula's text says about why an engine may not read it: references into another workbook, a table, a spill. */
export function formulaFeatures(formula) {
  const code = formula.replace(/"(?:[^"]|"")*"/g, '""')
  const features = []
  if (/\[\d+\]/.test(code)) features.push('external-reference')
  if (/[\p{L}\p{N}_.]\[/u.test(code)) features.push('structured-reference')
  if (/[A-Z]\d+#/.test(code)) features.push('spill-reference')
  return features
}

// ── references, to tell a root cause from an inherited error ───────────────────

const columnNumber = (letters) => {
  let n = 0
  for (const ch of letters.toUpperCase()) n = n * 26 + ch.charCodeAt(0) - 64
  return n - 1
}

const CELL = String.raw`\$?([A-Za-z]{1,3})\$?(\d+)`
const REFERENCE = new RegExp(
  String.raw`(?:(?:'((?:[^']|'')+)'|([A-Za-z_À-￿][\w.À-￿]*))!)?` +
    String.raw`(?<![\w.$])(?:${CELL}(?::${CELL})?|\$?([A-Za-z]{1,3}):\$?([A-Za-z]{1,3})|\$?(\d+):\$?(\d+))(?![\w(!.])`,
  'g',
)

/**
 * The cell ranges a formula names, as `{ sheet, r0, c0, r1, c1 }` (0-based, `sheet` the
 * qualifier or `own`), or null when it reaches cells its text does not spell out (a defined
 * name, a table, another workbook, INDIRECT or OFFSET).
 */
export function refsOf(formula, own) {
  const code = formula.replace(/^=/, '').replace(/"(?:[^"]|"")*"/g, '""')
  if (/\[|\b(?:INDIRECT|OFFSET)\s*\(/i.test(code)) return null
  const refs = []
  for (const m of code.matchAll(REFERENCE)) {
    const sheet = (m[1] ? m[1].replace(/''/g, "'") : m[2]) ?? own
    if (m[3]) {
      const c0 = columnNumber(m[3])
      const r0 = Number(m[4]) - 1
      refs.push({
        sheet,
        r0,
        c0,
        r1: m[5] ? Number(m[6]) - 1 : r0,
        c1: m[5] ? columnNumber(m[5]) : c0,
      })
    } else if (m[7]) {
      refs.push({
        sheet,
        r0: 0,
        c0: columnNumber(m[7]),
        r1: 1_048_575,
        c1: columnNumber(m[8]),
      })
    } else if (m[9]) {
      refs.push({ sheet, r0: Number(m[9]) - 1, c0: 0, r1: Number(m[10]) - 1, c1: 16_383 })
    }
  }
  return refs
}

/** tainted cells a reference may scan before it is taken to hold a precedent */
const SCAN_LIMIT = 5000

/**
 * Of the mismatching cells, those that are a cause and not a consequence: the ones whose
 * formula names no other cell that differs from Excel (`tainted`: every compared cell that is
 * not `ok`, volatile ones included). A formula whose references the text does not spell out
 * counts as a cause, and so does a cell `own` says is wrong by itself (it calls a function the
 * engine lacks). A range that holds thousands of tainted cells is taken to hold a precedent.
 * `cells`: `{ sheet, row, column, formula, kind }` for the tainted cells.
 */
export function rootCauses(cells, own = () => false) {
  const bySheet = new Map()
  for (const cell of cells) {
    if (!bySheet.has(cell.sheet)) bySheet.set(cell.sheet, [])
    bySheet.get(cell.sheet).push(cell)
  }
  for (const list of bySheet.values()) list.sort((a, b) => a.row - b.row || a.column - b.column)
  const firstRowAtLeast = (list, row) => {
    let lo = 0
    let hi = list.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (list[mid].row < row) lo = mid + 1
      else hi = mid
    }
    return lo
  }
  const inherits = (cell) => {
    const refs = refsOf(cell.formula, cell.sheet)
    if (!refs) return false
    for (const ref of refs) {
      const list = bySheet.get(ref.sheet)
      if (!list) continue
      const first = firstRowAtLeast(list, ref.r0)
      for (let i = first; i < list.length && list[i].row <= ref.r1; i++) {
        const other = list[i]
        if (other === cell) continue
        if (other.column >= ref.c0 && other.column <= ref.c1) return true
        if (i - first >= SCAN_LIMIT) return true
      }
    }
    return false
  }
  return cells.filter((cell) => isCause(cell.kind) && (own(cell) || !inherits(cell)))
}

const EXAMPLES_PER_FILE = Number(process.env.FIDELITY_EXAMPLES) || 12
const SHORT = 160
const clip = (value) => {
  const text = typeof value === 'string' ? value : JSON.stringify(value)
  return text.length > SHORT ? `${text.slice(0, SHORT)}…` : text
}

/**
 * A file's formula result from its compared cells: `{ sheet, row, column, formula, expected,
 * ours, kind }` (`ours` the engine's formatted text), `unsupported` the called functions the
 * engine lacks. Counts by kind, the root causes (`root`) and the mismatches that only inherit
 * a wrong precedent (`inherited`), per function `[cells, mismatching, root causes]`, and the
 * root causes no function explains by what the formula holds (`unreadable`). A
 * formula that calls a volatile function is `volatile`, never compared. With the editor's engine
 * two more kinds: `kept` (the editor shows the file's value for a formula it does not recompute)
 * and `fallback` (the engine errs and the editor shows the file's value): both show the right
 * value, the second is a wrong engine answer (`masked` roots, `maskedFunctions`). The cells that tell
 * how well the engine computes are `ok` and `root`: an inherited mismatch says nothing new.
 * Returns `{ summary, derived }`; `derived` lists the volatile and inherited cells (`{ sheet,
 * row, column }`), whose value another program that recalculates may also not reproduce.
 */
export function summarizeFormulas(cells, unsupported = new Set()) {
  const byKind = {}
  const functions = {}
  const tainted = []
  const named = cells.map((cell) => {
    const names = functionsOf(cell.formula)
    const kind = names.some((name) => VOLATILE.has(name)) ? 'volatile' : cell.kind
    return { ...cell, kind, names }
  })
  for (const cell of named) {
    byKind[cell.kind] = (byKind[cell.kind] ?? 0) + 1
    for (const name of cell.names) (functions[name] ??= [0, 0, 0])[0]++
    if (!['ok', 'no-cache', 'not-returned', 'kept'].includes(cell.kind)) tainted.push(cell)
  }
  const roots = rootCauses(
    tainted,
    (cell) => cell.kind === 'name' && cell.names.some((name) => unsupported.has(name)),
  )
  for (const cell of named)
    if (isMismatch(cell.kind)) for (const name of cell.names) functions[name][1]++
  // who is to blame for a root cause: `#NAME?` the missing functions the formula calls, `#ERROR!`
  // and a `#NAME?` without one (a defined name, another workbook) no function, anything else every
  // function it calls; the formulas no function explains are counted by what they contain
  const unreadable = {}
  const masked = {}
  const visible = roots.filter((cell) => isMismatch(cell.kind))
  for (const cell of roots.filter((c) => c.kind === 'fallback'))
    for (const name of cell.names) masked[name] = (masked[name] ?? 0) + 1
  for (const cell of visible) {
    const lacking = cell.names.filter((name) => unsupported.has(name))
    const blamed = cell.kind === 'unparsed' ? [] : cell.kind === 'name' ? lacking : cell.names
    for (const name of blamed) functions[name][2]++
    if (!blamed.length) {
      const features = formulaFeatures(cell.formula)
      for (const feature of features.length ? features : ['other'])
        unreadable[feature] = (unreadable[feature] ?? 0) + 1
    }
  }
  const examples = []
  const seen = new Set()
  for (const cell of roots) {
    const key = `${cell.kind}|${cell.names[0] ?? ''}`
    if (seen.has(key) && examples.length >= EXAMPLES_PER_FILE / 2) continue
    seen.add(key)
    examples.push({
      sheet: cell.sheet,
      cell: `${columnLetters(cell.column)}${cell.row + 1}`,
      kind: cell.kind,
      formula: clip(cell.formula),
      expected: clip(cell.expected ?? null),
      ours: clip(cell.ours ?? null),
      ...(cell.kind === 'unparsed' || cell.kind === 'name'
        ? { features: formulaFeatures(cell.formula) }
        : {}),
    })
    if (examples.length >= EXAMPLES_PER_FILE) break
  }
  const skipped = (byKind['no-cache'] ?? 0) + (byKind['not-returned'] ?? 0) + (byKind.volatile ?? 0)
  const mismatch = named.filter((c) => isMismatch(c.kind)).length
  const rootSet = new Set(roots)
  const derived = tainted
    .filter((c) => c.kind === 'volatile' || (isCause(c.kind) && !rootSet.has(c)))
    .map(({ sheet, row, column }) => ({ sheet, row, column }))
  const summary = {
    total: named.length,
    compared: named.length - skipped,
    ok: byKind.ok ?? 0,
    mismatch,
    root: visible.length,
    inherited: mismatch - visible.length,
    ...(byKind.kept || byKind.fallback
      ? {
          kept: byKind.kept ?? 0,
          fallback: byKind.fallback ?? 0,
          masked: roots.length - visible.length,
        }
      : {}),
    byKind,
    rootByKind: tally(roots.map((c) => c.kind)),
    unreadable,
    ...(Object.keys(masked).length ? { maskedFunctions: masked } : {}),
    functions,
    unsupported: [...unsupported].sort(),
    examples,
  }
  return { summary, derived }
}

function tally(keys) {
  const counts = {}
  for (const key of keys) counts[key] = (counts[key] ?? 0) + 1
  return counts
}

export function columnLetters(column) {
  let n = column + 1
  let out = ''
  while (n > 0) {
    out = String.fromCharCode(65 + ((n - 1) % 26)) + out
    n = Math.floor((n - 1) / 26)
  }
  return out
}

// ── text ───────────────────────────────────────────────────────────────────────

const NO_BREAK_SPACES = /[\u00a0\u2007\u202f]/g
const normalizeSpace = (text) => text.replace(NO_BREAK_SPACES, ' ').replace(/\s+/g, ' ').trim()
const alphanumerics = (text) => text.replace(/[^\p{L}\p{N}]/gu, '').toLowerCase()
/** letters and numbers as tokens, the numbers without their leading zeros: `06:30` and `6:30` agree */
const unpadded = (text) =>
  (text.match(/\p{L}+|\p{N}+/gu) ?? [])
    .map((token) =>
      /^\p{N}+$/u.test(token) ? token.replace(/^0+(?=\d)/, '') : token.toLowerCase(),
    )
    .join(' ')

const asNumber = (text) => (/^-?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(text.trim()) ? Number(text) : NaN)

/** what LibreOffice writes for a formula it cannot compute */
const LO_ERROR = /^(#NAME\?|#VALUE!|#REF!|#N\/A|#DIV\/0!|#NUM!|#NULL!|Err:\d+)$/

/** the serials before 1900-03-01, which LibreOffice counts from another day than Excel does */
const EXCEL_EPOCH_SERIALS = 61

/**
 * How two texts for one cell compare (`context`: `general` for the General format, `date` for a
 * date format, `raw` the cell's number):
 * - `exact`; `space` (equal once whitespace is collapsed and trimmed, non-breaking spaces
 *   counting as spaces); `punct` (the same letters and digits, other signs, separators,
 *   brackets, leading zeros or case; a logical value LibreOffice writes as 1 or 0);
 * - `precision` (General only: the same number with fewer digits, as Excel shortens it to the
 *   column and LibreOffice does not);
 * - `epoch` (a date before 1900-03-01, which Excel and LibreOffice number differently) and
 *   `loError` (LibreOffice shows an error where the file holds a value): LibreOffice's own
 *   behaviour, not a finding about us;
 * - `different`.
 */
export function textClass(ours, lo, { general = false, date = false, raw } = {}) {
  if (ours === lo) return 'exact'
  if (normalizeSpace(ours) === normalizeSpace(lo)) return 'space'
  if (alphanumerics(ours) === alphanumerics(lo) || unpadded(ours) === unpadded(lo)) return 'punct'
  if ((ours === 'TRUE' && lo === '1') || (ours === 'FALSE' && lo === '0')) return 'punct'
  if (general) {
    const a = asNumber(ours)
    const b = asNumber(lo)
    if (
      Number.isFinite(a) &&
      Number.isFinite(b) &&
      Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(a), Math.abs(b))
    )
      return 'precision'
  }
  if (date && typeof raw === 'number' && raw >= 0 && raw < EXCEL_EPOCH_SERIALS) return 'epoch'
  if (LO_ERROR.test(lo)) return 'loError'
  return 'different'
}

const TEXT_EXAMPLES = 25
const FORMATS_KEPT = 60

/**
 * The text we show against LibreOffice's, for the sheets of one file. `ours`:
 * `[{ name, formats: [code…], cells: [[row, column, text, formatIndex, raw, origin]] }]`
 * (`origin` 1 for an engine value, 0 for the file's cached or plain one, 2 for a cell whose
 * value comes from a volatile function, which another recalculation does not reproduce: left
 * out); `lo`: `Map` of sheet name → rows of fields. A field that is only `#` is LibreOffice's
 * overflow mark and is left out; so are the rows of a sheet beyond the `rows` we read.
 * `kindOf(code)` names a code's kind. Counts, the codes with their counts, and examples.
 */
export function compareTexts(ours, lo, kindOf = () => 'unknown') {
  const total = {
    cells: 0,
    exact: 0,
    space: 0,
    punct: 0,
    precision: 0,
    epoch: 0,
    loError: 0,
    different: 0,
    missingLo: 0,
    missingOurs: 0,
    skipped: 0,
  }
  const byFormat = new Map()
  const examples = []
  let sheetsCompared = 0
  let sheetsMissing = 0
  for (const sheet of ours) {
    const rows = lo.get(sheet.name)
    if (!rows) {
      sheetsMissing++
      continue
    }
    sheetsCompared++
    const seen = new Set()
    const read = sheet.rows === undefined ? Infinity : sheet.rows - (sheet.truncatedRows ?? 0)
    for (const [row, column, text, index, raw, origin] of sheet.cells) {
      seen.add(row * 16_384 + column)
      if (origin === 2) {
        total.skipped++
        continue
      }
      const code = sheet.formats[index] ?? 'General'
      const loText = rows[row]?.[column] ?? ''
      if (/^#+$/.test(loText) && text !== loText) continue
      const entry = byFormat.get(code) ?? {
        code,
        kind: kindOf(code),
        cells: 0,
        exact: 0,
        space: 0,
        punct: 0,
        precision: 0,
        epoch: 0,
        loError: 0,
        different: 0,
        missingLo: 0,
      }
      byFormat.set(code, entry)
      entry.cells++
      total.cells++
      let kind
      if (text !== '' && loText === '') kind = 'missingLo'
      else
        kind = textClass(text, loText, {
          general: entry.kind === 'general',
          date: entry.kind === 'date' || entry.kind === 'datetime',
          raw,
        })
      total[kind]++
      entry[kind]++
      if (kind === 'different' || kind === 'missingLo') {
        entry.example ??= { raw: raw ?? null, ours: clip(text), lo: clip(loText) }
        if (examples.length < TEXT_EXAMPLES)
          examples.push({
            sheet: sheet.name,
            cell: `${columnLetters(column)}${row + 1}`,
            format: code,
            raw: raw ?? null,
            origin,
            ours: clip(text),
            lo: clip(loText),
          })
      }
    }
    rows.slice(0, read).forEach((fields, row) =>
      fields.forEach((field, column) => {
        if (field !== '' && !/^#+$/.test(field) && !seen.has(row * 16_384 + column))
          total.missingOurs++
      }),
    )
  }
  const formats = [...byFormat.values()]
    .sort((a, b) => b.cells - a.cells || a.code.localeCompare(b.code))
    .slice(0, FORMATS_KEPT)
  return { ...total, sheetsCompared, sheetsMissing, formats, examples }
}

// ── LibreOffice's CSV files ────────────────────────────────────────────────────

/** RFC 4180: rows of fields; quoted fields may hold separators, quotes ("") and line breaks. */
export function parseCsv(text) {
  const rows = []
  let row = []
  let field = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quoted) {
      if (ch !== '"') field += ch
      else if (text[i + 1] === '"') {
        field += '"'
        i++
      } else quoted = false
    } else if (ch === '"') quoted = true
    else if (ch === ',') {
      row.push(field)
      field = ''
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      row.push(field)
      rows.push(row)
      row = []
      field = ''
    } else field += ch
  }
  if (field !== '' || row.length) rows.push([...row, field])
  return rows
}

/**
 * The sheet name and CSV path of every `Writing sheet NAME -> PATH` line soffice prints for
 * a CSV export of all sheets.
 */
export function loPairs(output) {
  const pairs = []
  for (const line of output.split('\n')) {
    const m = /^Writing sheet (.*) -> (\/.*\.csv)\s*$/i.exec(line.trim())
    if (m) pairs.push({ name: m[1], path: m[2] })
  }
  return pairs
}
