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
    // whole while the editor has the room: the text gives way, not the panel's last row
    flexShrink: '0',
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
  // CodeMirror's stock fields are white and its buttons a light grey gradient, unreadable
  // with the dark theme's light text; both take the tokens (docs/spec/editors/code-text.md)
  '.cm-panel .cm-textfield, .cm-panel .cm-button': {
    backgroundColor: 'var(--surface)',
    backgroundImage: 'none',
    color: 'var(--text)',
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius-sm)',
  },
  '.cm-panel .cm-textfield:focus-visible, .cm-panel .cm-button:focus-visible': {
    outline: '2px solid var(--accent)',
    outlineOffset: '1px',
  },
  '.cm-panel .cm-button': { cursor: 'pointer' },
  '.cm-panel .cm-button:hover': { backgroundColor: 'var(--bg-hover)' },
  '.cm-panel .cm-button:active': {
    backgroundColor: 'var(--pressed)',
    backgroundImage: 'none',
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
