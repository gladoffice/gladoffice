// SPDX-License-Identifier: Apache-2.0
/// The one reader of sheet references in formula text, for renames and for row and
/// column shifts alike. It walks the formula left to right: string literals, structured
/// references (`Table1[@Amount]`, `[@Amount]`) and other workbooks' references
/// (`[1]Data!A1`, `'[Book.xlsx]Data'!A1`) are stepped over whole; everything else that
/// reads as an address, optionally qualified by a sheet, a 3-D span (`Jan:Mar!B8`) or a
/// sheet-scoped name (`Data!TaxRate`), is reported with its spans. Addresses may be typed
/// in any letter case (`Data!a10`).

export interface SheetQualifier {
  /** the first sheet, unquoted */
  readonly first: string
  /** the last sheet of a 3-D span */
  readonly last?: string
  /** the qualifier as written, `!` excluded */
  readonly text: string
}

export interface SheetReference {
  readonly start: number
  readonly end: number
  readonly qualifier?: SheetQualifier
  /** an A1 cell, range, whole-column or whole-row address; empty when the qualifier names
   *  something else (a defined name, `#REF!`) */
  readonly address: string
  /** what follows the `!` when it is not an address (a sheet-scoped name), else empty */
  readonly name: string
  /** a reference into another workbook; reported only when asked for */
  readonly external?: true
}
import { columnIndex, columnLabel } from '../domain/cell-address'

const GRID_ROWS = 1_048_576
const GRID_COLUMNS = 16_384

/// What a sheet's or a name's word goes on with. Vowel signs of Thai or Hindi are marks (\p{M}).
const WORD = String.raw`\p{L}\p{M}\p{N}_`
const SHEET = String.raw`[\p{L}_][${WORD}.]*`
const ADDRESS =
  String.raw`(?:\$?[A-Za-z]{1,3}\$?[0-9]+(?::\$?[A-Za-z]{1,3}\$?[0-9]+)?` +
  String.raw`|\$?[A-Za-z]{1,3}:\$?[A-Za-z]{1,3}` +
  // a period belongs to a name, but `A5.:.A10` is A5:A10 without its empty edges
  String.raw`|\$?[0-9]+:\$?[0-9]+)(?![${WORD}(!]|\.(?!:))`
const ADDRESS_AT = new RegExp(ADDRESS, 'uy')
const NAME_AT = new RegExp(String.raw`[\p{L}_\\][${WORD}.\\?]*`, 'uy')
const QUALIFIER_AT = new RegExp(String.raw`(${SHEET})(?::(${SHEET}))?!`, 'uy')
const EXTERNAL_TAIL_AT = new RegExp(String.raw`(?:${SHEET}(?::${SHEET})?)?!`, 'uy')
const RUN_AT = new RegExp(String.raw`[${WORD}.\\$?]+`, 'uy')
const ERROR_AT = /#(?:N\/A|DIV\/0!|[A-Z_]+[!?]?)/y
const STARTS_TOKEN = /[\p{L}\p{N}_\\$]/u
// a token glued to these is part of something else (a name, a number, a qualifier); after
// a ':' a token starts the other end of a range (`Data!A1:Data!A10`, `INDEX(…):Data!A10`)
const GLUED = new RegExp(String.raw`[${WORD}.$'!\]#]`, 'u')
const isGlued = (text: string, index: number) =>
  GLUED.test(text[index - 1] ?? '') && !(text[index - 1] === '.' && text[index - 2] === ':')

function matchAt(pattern: RegExp, text: string, index: number): RegExpExecArray | null {
  pattern.lastIndex = index
  return pattern.exec(text)
}

/// Index after the bracket group opening at `index` (nesting, `'` escapes), or -1.
function bracketEnd(text: string, index: number): number {
  let depth = 0
  for (let i = index; i < text.length; i++) {
    const character = text[i]
    if (character === "'") i++
    else if (character === '[') depth++
    else if (character === ']' && --depth === 0) return i + 1
  }
  return -1
}

/// Index after the quoted run opening at `index` (`''` escapes), or -1.
function quotedEnd(text: string, index: number): number {
  for (let i = index + 1; i < text.length; i++) {
    if (text[i] !== "'") continue
    if (text[i + 1] === "'") i++
    else return i + 1
  }
  return -1
}

