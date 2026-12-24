// SPDX-License-Identifier: Apache-2.0
// The names of a table's columns: in its part and in structured references
// (docs/spec/editors/spreadsheet.md, Table headers).
import { encodeXlsxEscapes } from './xlsx-escapes'

/** table name → old column name → new one; both keys in lower case */
export type ColumnRenames = ReadonlyMap<string, ReadonlyMap<string, string>>

/** A column name as `tableColumn@name` holds it: an attribute cannot keep a line break. */
export const columnNameText = (name: string) =>
  encodeXlsxEscapes(name).replace(/[\n\t]/g, (sign) => (sign === '\n' ? '_x000a_' : '_x0009_'))

const ITEM = String.raw`(?:'[\s\S]|[^[\]'])*`
// a string literal and a quoted sheet name are matched to be stepped over
const TOKENS = new RegExp(
  String.raw`"[^"]*"|'(?:[^']|'')*'|([\p{L}_\\][\p{L}\p{N}_.\\]*)?\[((?:'[\s\S]|[^[\]']|\[${ITEM}\])*)\]`,
  'gu',
)

/** The formula with `Table[Old]`, `Table[@Old]`, `Table[[#This Row],[Old]]`… naming the new columns. */
export function renameColumnsInFormula(formula: string, renames: ColumnRenames): string {
  return formula.replace(TOKENS, (match, table?: string, inside?: string, at?: number) => {
    const columns = table === undefined ? undefined : renames.get(table.toLowerCase())
    // after a '!' the name is another workbook's
    if (!columns || inside === undefined || formula[Number(at) - 1] === '!') return match
    // [#All], [#This Row]: no column
    const renamed = (item: string) =>
      item.startsWith('#') ? undefined : columns.get(item.replace(/'([\s\S])/g, '$1').toLowerCase())
    const escaped = (name: string) => name.replace(/[[\]#'@]/g, "'$&")
    if (inside.replace(/'[\s\S]/g, '').includes('[')) {
      const items = inside.replace(new RegExp(String.raw`\[(${ITEM})\]`, 'g'), (item, name) => {
        const next = renamed(name)
        return next === undefined ? item : `[${escaped(next)}]`
      })
      return `${table}[${items}]`
    }
    const row = inside.startsWith('@') ? '@' : ''
    const next = renamed(inside.slice(row.length))
    if (next === undefined) return match
    const plain = row ? /^[\p{L}\p{N}_]+$/u : /^[\p{L}\p{N}_ ]+$/u
    return `${table}[${row}${plain.test(next) ? next : `[${escaped(next)}]`}]`
  })
}
