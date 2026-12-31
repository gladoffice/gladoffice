// SPDX-License-Identifier: Apache-2.0
// Apart from the save's modules, as the grid's filters rename with it at every opening.

// string literals, quoted sheet names and bracketed column specifiers are text, not table names
const FORMULA_TEXT =
  '"[^"]*"|&quot;[\\s\\S]*?&quot;|\'[^\']*\'|&apos;[\\s\\S]*?&apos;' +
  "|\\[(?:'.|[^\\[\\]']|\\[(?:'.|[^\\[\\]'])*\\])*\\]"

const WORD = String.raw`\p{L}\p{M}\p{N}_.\\?`
// the first sheet of a range of sheets, `Jan:Mar!A1`, is no table either
const TOKENS = new RegExp(
  `${FORMULA_TEXT}|(?<![${WORD}!])[${WORD}]+(?![${WORD}(!]|:[${WORD}]+!)`,
  'gu',
)

export function renameTablesInFormula(
  formula: string,
  tableNames: ReadonlyMap<string, string>,
): string {
  const copies = new Map([...tableNames].map(([from, to]) => [from.toLowerCase(), to]))
  return formula.replace(TOKENS, (match) => copies.get(match.toLowerCase()) ?? match)
}
