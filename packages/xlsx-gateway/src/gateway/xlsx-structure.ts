// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/// Structural row/column transforms for worksheet XML. Operations replay in
/// order; each rewrites row/cell addresses, same-sheet formula references,
/// merges, and range-scoped features (hyperlinks, autoFilter, data
/// validations, conditional formatting). Anything that cannot be shifted
/// safely throws — the save must fail closed rather than corrupt references.

import type { WorkbookStyleEdit } from '../shared/edit-schemas'
import {
  decodeXml,
  escapeElementText,
  scanElements,
  type ScannedElement,
  setAttribute,
  spliceSpans,
  strictTagAttributes,
} from '@gladoffice/ooxml-repair/opc'
import {
  clampToGrid,
  formatSheetQualifier,
  sameSheetName,
  scanSheetRanges,
  splitSheetLocation,
  type SheetReference,
} from '../glad/sheet-references'
import { moveAddress, moveReferences, type RangeMove } from '../glad/xlsx-move-range'
import { editDefinedNameBodies } from '../glad/xlsx-workbook-xml'

// the one sheet-reference reader (gateway, CLI and the renderer's journal)
export {
  formatSheetQualifier,
  formulaReferencesSheet,
  renameSheetInFormula,
  renameSheetInLinkTarget,
  renameSheetInLocation,
  splitSheetLocation,
} from '../glad/sheet-references'

/// Excel grid bounds, mirrored from gateway/xlsx-gateway.ts: importing them
/// would close a cycle, and this file already needs the row count to clamp.
const MAX_GRID_ROWS = 1_048_576
const MAX_GRID_COLUMNS = 16_384

export type StructuralOp =
  | RangeMove
  | {
      readonly kind: 'insert-rows' | 'remove-rows' | 'insert-cols' | 'remove-cols'
      readonly index: number
      readonly count: number
    }
  /// Whole-row move: rows [index, index+count) relocate to sit before the
  /// pre-move row `before`. A bijection (nothing is deleted), so row
  /// attributes travel with their rows and references never turn into #REF!.
  | {
      readonly kind: 'move-rows'
      readonly index: number
      readonly count: number
      readonly before: number
    }
  | { readonly kind: 'merge-cells' | 'unmerge-cells'; readonly range: CellArea }
  /// size: points for rows, character width for columns; null = sheet default.
  | {
      readonly kind: 'set-row-size' | 'set-col-size'
      readonly start: number
      readonly end: number
      readonly size: number | null
    }
  | {
      readonly kind: 'set-rows-hidden' | 'set-cols-hidden'
      readonly start: number
      readonly end: number
      readonly hidden: boolean
    }
  /// Column default format (Excel select-all/full-column semantics): resolved
  /// against each existing <col>'s style so widths/outline attrs survive.
  | {
      readonly kind: 'set-col-style'
      readonly start: number
      readonly end: number
      readonly style: WorkbookStyleEdit
    }
  /// level: absolute outline level 0-7 (0 removes the attribute); an omitted
  /// collapsed leaves the file's collapsed flag untouched.
  | {
      readonly kind: 'set-rows-outline' | 'set-cols-outline'
      readonly start: number
      readonly end: number
      readonly level: number
      readonly collapsed?: boolean
    }

export type AxisAttributeOp = Extract<StructuralOp, { start: number }>

/// True for operations that shift coordinates or reshape merges — the ones
/// whose sibling parts (drawing anchors, table ranges, calcChain) must move
/// with the sheet. Sizing and visibility changes don't move anything.
export function isShiftingOp(op: StructuralOp): boolean {
  return 'index' in op || 'range' in op
}

export interface CellArea {
  readonly startRow: number
  readonly endRow: number
  readonly startColumn: number
  readonly endColumn: number
}

export type RowColumnOp = Extract<StructuralOp, { index: number }>

export class StructuralShiftError extends Error {}

