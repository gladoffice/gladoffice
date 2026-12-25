// SPDX-License-Identifier: Apache-2.0
import { EditorState } from '@codemirror/state'
import { SearchQuery, setSearchQuery } from '@codemirror/search'

/**
 * Find and Replace take their text as typed unless it is a regular expression
 * (docs/spec/conversions.md, 5): CodeMirror's panel asks for a query that reads `\n` and `\t`
 * in plain text too, and its `literal` option never reaches that query.
 */
export const literalSearch = EditorState.transactionFilter.of((tr) => {
  const asked = tr.effects.filter((effect) => effect.is(setSearchQuery)).at(-1)?.value as
    SearchQuery | undefined
  if (!asked || asked.regexp || asked.literal) return tr
  const { search, replace, caseSensitive, wholeWord } = asked
  const literal = new SearchQuery({ search, replace, caseSensitive, wholeWord, literal: true })
  return [tr, { effects: setSearchQuery.of(literal) }]
})
