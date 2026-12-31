// SPDX-License-Identifier: Apache-2.0
import type { LineUnit, UnitRow } from '../analyze/units'
import { rectUnion } from '../geometry'

// a bullet (one sign that is no letter, digit or currency; Word's second level is the letter o),
// or a number, letter or roman numeral with its closing sign
const LABEL =
  /^([\p{Po}\p{Pd}\p{So}\p{Sm}\p{Co}o]|[(（[]?(\d{1,3}(\.\d{1,3})*|\p{L}|[ivxlcdm]+|[一二三四五六七八九十百]+)[.)\]．）、])$/iu
// 2.1 is a label only beside others: alone it may be a value
const OUTLINE_NUMBER = /^\d{1,3}(\.\d{1,3})+$/
// a label of any other kind ("Third.", "11th.", "AA|"), told by its closing sign
const CLOSING = /[.)\]|]$/
const EDGE_EMS = 0.4

const textOf = (unit: LineUnit) =>
  unit.chars
    .map((ch) => ch.text)
    .join('')
    .trim()

// Rows of a label and one text are a list: its tab stop only looks like the gap of two columns.
export function isLabelList(rows: UnitRow[], page: UnitRow[]): boolean {
  if (rows.some((row) => row.units.length !== 2)) return false
  const labels = labelsOf(rows)
  if (labels.every((label) => LABEL.test(label) || OUTLINE_NUMBER.test(label)))
    return (
      labels.some((label) => LABEL.test(label)) &&
      rows.some((row) => /\p{L}/u.test(textOf(row.units[1]!)))
    )
  return tabbedNeighbours(rows, page).length > 0
}

// Each row in one piece again, or the page's columns would part the labels from their texts.
export function listItems(rows: UnitRow[], page: UnitRow[]): LineUnit[] {
  for (const { units } of [...rows, ...tabbedNeighbours(rows, page)])
    units[0]!.chars[0]!.startsItem = true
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
  const first = rows[0]!.units[0]!
  const longest = Math.max(...labels.map((label) => label.length))
  const isItem = ({ units: [line] }: UnitRow) => {
    const end = textOf(line!).indexOf(`${sign} `)
    return (
      end > 0 &&
      end < 2 * longest &&
      Math.abs(line!.box.x0 - first.box.x0) <= EDGE_EMS * first.fontSize
    )
  }
  const above = page.slice(0, page.indexOf(rows[0]!)).reverse()
  const below = page.slice(page.indexOf(rows.at(-1)!) + 1)
  return [above, below].flatMap((lines) => {
    const end = lines.findIndex((row) => !isItem(row))
    return end < 0 ? lines : lines.slice(0, end)
  })
}

const labelsOf = (rows: UnitRow[]) => rows.map((row) => textOf(row.units[0]!))