/// GladOffice: on the save path the part arrives in the canonical spelling
/// (canonical-xml.ts, read by PackageEditor), so the text patterns below read every
/// attribute however it was written (`<c r = "M2">` never gets a second `r`).
export function inferWorksheetAddresses(worksheetXml: string): string {
  const sheetDataOpen = /<sheetData\b[^>]*>/.exec(worksheetXml)
  const closeIndex = worksheetXml.lastIndexOf('</sheetData>')
  if (!sheetDataOpen || closeIndex < sheetDataOpen.index + sheetDataOpen[0].length) {
    return worksheetXml
  }

  const bodyStart = sheetDataOpen.index + sheetDataOpen[0].length
  const body = worksheetXml.slice(bodyStart, closeIndex)
  let currentRow = 0
  let firstRow = true
  let changed = false
  const normalizedBody = body.replace(/<row\b[^>]*?(?:\/>|>[\s\S]*?<\/row>)/g, (rowXml) => {
    const rowOpenEnd = rowXml.indexOf('>')
    if (rowOpenEnd === -1) return rowXml
    // The open tag keeps its closing `>` (or `/>`) so a self-closing row is
    // re-emitted as-is instead of gaining a stray `</row>`.
    const rowOpen = rowXml.slice(0, rowOpenEnd + 1)
    const selfClosing = rowOpen.endsWith('/>')
    const rowBody = selfClosing ? '' : rowXml.slice(rowOpenEnd + 1, rowXml.length - '</row>'.length)
    const explicitRow = readPositiveInteger(readTagAttribute(rowOpen, 'r'))
    const rowNumber = explicitRow ?? (firstRow ? 1 : currentRow + 1)
    firstRow = false
    currentRow = rowNumber
    let nextColumn = 0
    const rowAttributeMissing = readTagAttribute(rowOpen, 'r') === undefined
    let rowChanged = rowAttributeMissing
    const normalizedCells = rowBody.replace(/<c\b[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g, (cellXml) => {
      const cellOpenEnd = cellXml.indexOf('>')
      if (cellOpenEnd === -1) return cellXml
      const cellOpen = cellXml.slice(0, cellOpenEnd + 1)
      const cellSelfClosing = cellOpen.endsWith('/>')
      const cellBody = cellSelfClosing
        ? ''
        : cellXml.slice(cellOpenEnd + 1, cellXml.length - '</c>'.length)
      const explicitAddress = readTagAttribute(cellOpen, 'r')
      const parsed = explicitAddress === undefined ? null : parseA1(explicitAddress)
      nextColumn = parsed === null ? nextColumn + 1 : parsed.column + 1
      if (explicitAddress !== undefined) return cellXml
      rowChanged = true
      const address = `${columnToLetters(nextColumn - 1)}${rowNumber}`
      const normalizedOpen = addTagAttribute(cellOpen, 'r', address)
      return cellSelfClosing ? normalizedOpen : `${normalizedOpen}${cellBody}</c>`
    })
    const normalizedOpen = rowAttributeMissing
      ? addTagAttribute(rowOpen, 'r', String(rowNumber))
      : rowOpen
    changed ||= rowChanged
    return selfClosing
      ? `${normalizedOpen}${normalizedCells}`
      : `${normalizedOpen}${normalizedCells}</row>`
  })

  return changed
    ? worksheetXml.slice(0, bodyStart) + normalizedBody + worksheetXml.slice(closeIndex)
    : worksheetXml
}

function readTagAttribute(tag: string, name: string): string | undefined {
  return new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(tag)?.[1]
}

function setTagAttribute(tag: string, name: string, value: string): string {
  const pattern = new RegExp(`((?:^|\\s)${name}=")[^"]*(")`)
  if (!pattern.test(tag)) return addTagAttribute(tag, name, value)
  return tag.replace(
    pattern,
    (_match, prefix: string, suffix: string) => `${prefix}${value}${suffix}`,
  )
}

function addTagAttribute(tag: string, name: string, value: string): string {
  const nameEnd = /^<[^ \t\r\n/>]+/.exec(tag)?.[0].length ?? 1
  return `${tag.slice(0, nameEnd)} ${name}="${value}"${tag.slice(nameEnd)}`
}

function readPositiveInteger(value: string | undefined): number | undefined {
  if (value === undefined || !/^[0-9]+$/.test(value)) return undefined
  const number = Number(value)
  return number > 0 && Number.isSafeInteger(number) ? number : undefined
}

export function applyStructuralOps(
  worksheetXml: string,
  ops: readonly StructuralOp[],
  sheetName: string,
  /// Interns base-xf + delta into cellXfs and returns the new index; required
  /// for 'set-col-style' ops (undefined drops them — caller must supply it
  /// whenever such ops exist).
  resolveColStyle?: (baseXfIndex: number, delta: WorkbookStyleEdit) => number,
): string {
  let xml = ops.length === 0 ? worksheetXml : inferWorksheetAddresses(worksheetXml)
  let outlineTouched = false
  for (const op of ops) {
    if ('start' in op) {
      outlineTouched ||= 'level' in op
      xml =
        op.kind === 'set-row-size' ||
        op.kind === 'set-rows-hidden' ||
        op.kind === 'set-rows-outline'
          ? applyRowAttributeOp(xml, op)
          : applyColAttributeOp(xml, op, resolveColStyle)
      continue
    }
    if (op.kind === 'move-range') {
      xml = xml
        .replace(elementsNamed('hyperlink'), (link) =>
          editAnchor(link, 'ref', (ref) => moveAddress(ref, op)),
        )
        .replace(/<hyperlinks\b[^>]*>\s*<\/hyperlinks>/, '')
      continue
    }
    if (!('index' in op)) {
      xml = applyMergeOp(xml, op)
      continue
    }
    const axis: Axis = axisOf(op)
    const shift = toShift(op)
    if (axis === 'column') {
      xml = transformColumnOperation(xml, sheetName, shift)
    } else {
      xml = transformSheetRows(xml, shift)
      // anchored items in deleted rows go first, so a link and its destination deleted
      // together never reach the destination shift
      xml = transformRangedFeatures(xml, shift, axis)
      xml = transformFormulas(xml, sheetName, shift, axis)
    }
  }
  if (outlineTouched) xml = syncOutlineSummaryLevels(xml)
  return shiftOleObjectAnchors(xml, ops)
}

/// Embedded OLE objects anchor through the worksheet's own `<oleObjects>`
/// (`objectPr/anchor` with drawing-style from/to markers), not the drawing
/// part, so `shiftDrawingAnchors` never sees them. The renderer shifts the
/// in-memory `ole` visual on inserts/deletes; the saved anchor has to follow
/// or the object jumps back over the wrong cells on reopen.
export function shiftOleObjectAnchors(worksheetXml: string, ops: readonly StructuralOp[]): string {
  if (!worksheetXml.includes('<oleObjects')) return worksheetXml
  return worksheetXml.replace(/<oleObjects\b[\s\S]*?<\/oleObjects>/g, (block) =>
    shiftDrawingAnchors(block, ops),
  )
}

/// Legacy VML shapes carry an `<x:Anchor>` of eight comma-separated values:
/// col, colOff(px), row, rowOff(px), col2, colOff2, row2, rowOff2. Only the
/// OLE object shapes (`ObjectType="Pict"`) shift here — the renderer places
/// the object by that anchor when the x14 `objectPr` has none. Note shapes
/// stay untouched: their owning cell (`x:Row`/`x:Column`, comments part) is
/// not shifted by the structural pass either.
export function shiftVmlObjectAnchors(vmlXml: string, ops: readonly StructuralOp[]): string {
  const shifting = rowColumnOps(ops)
  if (shifting.length === 0 || !vmlXml.includes('ObjectType="Pict"')) return vmlXml
  return vmlXml.replace(/<v:shape\b[\s\S]*?<\/v:shape>/g, (shape) => {
    if (!/<x:ClientData\b[^>]*\bObjectType="Pict"/.test(shape)) return shape
    return shape.replace(
      /(<x:Anchor>)([^<]*)(<\/x:Anchor>)/,
      (_m, open: string, inner: string, close: string) => {
        const values = inner.split(',').map((part) => Number(part.trim()))
        if (values.length !== 8 || values.some((value) => !Number.isFinite(value))) return _m
        return `${open}${shiftVmlAnchorValues(values, shifting).join(', ')}${close}`
      },
    )
  })
}

/// Mirrors the drawing-anchor rules: swaps judge from/to as a pair, deletes
/// clamp marks inside the span to its start with a zeroed pixel offset.
function shiftVmlAnchorValues(values: readonly number[], ops: readonly RowColumnOp[]): number[] {
  const next = [...values]
  for (const op of ops) {
    const shift = toShift(op)
    // [col, colOff, row, rowOff, col2, colOff2, row2, rowOff2]
    const from = axisOf(op) === 'row' ? 2 : 0
    const to = from + 4
    if (shift.swap) {
      const moved = moveRange(next[from]!, next[to]!, shift)
      if (moved) {
        next[from] = moved.start
        next[to] = moved.end
      }
      continue
    }
    for (const at of [from, to]) {
      const moved = moveAnchorMark(next[at]!, shift)
      next[at] = moved.position
      if (moved.clamped) next[at + 1] = 0
    }
  }
  return next
}

/// Excel sizes the outline gutter from sheetFormatPr's outlineLevelRow/Col;
/// recompute both maxima after outline edits so the bars actually show.
function syncOutlineSummaryLevels(xml: string): string {
  let maxRow = 0
  for (const match of xml.matchAll(/<row\b[^>]*?\boutlineLevel="([0-9]+)"/g)) {
    maxRow = Math.max(maxRow, Number(match[1]))
  }
  let maxCol = 0
  for (const match of xml.matchAll(/<col\b[^>]*?\boutlineLevel="([0-9]+)"/g)) {
    maxCol = Math.max(maxCol, Number(match[1]))
  }
  const attributes =
    (maxRow > 0 ? ` outlineLevelRow="${maxRow}"` : '') +
    (maxCol > 0 ? ` outlineLevelCol="${maxCol}"` : '')
  const existing = /<sheetFormatPr\b([^>]*?)(\/?)>/.exec(xml)
  if (existing) {
    const kept = existing[1]!
      .replace(/\s+outlineLevelRow="[^"]*"/g, '')
      .replace(/\s+outlineLevelCol="[^"]*"/g, '')
    return (
      xml.slice(0, existing.index) +
      `<sheetFormatPr${kept}${attributes}${existing[2]}>` +
      xml.slice(existing.index + existing[0].length)
    )
  }
  if (!attributes) return xml
  const anchor = /<cols\b|<sheetData\b/.exec(xml)
  if (!anchor) return xml
  return (
    xml.slice(0, anchor.index) +
    `<sheetFormatPr defaultRowHeight="15"${attributes}/>` +
    xml.slice(anchor.index)
  )
}

function toRef(range: CellArea): string {
  return (
    `${columnToLetters(range.startColumn)}${range.startRow + 1}` +
    `:${columnToLetters(range.endColumn)}${range.endRow + 1}`
  )
}

function applyMergeOp(xml: string, op: Extract<StructuralOp, { range: CellArea }>): string {
  const ref = toRef(op.range)
  if (op.kind === 'unmerge-cells') {
    const without = xml.replace(new RegExp(`<mergeCell\\b[^>]*\\bref="${ref}"[^>]*/>`), '')
    return refreshMergeCount(without)
  }
  const element = `<mergeCell ref="${ref}"/>`
  if (xml.includes('</mergeCells>')) {
    return refreshMergeCount(xml.replace('</mergeCells>', () => `${element}</mergeCells>`))
  }
  // Schema order places mergeCells after autoFilter (when present), which in
  // turn follows sheetData.
  const section = `<mergeCells count="1">${element}</mergeCells>`
  const autoFilter = /<autoFilter\b[^>]*\/>|<autoFilter\b[^>]*>[\s\S]*?<\/autoFilter>/.exec(xml)
  if (autoFilter) {
    const insertAt = autoFilter.index + autoFilter[0].length
    return xml.slice(0, insertAt) + section + xml.slice(insertAt)
  }
  if (xml.includes('</sheetData>')) {
    return xml.replace('</sheetData>', () => `</sheetData>${section}`)
  }
  const emptySheetData = /<sheetData\s*\/>/
  if (emptySheetData.test(xml)) {
    return xml.replace(emptySheetData, (match) => `${match}${section}`)
  }
  throw new StructuralShiftError('Worksheet has no sheetData element.')
}

function formatSize(size: number): string {
  return String(Math.round(size * 100) / 100)
}

/// Sets `ht`/`customHeight` or `hidden` on every row in the span. Rows the
/// file never materialized are created in order — but only when the op sets
/// something (a default-reset on a missing row is already the default).
function applyRowAttributeOp(xml: string, op: AxisAttributeOp): string {
  // col-only op: never dispatched here, but narrow the union for the checks below
  if ('style' in op) return xml
  // start/end are 0-based. The op schema caps `row`, but a direct caller need
  // not, and an uncapped span materialises <row r="5000000">. Clamp the tail;
  // a span starting outside the grid is dropped rather than written onto the
  // last row in its place.
  const start = op.start
  const end = Math.min(op.end, MAX_GRID_ROWS - 1)
  if (start > end) return xml
  const seen = new Set<number>()
  let result = xml.replace(/<row\b([^>]*?)(\/>|>)/g, (full, attributes: string, close: string) => {
    const rowNumber = /(?:^|\s)r="([0-9]+)"/.exec(attributes)?.[1]
    if (rowNumber === undefined) return full
    const rowIndex = Number(rowNumber) - 1
    if (rowIndex < start || rowIndex > end) return full
    seen.add(rowIndex)
    let patched = attributes
    if ('size' in op) {
      patched = patched.replace(/\s*ht="[^"]*"/, '').replace(/\s*customHeight="[^"]*"/, '')
      if (op.size !== null) patched += ` ht="${formatSize(op.size)}" customHeight="1"`
    } else if ('level' in op) {
      patched = patched.replace(/\s*outlineLevel="[^"]*"/, '')
      if (op.level > 0) patched += ` outlineLevel="${op.level}"`
      if (op.collapsed !== undefined) {
        patched = patched.replace(/\s*collapsed="[^"]*"/, '')
        if (op.collapsed) patched += ' collapsed="1"'
      }
    } else {
      patched = patched.replace(/\s*hidden="[^"]*"/, '')
      if (op.hidden) patched += ' hidden="1"'
    }
    return `<row${patched}${close}`
  })
  const setsSomething =
    'size' in op
      ? op.size !== null
      : 'level' in op
        ? op.level > 0 || op.collapsed === true
        : op.hidden
  if (!setsSomething) return result
  const newAttributes =
    'size' in op
      ? ` ht="${formatSize(op.size ?? 0)}" customHeight="1"`
      : 'level' in op
        ? (op.level > 0 ? ` outlineLevel="${op.level}"` : '') +
          (op.collapsed ? ' collapsed="1"' : '')
        : ' hidden="1"'
  for (let rowIndex = start; rowIndex <= end; rowIndex += 1) {
    if (seen.has(rowIndex)) continue
    result = insertEmptyRow(result, rowIndex + 1, newAttributes)
  }
  return result
}

function insertEmptyRow(worksheetXml: string, rowNumber: number, attributes: string): string {
  const newRow = `<row r="${rowNumber}"${attributes}/>`
  const rowStartPattern = /<row\b[^>]*?\br="([1-9][0-9]*)"/g
  let match: RegExpExecArray | null
  while ((match = rowStartPattern.exec(worksheetXml)) !== null) {
    if (Number(match[1]) > rowNumber) {
      return worksheetXml.slice(0, match.index) + newRow + worksheetXml.slice(match.index)
    }
  }
  if (worksheetXml.includes('</sheetData>')) {
    return worksheetXml.replace('</sheetData>', () => `${newRow}</sheetData>`)
  }
  const emptySheetData = /<sheetData\s*\/>/
  if (emptySheetData.test(worksheetXml)) {
    return worksheetXml.replace(emptySheetData, () => `<sheetData>${newRow}</sheetData>`)
  }
  throw new StructuralShiftError('Worksheet has no sheetData element.')
}

interface ColDefinition {
  min: number
  max: number
  /// Attributes other than min/max, in original order.
  attrs: Map<string, string>
}

/// Rewrites the `<cols>` section for a width or visibility change. Existing
/// `<col>` ranges overlapping the span are split so untouched columns keep
/// their exact attributes.
function applyColAttributeOp(
  xml: string,
  op: AxisAttributeOp,
  resolveColStyle?: (baseXfIndex: number, delta: WorkbookStyleEdit) => number,
): string {
  if ('style' in op && resolveColStyle === undefined) return xml
  const existing: ColDefinition[] = []
  const section = /<cols\b[^>]*>([\s\S]*?)<\/cols>/.exec(xml)
  if (section?.[1]) {
    for (const element of section[1].matchAll(/<col\b([^>]*?)\/>/g)) {
      const attrs = new Map<string, string>()
      for (const attribute of (element[1] ?? '').matchAll(/([\w:]+)="([^"]*)"/g)) {
        if (attribute[1] && attribute[2] !== undefined) attrs.set(attribute[1], attribute[2])
      }
      const min = Number(attrs.get('min'))
      const max = Number(attrs.get('max'))
      if (!Number.isInteger(min) || !Number.isInteger(max)) continue
      attrs.delete('min')
      attrs.delete('max')
      existing.push({ min: min - 1, max: max - 1, attrs })
    }
  }

  const patch = (attrs: Map<string, string>): Map<string, string> => {
    const next = new Map(attrs)
    if ('style' in op) {
      const base = Number(next.get('style') ?? 0)
      next.set('style', String(resolveColStyle!(Number.isInteger(base) ? base : 0, op.style)))
    } else if ('size' in op) {
      next.delete('width')
      next.delete('customWidth')
      next.delete('bestFit')
      if (op.size !== null) {
        next.set('width', String(op.size))
        next.set('customWidth', '1')
      }
    } else if ('level' in op) {
      next.delete('outlineLevel')
      if (op.level > 0) next.set('outlineLevel', String(op.level))
      if (op.collapsed !== undefined) {
        next.delete('collapsed')
        if (op.collapsed) next.set('collapsed', '1')
      }
    } else {
      next.delete('hidden')
      if (op.hidden) next.set('hidden', '1')
    }
    return next
  }

  const result: ColDefinition[] = []
  for (const col of existing) {
    if (col.max < op.start || col.min > op.end) {
      result.push(col)
      continue
    }
    if (col.min < op.start)
      result.push({ min: col.min, max: op.start - 1, attrs: new Map(col.attrs) })
    result.push({
      min: Math.max(col.min, op.start),
      max: Math.min(col.max, op.end),
      attrs: patch(col.attrs),
    })
    if (col.max > op.end) result.push({ min: op.end + 1, max: col.max, attrs: new Map(col.attrs) })
  }
  // Span parts no existing <col> covered get an element carrying only the
  // change (unless the change is a reset back to the default).
  const setsSomething =
    'style' in op
      ? true
      : 'size' in op
        ? op.size !== null
        : 'level' in op
          ? op.level > 0 || op.collapsed === true
          : op.hidden
  if (setsSomething) {
    const covered = result
      .filter((col) => col.max >= op.start && col.min <= op.end)
      .sort((left, right) => left.min - right.min)
    let cursor = op.start
    const gaps: Array<{ min: number; max: number }> = []
    for (const col of covered) {
      if (col.min > cursor) gaps.push({ min: cursor, max: col.min - 1 })
      cursor = Math.max(cursor, col.max + 1)
    }
    if (cursor <= op.end) gaps.push({ min: cursor, max: op.end })
    for (const gap of gaps) {
      result.push({ min: gap.min, max: gap.max, attrs: patch(new Map()) })
    }
  }

  const kept = result
    .filter((col) => col.attrs.size > 0)
    .sort((left, right) => left.min - right.min)
  const serialized = kept
    .map((col) => {
      const attributes = [...col.attrs].map(([name, value]) => ` ${name}="${value}"`).join('')
      return `<col min="${col.min + 1}" max="${col.max + 1}"${attributes}/>`
    })
    .join('')
  const newSection = kept.length === 0 ? '' : `<cols>${serialized}</cols>`
  if (section) {
    return xml.replace(/<cols\b[^>]*>[\s\S]*?<\/cols>/, () => newSection)
  }
  if (newSection === '') return xml
  // Schema order places cols immediately before sheetData.
  const sheetData = /<sheetData\s*\/>|<sheetData\b[^>]*>/.exec(xml)
  if (!sheetData) throw new StructuralShiftError('Worksheet has no sheetData element.')
  return xml.slice(0, sheetData.index) + newSection + xml.slice(sheetData.index)
}

