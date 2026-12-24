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
import { areasOf, offsetInRule, ownCell, type Rule } from './move-references'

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

/// A rule's formulas are written for one cell of its ranges (`from`, before the shift). When the
/// shift leaves another in its place in `to`, they are written for that cell, so that moving them
/// keeps what the rule says of every cell.
export function forFirstCell(
  kind: Rule['kind'],
  from: string,
  to: string,
  shift: Shift,
  axis: Axis,
): ((formula: string) => string) | null {
  const [old, moved] = [areasOf(from), areasOf(to)]
  if (old.length === 0 || moved.length === 0) return null
  const [was, now] = [ownCell(kind, old), ownCell(kind, moved)]
  const before = (line: number, along: Axis) =>
    axis === along ? positionBefore(line + 1, shift) - 1 : line
  const rows = before(now.startRow, 'row') - was.startRow
  const columns = before(now.startColumn, 'column') - was.startColumn
  return rows === 0 && columns === 0 ? null : (formula) => offsetInRule(formula, rows, columns)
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

export function shiftSqrefElements(xml: string, shift: Shift, axis: Axis): string {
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
    const kind = owner?.local === 'conditionalFormatting' ? 'format' : 'validation'
    const rewrite = owner && forFirstCell(kind, element.text, moved, shift, axis)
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