/// An end of an address inside Excel's grid: column XFD at most, row 1,048,576 at most
/// (`YTD2025` is a name).
function inGrid(address: string): boolean {
  const match = /^\$?([A-Za-z]*)\$?([0-9]*)(?::\$?([A-Za-z]*)\$?([0-9]*))?$/.exec(address)
  const holds = (letters = '', digits = '') => {
    const row = digits === '' ? 1 : Number(digits)
    const column = letters.length < 3 || letters.toUpperCase() <= 'XFD'
    return column && row >= 1 && row <= GRID_ROWS
  }
  return match !== null && holds(match[1], match[2]) && holds(match[3], match[4])
}

/// The address at `index` (ADDRESS, never followed by '!', inside the grid), or null.
function readAddress(text: string, index: number): string | null {
  const match = matchAt(ADDRESS_AT, text, index)
  if (!match) return null
  if (inGrid(match[0])) return match[0]
  // A2:YTD2025 — the second end is a name: the first end is still an address
  const first = match[0].split(':')[0] ?? ''
  return match[0].includes(':') && /[0-9]$/.test(first) && inGrid(first) ? first : null
}

/// What follows a qualifier's `!`: [address, name, end].
function readTarget(text: string, index: number): [string, string, number] {
  const address = readAddress(text, index)
  if (address !== null) return [address, '', index + address.length]
  const name = matchAt(NAME_AT, text, index)
  if (name) return ['', name[0], index + name[0].length]
  return ['', '', index]
}

/// Every sheet reference of this workbook in the formula, in order. `all` adds the names that
/// stand without a sheet (`[0]!Rate` with an empty one) and references into other workbooks.
export function scanSheetReferences(formula: string, all = false): SheetReference[] {
  const found: SheetReference[] = []
  const hasSheets = formula.includes('!')
  let i = 0
  while (i < formula.length) {
    const character = formula[i] ?? ''
    if (character === '"') {
      const close = formula.indexOf('"', i + 1)
      // "" inside a literal is two adjacent literals as far as skipping goes
      i = close < 0 ? formula.length : close + 1
      continue
    }
    if (character === "'") {
      const end = quotedEnd(formula, i)
      if (end < 0) break
      if (formula[end] !== '!') {
        i = end
        continue
      }
      const content = formula.slice(i + 1, end - 1).replaceAll("''", "'")
      const [address, name, after] = readTarget(formula, end + 1)
      // a bracket is never part of a sheet name: another workbook's sheet
      const external = /[[\]]/.test(content)
      if (!external || all) {
        const [first = '', last] = external ? [content] : content.split(':')
        found.push({
          start: i,
          end: after,
          qualifier: {
            first,
            ...(last === undefined ? {} : { last }),
            text: formula.slice(i, end),
          },
          address,
          name,
          ...(external ? { external } : {}),
        })
      }
      i = after
      continue
    }
    if (character === '[') {
      const end = bracketEnd(formula, i)
      if (end < 0) break
      const tail = matchAt(EXTERNAL_TAIL_AT, formula, end)
      if (!tail) {
        i = end
        continue
      }
      const [address, name, after] = readTarget(formula, end + tail[0].length)
      if (all) {
        const text = formula.slice(i, end + tail[0].length - 1)
        const own = text === '[0]'
        const qualifier = { first: own ? '' : text, text }
        const external = own ? {} : ({ external: true } as const)
        found.push({ start: i, end: after, qualifier, address, name, ...external })
      }
      i = after
      continue
    }
    if (character === '#') {
      i += matchAt(ERROR_AT, formula, i)?.[0].length ?? 1
      continue
    }
    if (!STARTS_TOKEN.test(character) || isGlued(formula, i)) {
      i++
      continue
    }
    const qualifier = hasSheets ? matchAt(QUALIFIER_AT, formula, i) : null
    if (qualifier) {
      const qualifierEnd = i + qualifier[0].length
      const [address, name, after] = readTarget(formula, qualifierEnd)
      found.push({
        start: i,
        end: after,
        qualifier: {
          first: qualifier[1] ?? '',
          ...(qualifier[2] === undefined ? {} : { last: qualifier[2] }),
          text: formula.slice(i, qualifierEnd - 1),
        },
        address,
        name,
      })
      i = after
      continue
    }
    const address = readAddress(formula, i)
    if (address !== null) {
      found.push({ start: i, end: i + address.length, address, name: '' })
      i += address.length
      continue
    }
    const run = matchAt(RUN_AT, formula, i)?.[0] ?? character
    const start = i
    i += run.length
    // Table1[Column]: the bracket group belongs to the table name
    if (formula[i] === '[') {
      const end = bracketEnd(formula, i)
      i = end < 0 ? formula.length : end
    } else if (all && /^[^\p{N}$][^$]*$/u.test(run)) {
      found.push({ start, end: i, address: '', name: run })
    }
  }
  return found
}

