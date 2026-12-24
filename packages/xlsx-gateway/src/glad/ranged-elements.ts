// SPDX-License-Identifier: Apache-2.0
// The ranges of rules, validations, links and anchors as rows, columns or a block of cells move.
import {
  escapeElementText,
  scanElements,
  type ScannedElement,
  setAttribute,
  spliceSpans,
  strictTagAttributes,
} from '@gladoffice/ooxml-repair/opc'
import {
  StructuralShiftError,
  type Axis,
  type Shift,
  moveRefRange,
  lettersToColumn,
} from '../gateway/xlsx-structure'
import { editFormulaLocations } from './formula-locations'
import { areasOf, moveRule, offsetInRule, type Move, type Rule } from './move-references'

/// The shift as the shared shifter has it.
export function moveOf(shift: Shift, axis: Axis, sheet: string): Move {
  if (shift.swap) {
    const { first, second } = shift.swap
    const count = first.end - first.start + 1
    return { kind: 'reorder', axis, sheet, from: first.start, count, before: second.end + 1 }
  }
  const { boundary: at, delta } = shift
  return { kind: delta > 0 ? 'insert' : 'delete', axis, sheet, at, count: Math.abs(delta) }
}

/// A row or cell an insert pushes past the last row or column: a format goes; content is
/// never dropped, as Excel refuses such an insert.
export function pushedOffGrid(xml: string, line: 'row' | 'column'): '' {
  if (!/<(?:v|f|is)\b/.test(xml)) return ''
  throw new StructuralShiftError(`The insert would push content past the last ${line} — aborted.`)
}

// an open tag read quote by quote, so a '>' inside an attribute value never ends it
export const TAG_BODY = String.raw`(?:[^>"']|"[^"]*"|'[^']*')*`

export const OPEN_TAG = new RegExp(`^<${TAG_BODY}>`)

