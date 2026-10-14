// SPDX-License-Identifier: Apache-2.0
// CodeMirror reads every colour from CSS variables (code.css and the shared
// tokens), so light and dark follow the page without reconfiguring the editor.
import { HighlightStyle } from '@codemirror/language'
import { EditorView } from '@codemirror/view'
import { tags } from '@lezer/highlight'

export const codeTheme = EditorView.theme({
  '&': { height: '100%', color: 'var(--text)', backgroundColor: 'var(--surface)' },
  '.cm-scroller': { fontFamily: 'var(--code-font)', lineHeight: '1.55' },
  '.cm-content': { caretColor: 'var(--text)' },
  '.cm-gutters': {
    backgroundColor: 'var(--surface-subtle)',
    color: 'var(--text-secondary)',
    borderRight: '1px solid var(--border)',
  },
  '.cm-activeLine': { backgroundColor: 'var(--code-active-line)' },
  '.cm-activeLineGutter': { backgroundColor: 'var(--code-active-line)' },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection': {
    backgroundColor: 'var(--code-selection) !important',
  },
  '.cm-searchMatch': { backgroundColor: 'var(--code-search-match)' },
  '.cm-panels': {
    backgroundColor: 'var(--surface-subtle)',
    color: 'var(--text)',
    maxHeight: '100%',
    overflowY: 'auto',
  },
  '.cm-panels input, .cm-panels button': { color: 'var(--text)' },
  '.cm-panel.cm-search, .cm-panel.cm-dialog': {
    paddingInlineEnd: '28px',
  },
  '.cm-panel .cm-textfield': {
    boxSizing: 'border-box',
    minWidth: '0',
    maxWidth: '100%',
  },
  '.cm-panel.cm-search label': {
    display: 'inline-flex',
    alignItems: 'center',
    whiteSpace: 'normal',
  },
})

export const codeHighlight = HighlightStyle.define([
  { tag: [tags.keyword, tags.modifier, tags.operatorKeyword], color: 'var(--code-keyword)' },
  { tag: [tags.string, tags.special(tags.string), tags.regexp], color: 'var(--code-string)' },
  { tag: [tags.number, tags.bool, tags.null, tags.atom], color: 'var(--code-number)' },
  { tag: [tags.comment, tags.meta], color: 'var(--code-comment)', fontStyle: 'italic' },
  { tag: [tags.tagName, tags.typeName, tags.className], color: 'var(--code-type)' },
  { tag: [tags.attributeName, tags.propertyName], color: 'var(--code-property)' },
  {
    tag: [tags.function(tags.variableName), tags.definition(tags.variableName)],
    color: 'var(--code-function)',
  },
  { tag: tags.heading, color: 'var(--code-keyword)', fontWeight: '700' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: tags.strong, fontWeight: '700' },
  { tag: [tags.link, tags.url], color: 'var(--code-string)', textDecoration: 'underline' },
  { tag: tags.invalid, color: 'var(--code-invalid)' },
])