function refreshMergeCount(xml: string): string {
  return xml.replace(/<mergeCells\b[^>]*>([\s\S]*?)<\/mergeCells>/, (full, inner: string) => {
    const count = (inner.match(/<mergeCell\b/g) ?? []).length
    if (count === 0) return ''
    return full.replace(
      /(<mergeCells\b[^>]*\bcount=")[0-9]+(")/,
      (_m, prefix: string, suffix: string) => `${prefix}${count}${suffix}`,
    )
  })
}

const FORMULA_ELEMENTS = new Set([
  'f',
  'formula',
  'formula1',
  'formula2',
  'calculatedColumnFormula',
  'totalsRowFormula',
])

export type FormulaLocationKind = 'formula' | 'location'

/// Every place a worksheet, table or chart part keeps formula text, through `edit`:
/// elements named f in any prefix (<f>, <xm:f> of x14 validation, formatting and
/// sparklines, <c:f> or a default-namespace chart <f>), formula, formula1 and formula2,
/// a table's calculatedColumnFormula and totalsRowFormula and cfvo@val (kind formula), and
/// the location of a hyperlink that stays in this workbook (kind location; one with an r:id
/// opens another file). Read with the package's XML reader: named and numeric character
/// references and CDATA decoded, attributes in either quote; written back escaped. An
/// element holding other elements or none (a shared-formula follower) is left alone; a
/// part that is not well-formed fails, since its references could not all be read.
export function editFormulaLocations(
  xml: string,
  edit: (text: string, kind: FormulaLocationKind) => string,
  options: {
    /** a slice of a part (the text around or inside sheetData) */
    readonly fragment?: boolean
    /** the `ref` of a shared or array formula's <f> (its anchor range) */
    readonly anchor?: (ref: string) => string
  } = {},
): string {
  const elements = scanElements(
    xml,
    (local) => FORMULA_ELEMENTS.has(local) || local === 'cfvo' || local === 'hyperlink',
    options.fragment,
  )
  if (elements === null) throw new Error('A part could not be read to rewrite its formulas.')
  const unreadable = (): never => {
    throw new Error('A part has a formula location whose attributes cannot be read.')
  }
  const spans: { start: number; end: number; text: string }[] = []
  for (const element of elements) {
    if (FORMULA_ELEMENTS.has(element.local)) {
      if (options.anchor && element.local === 'f' && /\sref\s*=/.test(element.tag)) {
        const ref = (strictTagAttributes(element.tag) ?? unreadable()).get('ref')
        const moved = ref === undefined ? ref : options.anchor(ref)
        if (moved !== ref && moved !== undefined) {
          spans.push({
            start: element.start,
            end: element.tagEnd,
            text: setAttribute(element.tag, 'ref', moved),
          })
        }
      }
      if (element.text === undefined) continue
      const edited = edit(element.text, 'formula')
      if (edited !== element.text) {
        spans.push({
          start: element.contentStart,
          end: element.contentEnd,
          text: escapeXmlText(edited),
        })
      }
      continue
    }
    const attributes = strictTagAttributes(element.tag) ?? unreadable()
    const name = element.local === 'cfvo' ? 'val' : 'location'
    const value = attributes.get(name)
    if (value === undefined) continue
    // r:id (any prefix): the link opens another file, its location is that file's
    if (element.local === 'hyperlink' && [...attributes.keys()].some((key) => /:id$/.test(key)))
      continue
    const edited = edit(value, element.local === 'cfvo' ? 'formula' : 'location')
    if (edited !== value) {
      spans.push({
        start: element.start,
        end: element.tagEnd,
        text: setAttribute(element.tag, name, edited),
      })
    }
  }
  return spliceSpans(xml, spans)
}

/// True when any formula location of the part (editFormulaLocations) satisfies `test`.
export function someFormulaLocation(
  xml: string,
  test: (text: string, kind: FormulaLocationKind) => boolean,
): boolean {
  let found = false
  editFormulaLocations(xml, (text, kind) => {
    if (!found && test(text, kind)) found = true
    return text
  })
  return found
}

/// A hyperlink location on sheetName with its cell moved by the shift. A destination the
/// shift deletes keeps its text, as before locations moved: a link is not a formula, and
/// deleting the cells it opens must not fail the save.
function shiftLocation(location: string, sheetName: string, shift: Shift, axis: Axis): string {
  const split = splitSheetLocation(location)
  if (split === undefined || !sameSheetName(split.sheet, sheetName)) return location
  const target = shiftFormulaText(split.target, sheetName, shift, axis)
  return target === split.target || target.includes('#REF!')
    ? location
    : `${formatSheetQualifier(split.sheet)}!${target}`
}

/// Every formula location of a part shifted for a row/column op on sheetName: in another
/// sheet's part only references qualified with sheetName move; in a part of the sheet
/// itself (ownSheet: a table on it) unqualified references move too.
function shiftFormulaLocations(
  xml: string,
  sheetName: string,
  ops: readonly StructuralOp[],
  ownSheet: boolean,
): string {
  let result = xml
  for (const op of rowColumnOps(ops)) {
    const axis: Axis = axisOf(op)
    const shift = toShift(op)
    result = editFormulaLocations(result, (text, kind) =>
      kind === 'location'
        ? shiftLocation(text, sheetName, shift, axis)
        : shiftFormulaText(text, sheetName, shift, axis, !ownSheet),
    )
  }
  return result
}

/// A table part on the edited sheet: its calculated and totals formulas read that sheet
/// unqualified, so they move with its rows and columns.
export function shiftOwnTableFormulas(
  tableXml: string,
  sheetName: string,
  ops: readonly StructuralOp[],
): string {
  return shiftFormulaLocations(tableXml, sheetName, ops, true)
}

/// Rewrites references to the edited sheet inside another sheet's formulas
/// (only tokens qualified with the edited sheet's name shift).
export function shiftCrossSheetFormulas(
  otherWorksheetXml: string,
  editedSheetName: string,
  ops: readonly StructuralOp[],
): string {
  return shiftFormulaLocations(otherWorksheetXml, editedSheetName, ops, false)
}

/// Rewrites qualified references in workbook definedNames the same way.
export function shiftDefinedNames(
  workbookXml: string,
  editedSheetName: string,
  ops: readonly StructuralOp[],
): string {
  let xml = workbookXml
  for (const op of ops) {
    if (op.kind === 'move-range') {
      // the editor keeps print areas, print titles and filters where they were
      xml = editDefinedNameBodies(xml, (formula, name) =>
        name.startsWith('_xlnm') ? formula : moveReferences(formula, editedSheetName, op),
      )
    }
    if (!('index' in op)) continue
    const axis: Axis = axisOf(op)
    const shift = toShift(op)
    // formulas found by path, read as text and replaced by span (any prefix, CDATA read)
    xml = editDefinedNameBodies(xml, (formula) =>
      shiftFormulaText(formula, editedSheetName, shift, axis, true),
    )
  }
  return xml
}

/// Rewrites chart series references (f elements in any prefix) to the edited sheet.
export function shiftChartReferences(
  chartXml: string,
  editedSheetName: string,
  ops: readonly StructuralOp[],
): string {
  return ops.reduce(
    (xml, op) =>
      op.kind === 'move-range'
        ? editFormulaLocations(xml, (text) => moveReferences(text, editedSheetName, op))
        : shiftCrossSheetFormulas(xml, editedSheetName, [op]),
    chartXml,
  )
}

function rowColumnOps(ops: readonly StructuralOp[]): RowColumnOp[] {
  return ops.filter((op): op is RowColumnOp => 'index' in op)
}

