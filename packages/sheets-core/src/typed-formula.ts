// SPDX-License-Identifier: Apache-2.0
// A formula typed with an input method's full-width signs, digits and letters
// (docs/spec/editors/spreadsheet.md, Typed values and CSV files).

const half = (text: string) =>
  text.replace(/[！-～\u3000]/g, (char) =>
    char === '\u3000' ? ' ' : String.fromCharCode(char.charCodeAt(0) - 0xfee0),
  )

/** a text in quotes, a table's column in brackets, a word, or one sign */
const PART =
  /(["＂])((?:(?!["＂]).|["＂]{2})*)(["＂]?)|(['＇])((?:(?!['＇]).|['＇]{2})*)(['＇]?)|[\p{L}\p{M}\p{N}_＿.．]+|[^]/gsu
const CELL = /^[a-z]{1,3}\d+$/i

/**
 * The formula as Excel reads it: signs, digits, cells and function names in their half-width
 * forms. Texts, sheet names in quotes, table columns and names that are not all full-width
 * Latin stay as typed. Null for what is no formula or has nothing to change.
 */
export function halfWidthFormula(text: string): string | null {
  if (!/^[=＝]./su.test(text) || half(text) === text) return null
  let depth = 0
  let out = ''
  for (const match of text.matchAll(PART)) {
    const [part, open, inner = '', close = '', name, sheet = '', end = ''] = match
    const sign = half(part)
    if (sign === '[') depth += 1
    if (depth > 0) {
      const edge = sign === '[' || sign === ']'
      if (sign === ']') depth -= 1
      out += edge ? sign : part
    } else if (open) out += `"${inner}${half(close)}`
    else if (name) out += `'${sheet}${half(end)}`
    else if (/^[\0-\x7f]*$/.test(sign)) {
      const called = /^[(（]/.test(text.slice(match.index + part.length))
      out += called || CELL.test(sign) ? sign.toUpperCase() : sign
    } else out += part
  }
  return out === text ? null : out
}
