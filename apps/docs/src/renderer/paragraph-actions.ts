// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: share paragraph formatting commands without a React component dependency.
import type { Editor } from '@tiptap/core'
import { runUiOps } from '@gladoffice/docs-core/ai/ops'
export function toggleParaSpace(
  editor: Editor,
  side: 'spaceBefore' | 'spaceAfter',
  currentTwips: number,
): void {
  setParaAttrs(editor, { [side]: currentTwips > 0 ? 0 : 240, [`${side}Auto`]: null })
}

export function setParaAttrs(
  editor: Editor,
  attrs: Record<string, unknown>,
  /// Explicit target range: blur-committed inputs capture the selection at
  /// focus time — by blur, a click may already have moved the live selection
  /// to another paragraph.
  range?: { from: number; to: number },
): void {
  const size = editor.state.doc.content.size
  const target = range
    ? { range: { from: Math.min(range.from, size), to: Math.min(range.to, size) } }
    : { scope: 'selection' as const }
  runUiOps(editor, [{ op: 'setParagraphAttrs', target, attrs }], { focus: !range })
}

/** direct paragraph formatting dropped by Word's Ctrl+Q (the style's own values then show through) */
const DIRECT_PARA_ATTRS: Record<string, unknown> = {
  align: null,
  lineSpacing: null,
  lineRule: null,
  lineRawTwips: null,
  indentLeft: null,
  indentRight: null,
  indentFirstLine: null,
  spaceBefore: null,
  spaceAfter: null,
  spaceBeforeAuto: null,
  spaceAfterAuto: null,
  contextualSpacing: null,
  keepNext: null,
  keepLines: null,
  widowControl: null,
  suppressLineNumbers: null,
  shadingFill: null,
  borders: null,
  borderLines: null,
  tabStops: null,
  dropCap: null,
  pageBreakBefore: false,
}

/** Word's Ctrl+Q: reset the paragraph to its style, keeping the text and its character formatting */
export function clearParagraphFormatting(editor: Editor): void {
  setParaAttrs(editor, { ...DIRECT_PARA_ATTRS })
}
