// SPDX-License-Identifier: Apache-2.0
import { EditorState } from '@codemirror/state'
import { getSearchQuery, SearchQuery, setSearchQuery } from '@codemirror/search'

/**
 * A plain-text query that finds `unquoted` and writes its replacement as typed. CodeMirror's
 * own `literal` cannot do it: the panel's one-line field needs the line ends of a selection
 * written as `\n`, which only a query that is not `literal` keeps. Its cursor and its
 * replacement read these two members.
 */
class TypedQuery extends SearchQuery {
  readonly unquoted: string
  constructor(query: SearchQuery, found: string) {
    super(query)
    this.unquoted = found
  }
  unquote(text: string): string {
    return text
  }
}

/**
 * Find and Replace take their text as typed unless it is a regular expression
 * (docs/spec/conversions.md, 1): CodeMirror's panel asks for a query that reads `\n` and `\t`
 * in plain text too. Only a selection of several lines, which Find puts in the field as
 * `one\ntwo`, is still found as those lines.
 */
export const literalSearch = EditorState.transactionFilter.of((tr) => {
  const asked = tr.effects.filter((effect) => effect.is(setSearchQuery)).at(-1)?.value as
    SearchQuery | undefined
  if (!asked || asked.regexp) return tr
  const state = tr.startState
  const before = getSearchQuery(state)
  const { from, to } = state.selection.main
  // never the whole of a long selection: the field's text is no shorter than what it was made of
  const picked = to - from <= asked.search.length ? state.sliceDoc(from, to) : ''
  const found =
    before instanceof TypedQuery && before.search === asked.search
      ? before.unquoted
      : picked.replace(/\n/g, '\\n') === asked.search
        ? picked
        : asked.search
  return [tr, { effects: setSearchQuery.of(new TypedQuery(asked, found)) }]
})