/// Shifts twoCellAnchor/oneCellAnchor from/to markers in a drawing part along
/// the same op stream. Markers inside a deleted span clamp to its start (with
/// a zeroed offset) — objects are never dropped, only compressed.
/// absoluteAnchor is EMU-positioned and unaffected.
export function shiftDrawingAnchors(drawingXml: string, ops: readonly StructuralOp[]): string {
  let xml = drawingXml
  for (const op of rowColumnOps(ops)) {
    const axis: Axis = axisOf(op)
    const shift = toShift(op)
    const tag = axis === 'row' ? 'row' : 'col'
    if (shift.swap) {
      xml = swapDrawingAnchors(xml, shift, tag)
      continue
    }
    xml = xml.replace(
      /<((?:\w+:)?)(from|to)>([\s\S]*?)<\/\1\2>/g,
      (_full, ns: string, kind: string, inner: string) => {
        let clamped = false
        let patched = inner.replace(
          new RegExp(`(<(?:\\w+:)?${tag}>)([0-9]+)(</(?:\\w+:)?${tag}>)`),
          (_m, open: string, value: string, close: string) => {
            const moved = moveAnchorMark(Number(value), shift)
            clamped = moved.clamped
            return `${open}${moved.position}${close}`
          },
        )
        if (clamped) {
          patched = patched.replace(
            new RegExp(`(<(?:\\w+:)?${tag}Off>)-?[0-9]+(</(?:\\w+:)?${tag}Off>)`),
            (_m, open: string, close: string) => `${open}0${close}`,
          )
        }
        return `<${ns}${kind}>${patched}</${ns}${kind}>`
      },
    )
  }
  return xml
}

/// Swap-shift pass over a drawing part: from/to marks are judged as a PAIR
/// (independent remapping could tear an anchor whose ends straddle a block
/// boundary). moveRange supplies the three-way semantics: anchors outside or
/// spanning the swapped blocks stay put, anchors inside one block move with
/// it, partial contact fails closed. A worksheet `oleObjects` `<anchor>` is
/// the same from/to pair under another name.
function swapDrawingAnchors(xml: string, shift: BlockSwap, tag: string): string {
  const markPattern = (kind: string): RegExp =>
    new RegExp(`(<(?:\\w+:)?${kind}>[\\s\\S]*?<(?:\\w+:)?${tag}>)([0-9]+)(</(?:\\w+:)?${tag}>)`)
  const result = xml.replace(/<((?:\w+:)?)(twoCellAnchor|anchor)\b[\s\S]*?<\/\1\2>/g, (block) => {
    const from = markPattern('from').exec(block)
    const to = markPattern('to').exec(block)
    if (!from?.[2] || !to?.[2]) return block
    const moved = moveRange(Number(from[2]), Number(to[2]), shift)
    if (!moved || (moved.start === Number(from[2]) && moved.end === Number(to[2]))) return block
    return block
      .replace(
        markPattern('from'),
        (_m, open: string, _v, close: string) => `${open}${moved.start}${close}`,
      )
      .replace(
        markPattern('to'),
        (_m, open: string, _v, close: string) => `${open}${moved.end}${close}`,
      )
  })
  // oneCellAnchor is extent-based; its single mark remaps freely.
  return result.replace(/<((?:\w+:)?)oneCellAnchor\b[\s\S]*?<\/\1oneCellAnchor>/g, (block) => {
    const from = markPattern('from').exec(block)
    if (!from?.[2]) return block
    const moved = movePosition(Number(from[2]), shift)
    if (moved === null || moved === Number(from[2])) return block
    return block.replace(
      markPattern('from'),
      (_m, open: string, _v, close: string) => `${open}${moved}${close}`,
    )
  })
}

function moveAnchorMark(
  position: number,
  shift: LinearShift,
): { position: number; clamped: boolean } {
  if (shift.deleted) {
    if (position > shift.deleted.end) return { position: position + shift.delta, clamped: false }
    if (position >= shift.deleted.start) return { position: shift.deleted.start, clamped: true }
    return { position, clamped: false }
  }
  return {
    position: position >= shift.boundary ? position + shift.delta : position,
    clamped: false,
  }
}

export interface InsertedTableColumn {
  /// 0-based sheet column of the new table column, post-shift.
  column: number
  /// tableColumn/@id assigned to the new element.
  id: number
  /// Generated unique column name written into the part.
  name: string
}

export interface TableColumnInsertion {
  /// 0-based sheet row of the table header, post-shift; null without a header.
  headerRow: number | null
  columns: InsertedTableColumn[]
}

/// Shifts a table part's ref/autoFilter/sortState ranges along the op stream.
/// Column inserts and deletes inside the table reshape its tableColumns list
/// the way Excel does; each insertion is reported through `insertions` so the
/// caller can reconcile header cells. Fail-closed cases: deleting
/// header/totals rows, deleting all data rows or all table columns, merging
/// over the table.
export function shiftTablePart(
  tableXml: string,
  ops: readonly StructuralOp[],
  insertions?: TableColumnInsertion[],
): string {
  let xml = tableXml
  const records: TableColumnInsertion[] = []
  for (const op of ops) {
    if ('start' in op || op.kind === 'move-range') continue
    const table = parseTablePart(xml)
    if ('range' in op) {
      if (op.kind === 'merge-cells' && areasOverlap(op.range, table)) {
        throw new StructuralShiftError(`Merging cells over table "${table.name}" is not supported.`)
      }
      continue
    }
    const axis: Axis = axisOf(op)
    const shift = toShift(op)
    remapInsertionRecords(records, shift, axis)
    if (axis === 'row') assertTableRowShiftSupported(table, shift)
    else xml = reshapeTableColumns(xml, table, shift, records)
    xml = xml.replace(
      /(<(?:table|autoFilter|sortState|sortCondition)\b[^>]*?\bref=")([^"]+)(")/g,
      (full, prefix: string, ref: string, suffix: string) => {
        const moved = moveRefRange(ref, shift, axis)
        return moved === null ? full : `${prefix}${moved}${suffix}`
      },
    )
  }
  insertions?.push(...records)
  return xml
}

/// Earlier insertions recorded post-op coordinates; later ops in the same
/// batch move them along.
function remapInsertionRecords(records: TableColumnInsertion[], shift: Shift, axis: Axis): void {
  for (const record of records) {
    if (axis === 'row') {
      if (record.headerRow === null) continue
      record.headerRow = movePosition(record.headerRow, shift) ?? record.headerRow
      continue
    }
    record.columns = record.columns.flatMap((column) => {
      const moved = movePosition(column.column, shift)
      return moved === null ? [] : [{ ...column, column: moved }]
    })
  }
}

interface TableColumnElement {
  readonly start: number
  readonly end: number
  readonly id: number
  readonly name: string
}

function listTableColumns(tableXml: string): TableColumnElement[] {
  const elements: TableColumnElement[] = []
  const pattern = /<tableColumn\b[^>]*?(?:\/>|>[\s\S]*?<\/tableColumn>)/g
  let match: RegExpExecArray | null
  while ((match = pattern.exec(tableXml)) !== null) {
    const open = /^<tableColumn\b[^>]*/.exec(match[0])?.[0] ?? ''
    elements.push({
      start: match.index,
      end: match.index + match[0].length,
      id: Number(/\bid="([0-9]+)"/.exec(open)?.[1] ?? '0'),
      name: decodeEntities(/\bname="([^"]*)"/.exec(open)?.[1] ?? ''),
    })
  }
  return elements
}

/// Excel semantics for column inserts/deletes overlapping the table: the ref
/// grows or shrinks (done by the caller's ref pass), new plain tableColumn
/// elements appear at the insertion point with unique "ColumnN" names, deleted
/// columns disappear with their filter criteria, and filterColumn/@colId
/// (table-relative) follows the reshaped list.
function reshapeTableColumns(
  tableXml: string,
  table: TablePartArea,
  shift: Shift,
  records: TableColumnInsertion[],
): string {
  if (shift.swap) return tableXml
  const width = table.endColumn - table.startColumn + 1
  if (shift.deleted) {
    const { start, end } = shift.deleted
    if (!spansOverlap(start, end, table.startColumn, table.endColumn)) return tableXml
    if (start <= table.startColumn && end >= table.endColumn) {
      throw new StructuralShiftError(
        `Deleting all columns of table "${table.name}" is not supported — delete the table first.`,
      )
    }
    const first = Math.max(start, table.startColumn) - table.startColumn
    const last = Math.min(end, table.endColumn) - table.startColumn
    return removeTableColumns(tableXml, table, width, first, last)
  }
  if (shift.boundary <= table.startColumn || shift.boundary > table.endColumn) return tableXml
  return insertTableColumns(tableXml, table, width, shift.boundary, shift.delta, records)
}

function tableColumnsOrAbort(
  tableXml: string,
  table: TablePartArea,
  width: number,
): TableColumnElement[] {
  const columns = listTableColumns(tableXml)
  if (columns.length !== width) {
    throw new StructuralShiftError(
      `Table "${table.name}" has ${columns.length} column entries for ${width} columns — aborted.`,
    )
  }
  return columns
}

function insertTableColumns(
  tableXml: string,
  table: TablePartArea,
  width: number,
  boundary: number,
  count: number,
  records: TableColumnInsertion[],
): string {
  const columns = tableColumnsOrAbort(tableXml, table, width)
  const position = boundary - table.startColumn
  const taken = new Set(columns.map((column) => column.name.toLowerCase()))
  let nextId = Math.max(0, ...columns.map((column) => column.id)) + 1
  let seed = 1
  const record: TableColumnInsertion = {
    headerRow: table.headerRows > 0 ? table.startRow : null,
    columns: [],
  }
  let inserted = ''
  for (let offset = 0; offset < count; offset += 1) {
    let name = `Column${seed}`
    while (taken.has(name.toLowerCase())) {
      seed += 1
      name = `Column${seed}`
    }
    taken.add(name.toLowerCase())
    inserted += `<tableColumn id="${nextId}" name="${name}"/>`
    record.columns.push({ column: boundary + offset, id: nextId, name })
    nextId += 1
  }
  records.push(record)
  const at = columns[position]!.start
  let xml = tableXml.slice(0, at) + inserted + tableXml.slice(at)
  xml = setTableColumnsCount(xml, width + count)
  return xml.replace(
    /(<filterColumn\b[^>]*?\bcolId=")([0-9]+)(")/g,
    (full, prefix: string, colId: string, suffix: string) =>
      Number(colId) >= position ? `${prefix}${Number(colId) + count}${suffix}` : full,
  )
}

