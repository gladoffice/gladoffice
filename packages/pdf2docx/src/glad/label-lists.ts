// SPDX-License-Identifier: Apache-2.0
import type { LineUnit, UnitRow } from '../analyze/units'
import { rectUnion } from '../geometry'
import { taggedCells } from './tagged-cells'

// a bullet (one sign that is no letter, digit or currency; Word's second level is the letter o),
// or a number, letter or roman numeral with its closing sign
const LABEL =
  /^([\p{Po}\p{Pd}\p{So}\p{Sm}\p{Co}o]|[(（[]?(\d{1,3}(\.\d{1,3})*|\p{L}|[ivxlcdm]+|[一二三四五六七八九十百]+)[.)\]．）、])$/iu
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
  if (rows.some((row) => row.units.length !== 2) || isTaggedTable(rows)) return false
  if (!hasKnownLabels(rows)) return tabbedNeighbours(rows, page).length > 0
  return areWords(rows.map((row) => textOf(row.units[1]!))) && !isLegend(rows)
}

function hasKnownLabels(rows: UnitRow[]): boolean {
  const labels = labelsOf(rows)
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
  const others = hasKnownLabels(rows) ? [] : tabbedNeighbours(rows, page)
  for (const { units } of [...rows, ...others]) units[0]!.chars[0]!.startsItem = true
  return rows.map(({ units: [label, text] }) => ({
    ...text!,
    chars: [...label!.chars, ...text!.chars],
    box: rectUnion(label!.box, text!.box),
    wordCount: label!.wordCount + text!.wordCount,
  }))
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
