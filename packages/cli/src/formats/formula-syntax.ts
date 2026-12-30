// SPDX-License-Identifier: Apache-2.0
import { withTableName } from '@gladoffice/xlsx-gateway/glad/table-references'

/**
 * The mistakes no spreadsheet parses, found before a formula is written
 * (docs/spec/ai.md, Outside agents): an unclosed "(" or quote, a ")" too many, nothing
 * after "=", a trailing operator, a table's column without the table, a ";" between arguments (how Excel shows them in some
 * regions; a file always holds ","). Anything else, including functions and references the
 * local engine does not know, is left to the engine and to Excel.
 */
export function formulaSyntaxError(formula: string): string | undefined {
  const body = formula.replace(/^=/, '').trim()
  if (!body) return 'nothing follows "="'
  let depth = 0
  // inside {…} a ";" ends a row of an array, inside […] it is part of a name
  let nested = 0
  let quote: '"' | "'" | undefined
  for (let i = 0; i < body.length; i++) {
    const ch = body[i]
    if (quote) {
      // a doubled quote is the quote character itself
      if (ch === quote) {
        if (body[i + 1] === quote) i++
        else quote = undefined
      }
      continue
    }
    if (ch === '"' || ch === "'") quote = ch
    else if (ch === '{' || ch === '[') nested++
    else if (ch === '}' || ch === ']') nested--
    else if (ch === ';' && nested <= 0)
      return 'it has a ";" between arguments; separate them with ",", as the file keeps formulas the same in every region'
    else if (ch === '(') depth++
    else if (ch === ')' && --depth < 0) return 'a ")" has no "(" before it'
  }
  if (quote === '"') return 'a text in double quotes is not closed'
  if (quote === "'") return 'a sheet name in single quotes is not closed'
  if (depth > 0) return `${depth} "(" not closed`
  if (/[+\-*/^&=<>,]$/.test(body)) return 'it ends with an operator'
  if (withTableName(body, 'T') !== body)
    return 'a column in "[ ]" has no table before it; a file needs the name, as in Items[@Cost]'
  return undefined
}