function removeTableColumns(
  tableXml: string,
  table: TablePartArea,
  width: number,
  first: number,
  last: number,
): string {
  const columns = tableColumnsOrAbort(tableXml, table, width)
  const removed = last - first + 1
  let xml = tableXml.slice(0, columns[first]!.start) + tableXml.slice(columns[last]!.end)
  xml = setTableColumnsCount(xml, width - removed)
  xml = xml.replace(
    /<filterColumn\b[^>]*?\bcolId="([0-9]+)"[^>]*?(?:\/>|>[\s\S]*?<\/filterColumn>)/g,
    (full, colId: string) => {
      const id = Number(colId)
      if (id >= first && id <= last) return ''
      if (id > last) {
        return full.replace(
          /(\bcolId=")[0-9]+(")/,
          (_m, prefix: string, suffix: string) => `${prefix}${id - removed}${suffix}`,
        )
      }
      return full
    },
  )
  // Sort conditions on removed columns would keep a stale ref (the shared ref
  // pass leaves unmappable ranges alone) — drop them, and an emptied sortState.
  const deletedStart = table.startColumn + first
  const deletedEnd = table.startColumn + last
  xml = xml.replace(/<sortCondition\b[^>]*?\bref="([^"]+)"[^>]*?\/>/g, (full, ref: string) => {
    const parts = ref.split(':')
    const startRef = parseA1(parts[0] ?? '')
    const endRef = parseA1(parts[1] ?? parts[0] ?? '')
    if (!startRef || !endRef) return full
    return startRef.column >= deletedStart && endRef.column <= deletedEnd ? '' : full
  })
  return xml.replace(/<sortState\b[^>]*>\s*<\/sortState>/g, '')
}

function setTableColumnsCount(tableXml: string, count: number): string {
  return tableXml.replace(
    /(<tableColumns\b[^>]*?\bcount=")[0-9]+(")/,
    (_m, prefix: string, suffix: string) => `${prefix}${count}${suffix}`,
  )
}

interface TablePartArea extends CellArea {
  readonly name: string
  readonly headerRows: number
  readonly totalsRows: number
}

function parseTablePart(tableXml: string): TablePartArea {
  const open = /<table\b[^>]*>/.exec(tableXml)?.[0]
  const ref = open === undefined ? undefined : /\bref="([^"]+)"/.exec(open)?.[1]
  const [startRef, endRef] = (ref ?? '').split(':')
  const start = parseA1(startRef ?? '')
  const end = parseA1(endRef ?? startRef ?? '')
  if (!open || !start || !end) {
    throw new StructuralShiftError('An Excel table part has no readable ref — aborted.')
  }
  return {
    name: /\bname="([^"]*)"/.exec(open)?.[1] ?? 'Table',
    startRow: start.row,
    endRow: end.row,
    startColumn: start.column,
    endColumn: end.column,
    headerRows: Number(/\bheaderRowCount="([0-9]+)"/.exec(open)?.[1] ?? '1'),
    totalsRows: Number(/\btotalsRowCount="([0-9]+)"/.exec(open)?.[1] ?? '0'),
  }
}

function spansOverlap(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  return aStart <= bEnd && bStart <= aEnd
}

function areasOverlap(a: CellArea, b: CellArea): boolean {
  return (
    spansOverlap(a.startRow, a.endRow, b.startRow, b.endRow) &&
    spansOverlap(a.startColumn, a.endColumn, b.startColumn, b.endColumn)
  )
}

function assertTableRowShiftSupported(table: TablePartArea, shift: Shift): void {
  if (shift.swap) {
    assertTableRowMoveSupported(table, shift.swap)
    return
  }
  if (!shift.deleted) return
  const { start, end } = shift.deleted
  if (
    table.headerRows > 0 &&
    spansOverlap(start, end, table.startRow, table.startRow + table.headerRows - 1)
  ) {
    throw new StructuralShiftError(
      `Deleting the header row of table "${table.name}" is not supported.`,
    )
  }
  if (
    table.totalsRows > 0 &&
    spansOverlap(start, end, table.endRow - table.totalsRows + 1, table.endRow)
  ) {
    throw new StructuralShiftError(
      `Deleting the totals row of table "${table.name}" is not supported.`,
    )
  }
  const moved = moveRange(table.startRow, table.endRow, shift)
  const dataRows =
    moved === null ? 0 : moved.end - moved.start + 1 - table.headerRows - table.totalsRows
  if (dataRows < 1) {
    throw new StructuralShiftError(
      `Deleting these rows would leave table "${table.name}" without data rows — not supported.`,
    )
  }
}

/// Whole-table relocation (table fully inside one swapped block) and data-row
/// reorders inside the table are fine; a move that would relocate the header
/// or totals row relative to the data fails closed. Boundary tears are left
/// to moveRange on the table ref.
function assertTableRowMoveSupported(table: TablePartArea, swap: BlockSwap['swap']): void {
  const within = (span: Span): boolean => table.startRow >= span.start && table.endRow <= span.end
  if (within(swap.first) || within(swap.second)) return
  const overlapsEnvelope = (start: number, end: number): boolean =>
    spansOverlap(start, end, swap.first.start, swap.second.end)
  if (!overlapsEnvelope(table.startRow, table.endRow)) return
  if (
    table.headerRows > 0 &&
    overlapsEnvelope(table.startRow, table.startRow + table.headerRows - 1)
  ) {
    throw new StructuralShiftError(
      `Moving the header row of table "${table.name}" is not supported.`,
    )
  }
  if (table.totalsRows > 0 && overlapsEnvelope(table.endRow - table.totalsRows + 1, table.endRow)) {
    throw new StructuralShiftError(
      `Moving the totals row of table "${table.name}" is not supported.`,
    )
  }
}

type Axis = 'row' | 'column'

interface Span {
  readonly start: number
  readonly end: number
}

interface LinearShift {
  readonly swap?: undefined
  /// 0-based first affected index on the op's axis.
  readonly boundary: number
  /// positive for insert, negative for delete
  readonly delta: number
  /// inclusive deleted index range in the pre-op space, or null for inserts
  readonly deleted: { start: number; end: number } | null
}

/// A whole-row move expressed as two adjacent index blocks swapping places —
/// a bijection over the axis, so positions never map to null.
interface BlockSwap {
  readonly swap: { readonly first: Span; readonly second: Span }
}

type Shift = LinearShift | BlockSwap

function axisOf(op: RowColumnOp): Axis {
  return op.kind === 'insert-cols' || op.kind === 'remove-cols' ? 'column' : 'row'
}

function toShift(op: RowColumnOp): Shift {
  if (op.kind === 'move-rows') {
    if (op.before >= op.index && op.before <= op.index + op.count) {
      throw new StructuralShiftError('A row move has a target inside the moved block — aborted.')
    }
    return op.before > op.index
      ? {
          swap: {
            first: { start: op.index, end: op.index + op.count - 1 },
            second: { start: op.index + op.count, end: op.before - 1 },
          },
        }
      : {
          swap: {
            first: { start: op.before, end: op.index - 1 },
            second: { start: op.index, end: op.index + op.count - 1 },
          },
        }
  }
  if (op.kind === 'insert-rows' || op.kind === 'insert-cols') {
    return { boundary: op.index, delta: op.count, deleted: null }
  }
  return {
    boundary: op.index,
    delta: -op.count,
    deleted: { start: op.index, end: op.index + op.count - 1 },
  }
}

/// Shifts a single 0-based position; null means it was deleted.
function movePosition(position: number, shift: Shift): number | null {
  if (shift.swap) {
    const { first, second } = shift.swap
    if (position >= first.start && position <= first.end) {
      return position + (second.end - second.start + 1)
    }
    if (position >= second.start && position <= second.end) {
      return position - (first.end - first.start + 1)
    }
    return position
  }
  if (shift.deleted) {
    if (position >= shift.deleted.start && position <= shift.deleted.end) return null
    return position > shift.deleted.end ? position + shift.delta : position
  }
  return position >= shift.boundary ? position + shift.delta : position
}

/// Shifts an inclusive 0-based range. Deleting part of it shrinks it (Excel
/// semantics for merges, scoped ranges, and SUM-style range references);
/// null only when the whole range is deleted. Inserting inside expands it.
/// For swaps the mapping is three-way: ranges outside or containing the
/// swapped blocks stay put, ranges inside one block move with it, and
/// anything partially overlapping fails closed — there is no faithful
/// single-range image of a torn range.
function moveRange(
  start: number,
  end: number,
  shift: Shift,
): { start: number; end: number } | null {
  if (shift.swap) {
    const { first, second } = shift.swap
    if (end < first.start || start > second.end) return { start, end }
    if (start <= first.start && end >= second.end) return { start, end }
    if (start >= first.start && end <= first.end) {
      const delta = second.end - second.start + 1
      return { start: start + delta, end: end + delta }
    }
    if (start >= second.start && end <= second.end) {
      const delta = first.end - first.start + 1
      return { start: start - delta, end: end - delta }
    }
    throw new StructuralShiftError(
      'A range partially overlaps the moved rows — the move cannot be saved.',
    )
  }
  if (shift.deleted) {
    const { start: ds, end: de } = shift.deleted
    if (start >= ds && end <= de) return null
    const newStart = start > de ? start + shift.delta : start >= ds ? ds : start
    const newEnd = end > de ? end + shift.delta : end >= ds ? ds - 1 : end
    return newEnd < newStart ? null : { start: newStart, end: newEnd }
  }
  return {
    start: start >= shift.boundary ? start + shift.delta : start,
    end: end >= shift.boundary ? end + shift.delta : end,
  }
}

/// Where the line now at `position` stood before the shift (an inserted line never is asked for).
function positionBefore(position: number, shift: Shift): number {
  if (shift.swap) {
    const { first, second } = shift.swap
    if (position < first.start || position > second.end) return position
    return position <= first.start + second.end - second.start
      ? position + (first.end - first.start + 1)
      : position - (second.end - second.start + 1)
  }
  const start = shift.deleted ? shift.deleted.start : shift.boundary + shift.delta
  return position >= start ? position - shift.delta : position
}

/// A row or cell an insert pushes past the last row or column: a format goes; content is
/// never dropped, as Excel refuses such an insert.
function pushedOffGrid(xml: string, line: 'row' | 'column'): '' {
  if (!/<(?:v|f|is)\b/.test(xml)) return ''
  throw new StructuralShiftError(`The insert would push content past the last ${line} — aborted.`)
}

function transformSheetRows(xml: string, shift: Shift): string {
  const renumbered = xml.replace(
    /<row\b[^>]*?\br="([0-9]+)"[^>]*?(?:\/>|>[\s\S]*?<\/row>)/g,
    (full, rowNumber: string) => {
      const moved = movePosition(Number(rowNumber) - 1, shift)
      if (moved === null) return ''
      if (moved === Number(rowNumber) - 1) return full
      if (moved >= MAX_GRID_ROWS) return pushedOffGrid(full, 'row')
      const patched = full.replace(
        /(<row\b[^>]*?\br=")[0-9]+(")/,
        (_m, prefix: string, suffix: string) => `${prefix}${moved + 1}${suffix}`,
      )
      // Cell addresses inside the row carry the row number too.
      return patched.replace(
        /(<c\b[^>]*?\br="[A-Z]{1,3})[0-9]+(")/g,
        (_m, prefix: string, suffix: string) => `${prefix}${moved + 1}${suffix}`,
      )
    },
  )
  // Inserts and deletes renumber monotonically, so document order survives;
  // a swap does not — Excel requires sheetData rows in ascending order.
  return shift.swap ? sortSheetDataRows(renumbered) : renumbered
}

