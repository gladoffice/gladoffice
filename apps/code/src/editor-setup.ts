// SPDX-License-Identifier: Apache-2.0
// The CodeMirror setup the document editor and the project panel's tabs share
// (docs/spec/editors/code-text.md, Project folder): one list, so both edit alike.
import { EditorState, type Extension } from '@codemirror/state'
import {
  drawSelection,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers,
} from '@codemirror/view'
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import { highlightSelectionMatches, search, searchKeymap } from '@codemirror/search'
import { bracketMatching, indentOnInput, syntaxHighlighting } from '@codemirror/language'
import { closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete'
import { literalSearch } from './literal-search'
import { codeHighlight, codeTheme } from './theme'

/** `before`: keys that win over the shared ones (a caller's Print or Save). */
export function editorSetup(before: Parameters<typeof keymap.of>[0] = []): Extension[] {
  return [
    lineNumbers(),
    highlightActiveLineGutter(),
    highlightSpecialChars(),
    // the listed Select the next match, Select every match and Add a cursor keys
    // (shortcut-rows.ts) make several selections
    EditorState.allowMultipleSelections.of(true),
    history(),
    drawSelection(),
    indentOnInput(),
    bracketMatching(),
    closeBrackets(),
    highlightActiveLine(),
    highlightSelectionMatches(),
    search({ top: true }),
    literalSearch,
    syntaxHighlighting(codeHighlight),
    codeTheme,
    keymap.of([
      ...before,
      ...closeBracketsKeymap,
      ...defaultKeymap,
      ...searchKeymap,
      ...historyKeymap,
      indentWithTab,
    ]),
  ]
}
