// SPDX-License-Identifier: Apache-2.0
// Apart from the save's modules, as the grid's filters rename with it at every opening.

// string literals, quoted sheet names and bracketed column specifiers are text, not table names
const FORMULA_TEXT =
  '"[^"]*"|&quot;[\\s\\S]*?&quot;|\'[^\']*\'|&apos;[\\s\\S]*?&apos;' +
  "|\\[(?:'.|[^\\[\\]']|\\[(?:'.|[^\\[\\]'])*\\])*\\]"

export function renameTablesInFormula(
  formula: string,
  tableNames: ReadonlyMap<string, string>,
): string {
  const copies = new Map([...tableNames].map(([from, to]) => [from.toLowerCase(), to]))
  const names = [...tableNames.keys()]
    .sort((a, b) => b.length - a.length)
    .map((name) => name.replace(/[.\\?]/g, '\\$&'))
  return formula.replace(
    new RegExp(`${FORMULA_TEXT}|(?<![\\w.\\\\!])(?:${names.join('|')})(?![\\w.\\\\(!])`, 'gi'),
    (match) => copies.get(match.toLowerCase()) ?? match,
  )
}