function sortSheetDataRows(xml: string): string {
  const section = /<sheetData\b[^>]*>([\s\S]*?)<\/sheetData>/.exec(xml)
  if (!section?.[1]) return xml
  const rows: { index: number; text: string }[] = []
  const leftover = section[1].replace(
    /<row\b[^>]*?\br="([0-9]+)"[^>]*?(?:\/>|>[\s\S]*?<\/row>)/g,
    (full, rowNumber: string) => {
      rows.push({ index: Number(rowNumber), text: full })
      return ''
    },
  )
  if (leftover.trim() !== '') {
    throw new StructuralShiftError('sheetData holds content other than rows — move aborted.')
  }
  rows.sort((a, b) => a.index - b.index)
  const body = rows.map((row) => row.text).join('')
  return (
    xml.slice(0, section.index) +
    `${section[0].slice(0, section[0].indexOf('>') + 1)}${body}</sheetData>` +
    xml.slice(section.index + section[0].length)
  )
}

/**
 * A column operation used to run four whole-worksheet replacements in
 * sequence (row spans/cells, formulas, ranged features, and <col> metadata).
 * A dense 300MB worksheet retained several generations of those strings and
 * exhausted Electron's V8 heap. Split around sheetData so all row/cell work
 * happens in one pass while the small prefix/suffix carry the metadata work.
 */