/// A reference, or a range written as two ends on one sheet (`Data!A1:Data!A10`, `A1 : A10`,
/// `A1.:.A10`), which a shift must move as one range.
export interface SheetRange {
  readonly first: SheetReference
  readonly second?: SheetReference
  /** the text between the two ends, ':' with any spaces and periods */
  readonly separator: string
  readonly start: number
  readonly end: number
}

/// The formula's references with each two-ended range joined; `all` as for scanSheetReferences.
export function scanSheetRanges(formula: string, all = false): SheetRange[] {
  const references = scanSheetReferences(formula, all)
  const ranges: SheetRange[] = []
  for (let index = 0; index < references.length; index++) {
    const first = references[index]!
    const second = references[index + 1]
    const separator = second === undefined ? '' : formula.slice(first.end, second.start)
    const joined =
      second !== undefined &&
      /^\s*\.?:\.?\s*$/.test(separator) &&
      first.qualifier?.last === undefined &&
      second.qualifier?.last === undefined &&
      (second.qualifier === undefined ||
        sameSheetName(first.qualifier?.first ?? '', second.qualifier.first)) &&
      /^\$?[A-Za-z]+\$?[0-9]+$/.test(first.address) &&
      /^\$?[A-Za-z]+\$?[0-9]+$/.test(second.address)
    if (joined) {
      ranges.push({ first, second, separator, start: first.start, end: second.end })
      index++
    } else {
      ranges.push({ first, separator: '', start: first.start, end: first.end })
    }
  }
  return ranges
}

/// Rebuilds the formula with `edit`'s replacement for each reference it returns one for.
export function editSheetReferences(
  formula: string,
  edit: (reference: SheetReference) => string | undefined,
  all = false,
): string {
  let result = ''
  let at = 0
  for (const reference of scanSheetReferences(formula, all)) {
    const replacement = edit(reference)
    if (replacement === undefined) continue
    result += formula.slice(at, reference.start) + replacement
    at = reference.end
  }
  return at === 0 ? formula : result + formula.slice(at)
}

export function sameSheetName(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase()
}

function needsQuoting(name: string): boolean {
  return (
    !/^[A-Za-z_][A-Za-z0-9_.]*$/.test(name) ||
    /^[A-Za-z]{1,3}[0-9]+$/.test(name) ||
    /^(?:TRUE|FALSE)$/i.test(name) ||
    /^R[0-9]*C?[0-9]*$/i.test(name) ||
    /^C[0-9]*$/i.test(name)
  )
}

/// A qualifier for one sheet or a 3-D span, quoted when Excel requires it.
export function formatSheetQualifier(first: string, last?: string): string {
  const names = last === undefined ? [first] : [first, last]
  const joined = names.join(':')
  return names.some(needsQuoting) ? `'${joined.replaceAll("'", "''")}'` : joined
}

/// References qualified with oldName (either end of a 3-D span) name newName instead.
export function renameSheetInFormula(formula: string, oldName: string, newName: string): string {
  return editSheetReferences(formula, (reference) => {
    const qualifier = reference.qualifier
    if (qualifier === undefined) return undefined
    const first = sameSheetName(qualifier.first, oldName)
    const last = qualifier.last !== undefined && sameSheetName(qualifier.last, oldName)
    if (!first && !last) return undefined
    const text = formatSheetQualifier(
      first ? newName : qualifier.first,
      qualifier.last === undefined ? undefined : last ? newName : qualifier.last,
    )
    return `${text}!${reference.address}${reference.name}`
  })
}

