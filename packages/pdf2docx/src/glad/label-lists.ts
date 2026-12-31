// SPDX-License-Identifier: Apache-2.0
import { isSpaceCode } from '../analyze/lines'
import type { LineUnit, UnitRow } from '../analyze/units'
import { rectUnion } from '../geometry'
import type { PdfChar } from '../ir'
import { isRtlScript } from '../script'
import { taggedCells } from './tagged-cells'

// a bullet (one sign that is no letter, digit or currency; Word's second level is the letter o),
// or a number, letter or roman numeral with its closing sign
const LABEL =
  /^([\p{Po}\p{Pd}\p{So}\p{Sm}\p{Co}o]|[(（[]?(\p{Nd}{1,3}(\.\p{Nd}{1,3})*|\p{L}|[ivxlcdm]+|[一二三四五六七八九十百]+)[.)\]．）、])$/iu
// 2.1 is a label only beside others: alone it may be a value
const OUTLINE_NUMBER = /^\d{1,3}(\.\d{1,3})+$/
// a label of any other kind ("Third.", "11th.", "AA|"), told by its closing sign
const CLOSING = /[.)\]|]$/
const EDGE_EMS = 0.4
const PITCH_RATIO = 1.5

const textOf = (unit: LineUnit) =>
  unit.chars
    .map((ch) => ch.text)
    .join('')
    .trim()

// Rows of a label and one text are a list: its tab stop only looks like the gap of two columns.
export function isLabelList(rows: UnitRow[], page: UnitRow[]): boolean {
  if (rows.some((row) => row.units.length !== 2)) return false
  const rtl = isFromRight(rows)
  const parts = rtl ? rows.map(mirrored) : rows
  if (isTaggedTable(parts)) return false
  if (!hasKnownLabels(parts, rtl)) return !rtl && tabbedNeighbours(rows, page).length > 0
  return areWords(parts.map((row) => textOf(row.units[1]!))) && !isLegend(parts)
}

// Hebrew and Arabic have the labels on the right.
const isFromRight = (rows: UnitRow[]) =>
  rows.some((row) => row.units[0]!.chars.some((ch) => isRtlScript(ch.script)))

const mirrored = (row: UnitRow): UnitRow => ({ ...row, units: [...row.units].reverse() })

// The pieces hold their signs from left to right: the label 2.1. of a line that reads from the
// right is ".2.1" there, and its closing bracket looks like an opening one.
const fromRight = (label: string) => label.replace(/^[.([]([^)\]]+)$/, '$1.')

function hasKnownLabels(rows: UnitRow[], rtl: boolean): boolean {
  const labels = rtl ? labelsOf(rows).map(fromRight) : labelsOf(rows)
  return (
    labels.some((label) => LABEL.test(label)) &&
    labels.every((label) => LABEL.test(label) || OUTLINE_NUMBER.test(label))
  )
}

const isTaggedTable = (rows: UnitRow[]) => (taggedCells(rows)?.columns.length ?? 0) > 1

const areWords = (texts: string[]) =>
  2 * texts.filter((text) => /\p{L}/u.test(text)).length > texts.length

// Different signs under one another mean something each, and Word's bullets would make them one.
function isLegend(rows: UnitRow[]): boolean {
  const signs = rows
    .map((row) => row.units[0]!)
    .filter((unit) => /^[^\d\p{L}]$/u.test(textOf(unit)))
  return signs.some((a) => signs.some((b) => textOf(a) !== textOf(b) && sameEdge(a, b)))
}

const sameEdge = (a: LineUnit, b: LineUnit) =>
  Math.abs(a.box.x0 - b.box.x0) <= EDGE_EMS * a.fontSize

// Each row in one piece again, or the page's columns would part the labels from their texts.
export function listItems(rows: UnitRow[], page: UnitRow[]): LineUnit[] {
  const rtl = isFromRight(rows)
  const others = rtl || hasKnownLabels(rows, false) ? [] : tabbedNeighbours(rows, page)
  for (const { units } of [...rows, ...others]) units.at(rtl ? -1 : 0)!.chars[0]!.startsItem = true
  return rows.map(({ units: [left, right] }) => ({
    ...(rtl ? left! : right!),
    chars: [...left!.chars, ...(rtl ? [gapBetween(left!, right!)] : []), ...right!.chars],
    box: rectUnion(left!.box, right!.box),
    wordCount: left!.wordCount + right!.wordCount,
  }))
}

// A line that has spaces gets none for its gaps when its signs are put in reading order (rtl.ts),
// and a label is only one before a space. A real space there would drop the generated ones.
function gapBetween(left: LineUnit, right: LineUnit): PdfChar {
  const last = left.chars.at(-1)!
  const x = { x0: left.box.x1, x1: right.box.x0 }
  return {
    ...last,
    code: 32,
    text: ' ',
    box: { ...last.box, ...x },
    looseBox: { ...last.looseBox, ...x },
    originX: x.x0,
    isGenerated: ![...left.chars, ...right.chars].some(
      (ch) => isSpaceCode(ch.code) && !ch.isGenerated,
    ),
    isHyphen: false,
    script: 'common',
  }
}

// The lines above and below with such a label too, whose text follows without a gap: what parts
// them is a tab, which is only as wide as the label leaves it.
function tabbedNeighbours(rows: UnitRow[], page: UnitRow[]): UnitRow[] {
  const labels = labelsOf(rows)
  const sign = CLOSING.exec(labels[0]!)?.[0]
  if (!sign || labels.some((label) => !label.endsWith(sign))) return []
  const longest = Math.max(...labels.map((label) => label.length))
  const words = areWords(rows.map((row) => textOf(row.units[1]!)))
  const pitch = PITCH_RATIO * Math.max(...rows.slice(1).map((row, i) => stepOf(rows[i]!, row)))
  const isItem = (row: UnitRow, near: UnitRow) => {
    const line = textOf(row.units[0]!)
    const end = line.indexOf(`${sign} `)
    return (
      end > 0 &&
      end < 2 * longest &&
      areWords([line.slice(end)]) === words &&
      sameEdge(row.units[0]!, rows[0]!.units[0]!) &&
      stepOf(near, row) <= pitch
    )
  }
  const from = page.indexOf(rows[0]!)
  const to = page.indexOf(rows.at(-1)!)
  let above = from
  while (above > 0 && isItem(page[above - 1]!, page[above]!)) above--
  let below = to
  while (below < page.length - 1 && isItem(page[below + 1]!, page[below]!)) below++
  return [...page.slice(above, from), ...page.slice(to + 1, below + 1)]
}

const stepOf = (a: UnitRow, b: UnitRow) => Math.abs(a.baseline - b.baseline)
const labelsOf = (rows: UnitRow[]) => rows.map((row) => textOf(row.units[0]!))