function transformColumnOperation(xml: string, sheetName: string, shift: Shift): string {
  const sheetDataOpen = /<sheetData\b[^>]*>/.exec(xml)
  const closeIndex = xml.lastIndexOf('</sheetData>')
  if (!sheetDataOpen || closeIndex < sheetDataOpen.index) {
    let fallback = transformSheetColumns(xml, shift)
    fallback = transformRangedFeatures(fallback, shift, 'column')
    fallback = transformFormulas(fallback, sheetName, shift, 'column')
    return transformColDefinitions(fallback, shift)
  }
  const bodyStart = sheetDataOpen.index + sheetDataOpen[0].length
  const originalPrefix = xml.slice(0, bodyStart)
  const body = xml.slice(bodyStart, closeIndex)
  const originalSuffix = xml.slice(closeIndex)

  let prefix = transformRangedFeatures(originalPrefix, shift, 'column')
  prefix = transformFormulas(prefix, sheetName, shift, 'column')
  prefix = transformColDefinitions(prefix, shift)
  let suffix = transformRangedFeatures(originalSuffix, shift, 'column')
  suffix = transformFormulas(suffix, sheetName, shift, 'column')

  // Cursor walk with a per-row early exit: a row whose rightmost cell sits
  // left of the shift and that holds no formulas cannot change, so it stays
  // inside a contiguous zero-copy slice of the original body (and keeps its
  // still-accurate spans hint). Appending a column to an 88k-row sheet used
  // to rebuild all 300MB of rows for nothing.
  const affectsFrom = shift.swap
    ? Math.min(shift.swap.first.start, shift.swap.second.start)
    : shift.deleted
      ? shift.deleted.start
      : shift.boundary
  const rowOpenPattern = /<row\b[^>]*>/g
  const parts: string[] = []
  let cursor = 0
  // Rolling occurrence pointers: every '<f' and ' r="' position in the body
  // is visited once across all rows, keeping the per-row skip test O(1)
  // amortized (a bounded indexOf per row would rescan to the end of a 300MB
  // body on every formula-free row).
  let formulaAt = body.indexOf('<f')
  let referenceAt = body.indexOf(' r="')
  let openMatch: RegExpExecArray | null
  while ((openMatch = rowOpenPattern.exec(body)) !== null) {
    const openTag = openMatch[0]
    const rowStart = openMatch.index
    let rowEnd: number
    if (openTag.endsWith('/>')) {
      rowEnd = rowStart + openTag.length
    } else {
      const closePosition = body.indexOf('</row>', rowStart + openTag.length)
      if (closePosition === -1) break
      rowEnd = closePosition + '</row>'.length
      rowOpenPattern.lastIndex = rowEnd
    }
    while (formulaAt !== -1 && formulaAt < rowStart) formulaAt = body.indexOf('<f', formulaAt + 2)
    let lastReference = -1
    while (referenceAt !== -1 && referenceAt < rowEnd) {
      if (referenceAt >= rowStart) lastReference = referenceAt
      referenceAt = body.indexOf(' r="', referenceAt + 4)
    }
    const hasFormula = formulaAt !== -1 && formulaAt < rowEnd
    if (!hasFormula && columnShiftSkipsRow(body, lastReference, rowEnd, affectsFrom)) continue
    const full = body.slice(rowStart, rowEnd)
    let row = full.replace(/(<row\b[^>]*?)\s+spans="[^"]*"/, (_match, start: string) => start)
    row = row.replace(
      /<c\b[^>]*?\br="([A-Z]{1,3})[0-9]+"[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g,
      (cell, letters: string) => {
        const column = lettersToColumn(letters)
        const moved = movePosition(column, shift)
        if (moved === null) return ''
        if (moved === column) return cell
        if (moved >= MAX_GRID_COLUMNS) return pushedOffGrid(cell, 'column')
        return cell.replace(
          /(<c\b[^>]*?\br=")[A-Z]{1,3}([0-9]+")/,
          (_match, start: string, end: string) => `${start}${columnToLetters(moved)}${end}`,
        )
      },
    )
    row = transformFormulas(row, sheetName, shift, 'column')
    if (row === full) continue
    parts.push(body.slice(cursor, openMatch.index), row)
    cursor = rowEnd
  }
  // Full identity: hand back the original string so downstream regex passes
  // never flatten a rope into one more full-size generation.
  if (parts.length === 0 && prefix === originalPrefix && suffix === originalSuffix) return xml
  const transformedBody = parts.length === 0 ? body : parts.join('') + body.slice(cursor)
  return `${prefix}${transformedBody}${suffix}`
}

/// True when a column shift provably cannot alter the formula-free row whose
/// rightmost ' r="' occurrence starts at lastReference: that reference is
/// left of every shifted column. Works on the parent string with index
/// arithmetic so a skipped row allocates nothing. Conservative — any doubt
/// returns false and the row takes the full transform.
function columnShiftSkipsRow(
  body: string,
  lastReference: number,
  end: number,
  affectsFrom: number,
): boolean {
  // No reference at all: a row with no addressed cells.
  if (lastReference === -1) return true
  let index = lastReference + 4
  let column = 0
  let sawLetter = false
  while (index < end) {
    const code = body.charCodeAt(index)
    if (code < 65 || code > 90) break
    column = column * 26 + (code - 64)
    sawLetter = true
    index += 1
  }
  // Letterless r= is the row's own number attribute: a row with no cells.
  if (!sawLetter) return true
  return column - 1 < affectsFrom
}

function transformSheetColumns(xml: string, shift: Shift): string {
  // Row span hints go stale after a column shift; Excel rebuilds them.
  let result = xml.replace(/(<row\b[^>]*?)\s+spans="[^"]*"/g, (_m, prefix: string) => prefix)
  result = result.replace(
    /<c\b[^>]*?\br="([A-Z]{1,3})[0-9]+"[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g,
    (full, letters: string) => {
      const moved = movePosition(lettersToColumn(letters), shift)
      if (moved === null) return ''
      if (moved === lettersToColumn(letters)) return full
      if (moved >= MAX_GRID_COLUMNS) return pushedOffGrid(full, 'column')
      return full.replace(
        /(<c\b[^>]*?\br=")[A-Z]{1,3}([0-9]+")/,
        (_m, prefix: string, suffix: string) => `${prefix}${columnToLetters(moved)}${suffix}`,
      )
    },
  )
  return result
}

function transformColDefinitions(xml: string, shift: Shift): string {
  // Attribute order carries no meaning in XML, so read min/max by name rather
  // than assuming min comes first: the old pattern only matched the schema
  // order, and a <col> written max-before-min was left unshifted, stranding
  // its width on the wrong columns after an insert or delete.
  return xml.replace(/<col\b([^>]*?)\/>/g, (full, attributes: string) => {
    const min = readPositiveInteger(readTagAttribute(attributes, 'min'))
    const max = readPositiveInteger(readTagAttribute(attributes, 'max'))
    if (min === undefined || max === undefined) return full
    const moved = moveRange(min - 1, max - 1, shift)
    if (moved === null || moved.start >= MAX_GRID_COLUMNS) return ''
    return setTagAttribute(
      setTagAttribute(full, 'min', String(moved.start + 1)),
      'max',
      String(Math.min(moved.end + 1, MAX_GRID_COLUMNS)),
    )
  })
}

/// Rewrites `<f>` bodies plus shared/array formula `ref` attributes, and the
/// `<formula>`/`<formula1>`/`<formula2>` bodies of conditional formatting and
/// data validation rules.
function transformFormulas(xml: string, sheetName: string, shift: Shift, axis: Axis): string {
  // the same XML read and escaped write as renames: CDATA stays text, thresholds and the
  // sheet's own hyperlink locations move with the formulas
  return editFormulaLocations(
    xml,
    (text, kind) =>
      kind === 'location'
        ? shiftLocation(text, sheetName, shift, axis)
        : shiftFormulaText(text, sheetName, shift, axis),
    {
      fragment: true,
      anchor: (ref) => {
        // A shared/array anchor spanning the swapped blocks would have its si expansion
        // reordered underneath it — only wholesale moves of the anchor (or no contact at
        // all) are safe.
        if (shift.swap && axis === 'row') assertSwapKeepsAnchorIntact(ref, shift.swap)
        const moved = moveRefRange(ref, shift, axis)
        if (moved === null) {
          throw new StructuralShiftError('Deletion would remove a shared formula anchor — aborted.')
        }
        return moved
      },
    },
  )
}

/// Shifts merges and range-scoped feature elements. Elements whose every
/// range is deleted are removed outright.
// an open tag read quote by quote, so a '>' inside an attribute value never ends it
const TAG_BODY = String.raw`(?:[^>"']|"[^"]*"|'[^']*')*`
const OPEN_TAG = new RegExp(`^<${TAG_BODY}>`)

/// An element whose open tag's `name` attribute (read with the package's attribute
/// reader, either quote) is replaced by `edit`; null from `edit` drops the element.
function editAnchor(element: string, name: string, edit: (value: string) => string | null): string {
  const open = OPEN_TAG.exec(element)?.[0]
  if (open === undefined) return element
  const attributes = strictTagAttributes(open)
  if (attributes === null) {
    throw new StructuralShiftError(`An element with a ${name} cannot be read — aborted.`)
  }
  const value = attributes.get(name)
  if (!value) return element
  const edited = edit(value)
  if (edited === null) return ''
  return edited === value ? element : setAttribute(open, name, edited) + element.slice(open.length)
}

/// A space-separated range list (any XML whitespace) after the shift; null when every
/// range is deleted.
function moveRangeList(value: string, shift: Shift, axis: Axis): string | null {
  const moved = value
    .split(/\s+/)
    .filter((ref) => ref !== '')
    .map((ref) => moveRefRange(ref, shift, axis))
    .filter((ref): ref is string => ref !== null)
  return moved.length === 0 ? null : moved.join(' ')
}

/// A rule's formulas are written for the first cell of its first range (`from`, before the
/// shift). When the shift leaves another cell first in `to`, they are written for that cell, so
/// that moving them keeps what the rule says of every cell.
function forFirstCell(
  from: string,
  to: string,
  shift: Shift,
  axis: Axis,
): ((formula: string) => string) | null {
  const [was, now] = [from, to].map((list) => parseA1(list.trim().split(/[\s:]/)[0] ?? ''))
  if (!was || !now) return null
  const rows = axis === 'row' ? positionBefore(now.row, shift) - was.row : now.row - was.row
  const columns =
    axis === 'column' ? positionBefore(now.column, shift) - was.column : now.column - was.column
  if (rows === 0 && columns === 0) return null
  return (formula) => translateSharedFormula(formula, rows, columns) ?? formula
}

const SQREF_OWNERS = new Set(['sparkline', 'dataValidation', 'conditionalFormatting'])
// an owner's list element (x14:dataValidations count="…"), and what a list left empty takes
// with it: an empty sparkline list goes with its sparklineGroup
const OWNER_LISTS = new Map([
  ['sparklines', 'sparkline'],
  ['dataValidations', 'dataValidation'],
  ['conditionalFormattings', 'conditionalFormatting'],
])

function shiftSqrefElements(xml: string, shift: Shift, axis: Axis): string {
  const elements =
    scanElements(
      xml,
      (local) =>
        local === 'sqref' ||
        local === 'f' ||
        local === 'sparklineGroup' ||
        SQREF_OWNERS.has(local) ||
        OWNER_LISTS.has(local),
      true,
    ) ?? []
  const endOf = (element: ScannedElement) =>
    element.contentEnd === element.tagEnd && element.tag.endsWith('/>')
      ? element.tagEnd
      : xml.indexOf('>', element.contentEnd) + 1
  const inside = (outer: ScannedElement, start: number) =>
    outer.start < start && endOf(outer) > start
  const owners = elements.filter((element) => SQREF_OWNERS.has(element.local))
  const spans: { start: number; end: number; text: string }[] = []
  const removed: ScannedElement[] = []
  for (const element of elements) {
    if (element.local !== 'sqref' || element.text === undefined) continue
    if (removed.some((gone) => inside(gone, element.start))) continue
    const moved = moveRangeList(element.text, shift, axis)
    // the innermost sparkline or rule holding it
    const owner = owners.filter((candidate) => inside(candidate, element.start)).at(-1)
    if (moved === null) {
      if (owner !== undefined) removed.push(owner)
      continue
    }
    const rewrite = owner && forFirstCell(element.text, moved, shift, axis)
    if (rewrite && owner.local !== 'sparkline') {
      for (const { local, start, text, contentStart, contentEnd } of elements) {
        if (local !== 'f' || text === undefined || !inside(owner, start)) continue
        spans.push({ start: contentStart, end: contentEnd, text: escapeElementText(rewrite(text)) })
      }
    }
    if (moved === element.text.trim()) continue
    spans.push({
      start: element.contentStart,
      end: element.contentEnd,
      text: escapeElementText(moved),
    })
  }
  // each list that lost owners keeps a count equal to its children, or goes when empty
  const cut: { start: number; end: number; text: string }[] = []
  for (const list of elements.filter((element) => OWNER_LISTS.has(element.local))) {
    const child = OWNER_LISTS.get(list.local)
    const lost = removed.filter((owner) => owner.local === child && inside(list, owner.start))
    if (lost.length === 0) continue
    const kept =
      owners.filter((owner) => owner.local === child && inside(list, owner.start)).length -
      lost.length
    if (kept === 0) {
      const holder =
        list.local === 'sparklines'
          ? (elements.filter((e) => e.local === 'sparklineGroup' && inside(e, list.start)).at(-1) ??
            list)
          : list
      cut.push({ start: holder.start, end: endOf(holder), text: '' })
      continue
    }
    const attributes = strictTagAttributes(list.tag)
    if (attributes?.has('count')) {
      cut.push({
        start: list.start,
        end: list.tagEnd,
        text: setAttribute(list.tag, 'count', String(kept)),
      })
    }
  }
  const dropped = cut.filter((span) => span.text === '')
  const outside = (span: { start: number }) =>
    !dropped.some((gone) => gone.start <= span.start && span.start < gone.end)
  return spliceSpans(xml, [
    ...dropped,
    ...cut.filter((span) => span.text !== '' && outside(span)),
    ...removed
      .map((owner) => ({ start: owner.start, end: endOf(owner), text: '' }))
      .filter(outside),
    ...spans.filter((span) => outside(span) && !removed.some((gone) => inside(gone, span.start))),
  ])
}

function elementsNamed(tag: string): RegExp {
  return new RegExp(`<${tag}\\b${TAG_BODY}/>|<${tag}\\b${TAG_BODY}>[\\s\\S]*?</${tag}>`, 'g')
}

/// Shifts merges and range-scoped feature elements. Elements whose every
/// range is deleted are removed outright.
function transformRangedFeatures(xml: string, shift: Shift, axis: Axis): string {
  let result = xml.replace(new RegExp(`<mergeCell\\b${TAG_BODY}/>`, 'g'), (full) =>
    editAnchor(full, 'ref', (ref) => moveRefRange(ref, shift, axis)),
  )
  result = result.replace(elementsNamed('mergeCells'), (full) => {
    const count = (full.match(/<mergeCell\b/g) ?? []).length
    if (count === 0) return ''
    return editAnchor(full, 'count', () => String(count))
  })
  // dimension shifts in place (kept even when degenerate).
  result = result.replace(new RegExp(`<dimension\\b${TAG_BODY}>`, 'g'), (full) =>
    editAnchor(full, 'ref', (ref) => moveRefRange(ref, shift, axis) ?? ref),
  )
  result = result.replace(elementsNamed('autoFilter'), (element) =>
    shiftAutoFilterCriteria(element, shift, axis),
  )
  for (const tag of ['hyperlink', 'dataValidation', 'conditionalFormatting']) {
    const attribute = tag === 'hyperlink' ? 'ref' : 'sqref'
    result = result.replace(elementsNamed(tag), (element) => {
      let rewrite: ReturnType<typeof forFirstCell> = null
      const edited = editAnchor(element, attribute, (value) => {
        const moved = moveRangeList(value, shift, axis)
        if (moved !== null && tag !== 'hyperlink') rewrite = forFirstCell(value, moved, shift, axis)
        return moved
      })
      return rewrite ? editFormulaLocations(edited, rewrite, { fragment: true }) : edited
    })
  }
  // x14 sparklines, validation and formatting keep their cells in <xm:sqref> text (read
  // only when the sheet has one: a values-only sheet is not scanned twice); one whose cells
  // are all deleted goes with its sparkline or rule, before the survivors move
  if (result.includes('sqref>')) result = shiftSqrefElements(result, shift, axis)
  result = result.replace(
    /(<dataValidations\b[^>]*\bcount=")[0-9]+("[^>]*>)([\s\S]*?)(<\/dataValidations>)/g,
    (_full, prefix: string, mid: string, inner: string, close: string) => {
      const count = (inner.match(/<dataValidation\b/g) ?? []).length
      return count === 0 ? '' : `${prefix}${count}${mid}${inner}${close}`
    },
  )
  return result
}

function shiftAutoFilterCriteria(element: string, shift: Shift, axis: Axis): string {
  const open = OPEN_TAG.exec(element)?.[0]
  const ref = open === undefined ? undefined : strictTagAttributes(open)?.get('ref')
  if (ref === undefined) return element
  const movedRef = moveRefRange(ref, shift, axis)
  if (movedRef === null) return ''
  let result = editAnchor(element, 'ref', () => movedRef)
  if (result.endsWith('/>')) return result

  const from = refFirstColumn(ref)
  const to = refFirstColumn(movedRef)
  if (from === null || to === null) return result
  result = result.replace(
    /<filterColumn\b[^>]*?\bcolId="([0-9]+)"[^>]*?(?:\/>|>[\s\S]*?<\/filterColumn>)/g,
    (full, colId: string) => {
      if (axis !== 'column') return full
      const column = movePosition(from + Number(colId), shift)
      if (column === null) return ''
      return full.replace(/\bcolId="[0-9]+"/, () => `colId="${column - to}"`)
    },
  )
  result = result.replace(
    /<sortCondition\b[^>]*?\bref="([^"]+)"[^>]*?\/>/g,
    (full, conditionRef: string) => {
      const moved = moveRefRange(conditionRef, shift, axis)
      return moved === null ? '' : full.replace(/\bref="[^"]+"/, () => `ref="${moved}"`)
    },
  )
  result = result.replace(
    /(<sortState\b[^>]*?\bref=")([^"]+)(")/g,
    (full, prefix: string, stateRef: string, suffix: string) => {
      const moved = moveRefRange(stateRef, shift, axis)
      return moved === null ? full : `${prefix}${moved}${suffix}`
    },
  )
  return result.replace(/<sortState\b[^>]*>\s*<\/sortState>/g, '')
}

function refFirstColumn(ref: string): number | null {
  return parseA1(ref.split(':')[0] ?? '')?.column ?? null
}

function assertSwapKeepsAnchorIntact(ref: string, swap: BlockSwap['swap']): void {
  const parts = ref.split(':')
  const start = parseA1(parts[0] ?? '')
  const end = parseA1(parts[1] ?? parts[0] ?? '')
  if (!start || !end) return
  const outside = end.row < swap.first.start || start.row > swap.second.end
  const insideFirst = start.row >= swap.first.start && end.row <= swap.first.end
  const insideSecond = start.row >= swap.second.start && end.row <= swap.second.end
  if (outside || insideFirst || insideSecond) return
  throw new StructuralShiftError(
    'A shared formula anchor overlaps the moved rows — the move cannot be saved.',
  )
}