/// True when the formula holds a reference qualified with sheetName (3-D spans by their ends).
export function formulaReferencesSheet(formula: string, sheetName: string): boolean {
  return scanSheetReferences(formula).some(
    ({ qualifier }) =>
      qualifier !== undefined &&
      (sameSheetName(qualifier.first, sheetName) ||
        (qualifier.last !== undefined && sameSheetName(qualifier.last, sheetName))),
  )
}

/// A hyperlink location read as a location, never as a formula: the sheet is everything
/// before the last '!', quoted or not (`Sales Data!A2` names the tab Sales Data), and
/// what follows is the cell or name. Undefined for a location without a sheet.
export function splitSheetLocation(
  location: string,
): { sheet: string; target: string } | undefined {
  const bang = location.lastIndexOf('!')
  if (bang <= 0) return undefined
  const written = location.slice(0, bang)
  const quoted = written.length > 1 && written.startsWith("'") && written.endsWith("'")
  return {
    sheet: quoted ? written.slice(1, -1).replaceAll("''", "'") : written,
    target: location.slice(bang + 1),
  }
}

/// A hyperlink location on oldName names newName instead.
export function renameSheetInLocation(location: string, oldName: string, newName: string): string {
  const split = splitSheetLocation(location)
  if (split === undefined || !sameSheetName(split.sheet, oldName)) return location
  return `${formatSheetQualifier(newName)}!${split.target}`
}

/// A hyperlink target that points into the workbook (`Data!A1`, `#Data!A1`) follows a
/// rename; a URL or file path does not.
export function renameSheetInLinkTarget(target: string, oldName: string, newName: string): string {
  if (/^[a-z][a-z0-9+.-]*:/i.test(target)) return target
  const hash = target.startsWith('#') ? '#' : ''
  return hash + renameSheetInLocation(target.slice(hash.length), oldName, newName)
}

/// The one grid-edge rule for a shifted address (the save writer and the CLI): a range's
/// far end pushed past the last row or column stops there, as Excel keeps
/// `$B$2:$B$1048576` ending at the last row when rows are inserted above it; a single cell
/// or a range's near end pushed off the grid is a deleted reference (null, #REF!).
export function clampToGrid(address: string | null): string | null {
  if (address === null) return null
  const ends = address.split(':')
  const clamped = ends.map((end, index) => {
    const match = /^(\$?)([A-Za-z]*)(\$?)([0-9]*)$/.exec(end)
    if (!match) return end
    const letters = match[2] ?? ''
    const digits = match[4] ?? ''
    const column = letters === '' ? 0 : columnIndex(letters)
    const row = digits === '' ? 0 : Number(digits) - 1
    if (column < GRID_COLUMNS && row < GRID_ROWS) return end
    if (index === 0 || ends.length === 1) return null
    return (
      (letters === '' ? '' : `${match[1]}${columnLabel(Math.min(column, GRID_COLUMNS - 1))}`) +
      (digits === '' ? '' : `${match[3]}${Math.min(row, GRID_ROWS - 1) + 1}`)
    )
  })
  return clamped.some((end) => end === null) ? null : clamped.join(':')
}

// A1-style token, optionally sheet-qualified: cell, cell range, whole-column
// range, or whole-row range. The leading guard keeps defined-name characters
// from being misread as references. The unquoted sheet qualifier accepts any
// Unicode letter — Excel allows unquoted non-ASCII sheet names (Arabic, CJK),
// and an ASCII-only qualifier made such references invisible to every
// consumer (the formula closure then never loaded their precedents).
export const FORMULA_REFERENCE_PATTERN = new RegExp(
  "(^|[^\\p{L}\\p{N}_.$'!:])" +
    "(?:('(?:[^']|'')+'|[\\p{L}_][\\p{L}\\p{N}_.]*)!)?" +
    '(\\$?[A-Z]{1,3}\\$?[0-9]+(?::\\$?[A-Z]{1,3}\\$?[0-9]+)?' +
    '|\\$?[A-Z]{1,3}:\\$?[A-Z]{1,3}' +
    '|\\$?[0-9]+:\\$?[0-9]+)' +
    '(?![0-9\\p{L}_(])',
  'gu',
)

export function qualifierMatches(qualifier: string, sheetName: string): boolean {
  const unquoted = qualifier.startsWith("'")
    ? qualifier.slice(1, -1).replaceAll("''", "'")
    : qualifier
  return unquoted.toLowerCase() === sheetName.toLowerCase()
}