/// An element whose open tag's `name` attribute (read with the package's attribute
/// reader, either quote) is replaced by `edit`; null from `edit` drops the element.
export function editAnchor(
  element: string,
  name: string,
  edit: (value: string) => string | null,
): string {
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
export function moveRangeList(value: string, shift: Shift, axis: Axis): string | null {
  const moved = value
    .split(/\s+/)
    .filter((ref) => ref !== '')
    .map((ref) => moveRefRange(ref, shift, axis))
    .filter((ref): ref is string => ref !== null)
  return moved.length === 0 ? null : moved.join(' ')
}

function formulasOf(xml: string): string[] {
  const formulas: string[] = []
  editFormulaLocations(xml, (text) => (formulas.push(text), text), { fragment: true })
  return formulas
}

/// A `<conditionalFormatting>` or `<dataValidation>`, also an x14 one, after the shift, moved by
/// the function that moves the grid's: nothing when its cells are gone, more than one when they
/// come to read differently.
export function shiftRule(
  element: string,
  shift: Shift,
  axis: Axis,
  sheet: string,
  ranges = strictTagAttributes(OPEN_TAG.exec(element)?.[0] ?? '')?.get('sqref'),
): string {
  if (!ranges) return element
  const move = moveOf(shift, axis, sheet)
  const kind = /^<[\w:]*conditionalFormatting\b/.test(element) ? 'format' : 'validation'
  const written = (xml: string, parts: readonly Rule[]) => {
    const formulas = parts.flatMap((part) => part.formulas)
    const own = editFormulaLocations(xml, () => formulas.shift()!, { fragment: true })
    const now = parts[0]!.ranges
    return editAnchor(own, 'sqref', () => now).replace(
      /(<(?:\w+:)?sqref\b[^>]*>)[\s\S]*?(?=<\/)/,
      (_, tag: string) => tag + escapeElementText(now),
    )
  }
  // one sqref holds the ranges of all its cfRules
  const rules = element.match(elementsNamed('(?:\\w+:)?cfRule')) ?? [element]
  const moved = rules.map((rule) =>
    moveRule({ kind, ranges, formulas: formulasOf(rule) }, sheet, move),
  )
  if (moved.every((parts) => parts.length === 1)) return written(element, moved.flat())
  return moved
    .flatMap((parts, index) => {
      const others = rules.filter((_, other) => other !== index)
      const alone = others.reduce((xml, rule) => xml.replace(rule, () => ''), element)
      return parts.map((part, copy) =>
        written(copy === 0 ? alone : alone.replace(/\s(?:xr:uid|id)="[^"]*"/g, ''), [part]),
      )
    })
    .join('')
}

/// A validation that loses some of its ranges, its formulas written for the first cell of
/// those it keeps.
export function onFewerRanges(entry: string, was: string[], now: string[]): string {
  const [from, to] = [was, now].map((ranges) => areasOf(ranges.join(' '))[0])
  if (!from || !to) return entry
  const rows = to.startRow - from.startRow
  const columns = to.startColumn - from.startColumn
  return editFormulaLocations(entry, (text) => offsetInRule(text, rows, columns), {
    fragment: true,
  })
}

const SQREF_OWNERS = new Set(['sparkline', 'dataValidation', 'conditionalFormatting'])

// an owner's list element (x14:dataValidations count="…"), and what a list left empty takes
// with it: an empty sparkline list goes with its sparklineGroup
const OWNER_LISTS = new Map([
  ['sparklines', 'sparkline'],
  ['dataValidations', 'dataValidation'],
  ['conditionalFormattings', 'conditionalFormatting'],
])

export function shiftSqrefElements(xml: string, shift: Shift, axis: Axis, sheet: string): string {
  const elements =
    scanElements(
      xml,
      (local) =>
        local === 'sqref' ||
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
    // the innermost sparkline or rule holding it
    const owner = owners.filter((candidate) => inside(candidate, element.start)).at(-1)
    if (owner && owner.local !== 'sparkline') {
      const [start, end] = [owner.start, endOf(owner)]
      const text = shiftRule(xml.slice(start, end), shift, axis, sheet, element.text)
      if (text === '') removed.push(owner)
      else spans.push({ start, end, text })
      continue
    }
    const moved = moveRangeList(element.text, shift, axis)
    if (moved === null) {
      if (owner !== undefined) removed.push(owner)
      continue
    }
    if (moved === element.text.trim()) continue
    spans.push({
      start: element.contentStart,
      end: element.contentEnd,
      text: escapeElementText(moved),
    })
  }
  // a list left empty goes
  const dropped: { start: number; end: number; text: string }[] = []
  for (const list of elements.filter((element) => OWNER_LISTS.has(element.local))) {
    const child = OWNER_LISTS.get(list.local)
    const held = owners.filter((owner) => owner.local === child && inside(list, owner.start))
    if (held.length === 0 || held.some((owner) => !removed.includes(owner))) continue
    const holder =
      list.local === 'sparklines'
        ? (elements.filter((e) => e.local === 'sparklineGroup' && inside(e, list.start)).at(-1) ??
          list)
        : list
    dropped.push({ start: holder.start, end: endOf(holder), text: '' })
  }
  const outside = (span: { start: number }) =>
    !dropped.some((gone) => gone.start <= span.start && span.start < gone.end)
  return spliceSpans(xml, [
    ...dropped,
    ...removed
      .map((owner) => ({ start: owner.start, end: endOf(owner), text: '' }))
      .filter(outside),
    ...spans.filter((span) => outside(span) && !removed.some((gone) => inside(gone, span.start))),
  ])
}

export function elementsNamed(tag: string): RegExp {
  return new RegExp(`<${tag}\\b${TAG_BODY}/>|<${tag}\\b${TAG_BODY}>[\\s\\S]*?</${tag}>`, 'g')
}

/// A cell range with its ends ordered low to high in rows and columns (an anchor mark
/// travels with its row or column); any other address as given.
export function orderedRange(token: string): string {
  const cells = token.split(':').map((end) => /^(\$?)([A-Z]{1,3})(\$?)([0-9]+)$/.exec(end))
  const [a, b] = cells
  if (cells.length !== 2 || !a || !b) return token
  const [left, right] = lettersToColumn(a[2]!) <= lettersToColumn(b[2]!) ? [a, b] : [b, a]
  const [top, bottom] = Number(a[4]) <= Number(b[4]) ? [a, b] : [b, a]
  return `${left[1]}${left[2]}${top[3]}${top[4]}:${right[1]}${right[2]}${bottom[3]}${bottom[4]}`
}