/// The one grid-edge rule (clampToGrid) holds for every range the package anchors.
function moveRefRange(ref: string, shift: Shift, axis: Axis): string | null {
  const parts = ref.split(':')
  const start = parseA1(parts[0] ?? '')
  if (!start) return ref
  if (parts.length === 1) {
    const moved = movePosition(axis === 'row' ? start.row : start.column, shift)
    if (moved === null) return null
    return clampToGrid(
      axis === 'row'
        ? `${columnToLetters(start.column)}${moved + 1}`
        : `${columnToLetters(moved)}${start.row + 1}`,
    )
  }
  const end = parseA1(parts[1] ?? '')
  if (!end) return ref
  const moved = moveArea(
    { startRow: start.row, endRow: end.row, startColumn: start.column, endColumn: end.column },
    shift,
    axis,
  )
  if (moved === null) return null
  return clampToGrid(
    `${columnToLetters(moved.startColumn)}${moved.startRow + 1}:${columnToLetters(moved.endColumn)}${moved.endRow + 1}`,
  )
}

function moveArea(area: CellArea, shift: Shift, axis: Axis): CellArea | null {
  const moved =
    axis === 'row'
      ? moveRange(area.startRow, area.endRow, shift)
      : moveRange(area.startColumn, area.endColumn, shift)
  if (moved === null) return null
  return axis === 'row'
    ? { ...area, startRow: moved.start, endRow: moved.end }
    : { ...area, startColumn: moved.start, endColumn: moved.end }
}

/// Where a file range lands after the journaled ops, by the rule shiftTablePart
/// applies to a table's ref at save (interior inserts grow it, deletes shrink
/// it); null when it is deleted outright.
export function shiftCellArea(area: CellArea, ops: readonly StructuralOp[]): CellArea | null {
  let current: CellArea | null = area
  for (const op of rowColumnOps(ops)) {
    if (current === null) return null
    current = moveArea(current, toShift(op), axisOf(op))
  }
  return current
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

/// Shifts A1 references in a formula, preserving `$` markers, letter case and other
/// sheets' qualified references (the one sheet-reference reader, sheet-references.ts).
/// A reference fully inside a deleted range becomes #REF!, as Excel writes it. With
/// qualifiedOnly, only references explicitly qualified with sheetName shift — the mode for
/// rewriting OTHER sheets' formulas. 3-D spans and other workbooks never shift.
export function shiftFormulaText(
  formula: string,
  sheetName: string,
  shift: Shift,
  axis: Axis,
  qualifiedOnly = false,
): string {
  const applies = (reference: SheetReference): boolean => {
    if (reference.address === '') return false
    const qualifier = reference.qualifier
    if (qualifier === undefined) return !qualifiedOnly
    return qualifier.last === undefined && sameSheetName(qualifier.first, sheetName)
  }
  const prefix = (reference: SheetReference) =>
    reference.qualifier === undefined ? '' : `${reference.qualifier.text}!`
  let result = ''
  let at = 0
  // a range written as two qualified ends (Data!A1:Data!A10) moves as one range
  for (const { first, second, separator, start, end } of scanSheetRanges(formula)) {
    if (!applies(first)) continue
    const token = second === undefined ? first.address : `${first.address}:${second.address}`
    // A10:A5 is read as A5:A10, so only a shift that really deletes its cells refuses it,
    // and one that leaves it in place leaves its text as written
    const upper = orderedRange(token.toUpperCase())
    const shifted = clampToGrid(shiftReferenceToken(upper, shift, axis))
    if (shifted === upper) continue
    const cased = shifted === null || token === upper ? shifted : shifted.toLowerCase()
    const [from, to] = (cased ?? '').split(':')
    result +=
      formula.slice(at, start) +
      (second === undefined || cased === null
        ? prefix(first) + (cased ?? '#REF!')
        : `${prefix(first)}${from}${separator}${prefix(second)}${to}`)
    at = end
  }
  return at === 0 ? formula : result + formula.slice(at)
}

/// A cell range with its ends ordered low to high in rows and columns (an anchor mark
/// travels with its row or column); any other address as given.
function orderedRange(token: string): string {
  const cells = token.split(':').map((end) => /^(\$?)([A-Z]{1,3})(\$?)([0-9]+)$/.exec(end))
  const [a, b] = cells
  if (cells.length !== 2 || !a || !b) return token
  const [left, right] = lettersToColumn(a[2]!) <= lettersToColumn(b[2]!) ? [a, b] : [b, a]
  const [top, bottom] = Number(a[4]) <= Number(b[4]) ? [a, b] : [b, a]
  return `${left[1]}${left[2]}${top[3]}${top[4]}:${right[1]}${right[2]}${bottom[3]}${bottom[4]}`
}

function shiftReferenceToken(token: string, shift: Shift, axis: Axis): string | null {
  const wholeColumn = /^(\$?)([A-Z]{1,3}):(\$?)([A-Z]{1,3})$/.exec(token)
  if (wholeColumn) {
    if (axis === 'row') return token
    const moved = moveRange(
      lettersToColumn(wholeColumn[2] ?? 'A'),
      lettersToColumn(wholeColumn[4] ?? 'A'),
      shift,
    )
    if (moved === null) return null
    return `${wholeColumn[1]}${columnToLetters(moved.start)}:${wholeColumn[3]}${columnToLetters(moved.end)}`
  }
  const wholeRow = /^(\$?)([0-9]+):(\$?)([0-9]+)$/.exec(token)
  if (wholeRow) {
    if (axis === 'column') return token
    const moved = moveRange(Number(wholeRow[2]) - 1, Number(wholeRow[4]) - 1, shift)
    if (moved === null) return null
    return `${wholeRow[1]}${moved.start + 1}:${wholeRow[3]}${moved.end + 1}`
  }
  const parts = token.split(':')
  const cells = parts.map((part) => /^(\$?)([A-Z]{1,3})(\$?)([0-9]+)$/.exec(part))
  if (cells.some((cell) => cell === null)) return token
  const parsed = cells.map((cell) => ({
    colDollar: cell?.[1] ?? '',
    column: lettersToColumn(cell?.[2] ?? 'A'),
    rowDollar: cell?.[3] ?? '',
    row: Number(cell?.[4]) - 1,
  }))
  const first = parsed[0]
  if (!first) return token
  if (parsed.length === 1) {
    const moved = movePosition(axis === 'row' ? first.row : first.column, shift)
    if (moved === null) return null
    const row = axis === 'row' ? moved : first.row
    const column = axis === 'column' ? moved : first.column
    return `${first.colDollar}${columnToLetters(column)}${first.rowDollar}${row + 1}`
  }
  const second = parsed[1]
  if (!second) return token
  const moved =
    axis === 'row'
      ? moveRange(first.row, second.row, shift)
      : moveRange(first.column, second.column, shift)
  if (moved === null) return null
  const startRow = axis === 'row' ? moved.start : first.row
  const endRow = axis === 'row' ? moved.end : second.row
  const startColumn = axis === 'column' ? moved.start : first.column
  const endColumn = axis === 'column' ? moved.end : second.column
  return (
    `${first.colDollar}${columnToLetters(startColumn)}${first.rowDollar}${startRow + 1}` +
    `:${second.colDollar}${columnToLetters(endColumn)}${second.rowDollar}${endRow + 1}`
  )
}

/// Shared-formula expansion (OOXML 18.3.1.40): the master's relative
/// references shift by the follower's (row, column) offset; `$`-anchored
/// components stay put. Null when a shifted reference leaves the sheet.
export function translateSharedFormula(
  formula: string,
  rowDelta: number,
  columnDelta: number,
): string | null {
  if (rowDelta === 0 && columnDelta === 0) return formula
  let failed = false
  const translated = formula
    .split('"')
    .map((segment, index) =>
      index % 2 === 1
        ? segment
        : segment.replace(
            FORMULA_REFERENCE_PATTERN,
            (full, lead: string, qualifier: string | undefined, token: string) => {
              const moved = translateSharedToken(token, rowDelta, columnDelta)
              if (moved === null) {
                failed = true
                return full
              }
              return `${lead}${qualifier === undefined ? '' : `${qualifier}!`}${moved}`
            },
          ),
    )
    .join('"')
  return failed ? null : translated
}

function translateSharedToken(token: string, rowDelta: number, columnDelta: number): string | null {
  const parts = token.split(':').map((part) => {
    const cell = /^(\$?)([A-Z]{1,3})(\$?)([0-9]+)$/.exec(part)
    if (cell) {
      const column = translateOrdinal(
        lettersToColumn(cell[2] ?? 'A'),
        cell[1] === '$' ? 0 : columnDelta,
        MAX_GRID_COLUMNS - 1,
      )
      const row = translateOrdinal(
        Number(cell[4]) - 1,
        cell[3] === '$' ? 0 : rowDelta,
        MAX_GRID_ROWS - 1,
      )
      if (column === null || row === null) return null
      return `${cell[1]}${columnToLetters(column)}${cell[3]}${row + 1}`
    }
    const wholeColumn = /^(\$?)([A-Z]{1,3})$/.exec(part)
    if (wholeColumn) {
      const column = translateOrdinal(
        lettersToColumn(wholeColumn[2] ?? 'A'),
        wholeColumn[1] === '$' ? 0 : columnDelta,
        MAX_GRID_COLUMNS - 1,
      )
      if (column === null) return null
      return `${wholeColumn[1]}${columnToLetters(column)}`
    }
    const wholeRow = /^(\$?)([0-9]+)$/.exec(part)
    if (wholeRow) {
      const row = translateOrdinal(
        Number(wholeRow[2]) - 1,
        wholeRow[1] === '$' ? 0 : rowDelta,
        MAX_GRID_ROWS - 1,
      )
      if (row === null) return null
      return `${wholeRow[1]}${row + 1}`
    }
    return part
  })
  if (parts.some((part) => part === null)) return null
  return parts.join(':')
}

function translateOrdinal(value: number, delta: number, maximum: number): number | null {
  const moved = value + delta
  return moved < 0 || moved > maximum ? null : moved
}

export function qualifierMatches(qualifier: string, sheetName: string): boolean {
  const unquoted = qualifier.startsWith("'")
    ? qualifier.slice(1, -1).replaceAll("''", "'")
    : qualifier
  return unquoted.toLowerCase() === sheetName.toLowerCase()
}

function parseA1(ref: string): { row: number; column: number } | null {
  const match = /^\$?([A-Z]{1,3})\$?([0-9]+)$/.exec(ref)
  if (!match?.[1] || !match[2]) return null
  return { row: Number(match[2]) - 1, column: lettersToColumn(match[1]) }
}

function lettersToColumn(letters: string): number {
  let column = 0
  for (const character of letters) {
    column = column * 26 + character.charCodeAt(0) - 64
  }
  return column - 1
}

function columnToLetters(column: number): string {
  let letters = ''
  let remaining = column + 1
  while (remaining > 0) {
    remaining -= 1
    letters = String.fromCharCode(65 + (remaining % 26)) + letters
    remaining = Math.floor(remaining / 26)
  }
  return letters
}

// named and numeric character references (`&#233;`), as the package reader decodes them
const decodeEntities = decodeXml

// the package's text escaper: a carriage return stays a reference
const escapeXmlText = escapeElementText
