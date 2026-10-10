// SPDX-License-Identifier: Apache-2.0
import type { Editor } from '@tiptap/core'
import type { Selection } from '@tiptap/pm/state'
import type { Lang } from '@gladoffice/i18n'
import { getActiveSubEditor } from '@gladoffice/docs-core/editor/active-editor'
import { translate, type StringKey } from '@gladoffice/docs-core/i18n/locale'
import type { MarkdownCommandTarget, MarkdownCommandId } from './markdown-commands'

export interface MarkdownInsertRequest {
  editor: Editor
  documentKey: unknown
  selection: Selection
  isCurrent(): boolean
  restoreSelection(): boolean
}
export interface MarkdownToolsProps {
  editor: Editor | null
  lang: Lang
  documentKey: unknown
  canEdit: boolean
  onInsertTable?: (request: MarkdownInsertRequest) => void
  onInsertImage?: (request: MarkdownInsertRequest) => void
  onInsertEquation?: (request: MarkdownInsertRequest) => void
}
export type MarkdownToolId = MarkdownCommandId | 'table' | 'image' | 'equation'
export interface MarkdownToolItem {
  id: MarkdownToolId
  key: StringKey
  values?: Record<string, string | number>
  aliases: string[]
}
export const markdownStyles: readonly MarkdownToolItem[] = [
  { id: 'text', key: 'appMdText', aliases: ['paragraph', 'p'] },
  ...Array.from({ length: 6 }, (_, index): MarkdownToolItem => ({
    id: `heading-${index + 1}` as MarkdownCommandId,
    key: 'ribbonStyleHeadingN',
    values: { n: index + 1 },
    aliases: [`h${index + 1}`, '#'.repeat(index + 1)],
  })),
  { id: 'quote', key: 'ribbonStyleQuote', aliases: ['blockquote', '>'] },
  { id: 'code-block', key: 'appMdCodeBlock', aliases: ['codeblock', '```'] },
]
export const markdownInline: readonly MarkdownToolItem[] = [
  { id: 'inline-code', key: 'appMdInlineCode', aliases: ['code'] },
  { id: 'bullet-list', key: 'ribbonBullets', aliases: ['ul', 'list', '-'] },
  { id: 'ordered-list', key: 'ribbonNumbering', aliases: ['ol', 'list', '1.'] },
  { id: 'task-list', key: 'appMdTaskList', aliases: ['todo', 'checkbox', '[]'] },
  { id: 'task-toggle', key: 'appMdTaskToggle', aliases: [] },
  { id: 'divider', key: 'appMdDivider', aliases: ['hr', 'rule', '---'] },
]
export const markdownBlocks: readonly MarkdownToolItem[] = [
  { id: 'add-below', key: 'appMdAddBelow', aliases: [] },
  { id: 'duplicate', key: 'appMdDuplicate', aliases: [] },
  { id: 'move-up', key: 'appMdMoveUp', aliases: [] },
  { id: 'move-down', key: 'appMdMoveDown', aliases: [] },
  { id: 'delete', key: 'appMdDelete', aliases: [] },
]
export const markdownSlash: readonly MarkdownToolItem[] = [
  ...markdownStyles,
  ...markdownInline.filter((item) => !['inline-code', 'task-toggle'].includes(item.id)),
  { id: 'table', key: 'ribbonTable', aliases: ['grid'] },
  { id: 'image', key: 'ribbonPicture', aliases: ['picture', 'img', 'photo'] },
  { id: 'equation', key: 'ribbonEquation', aliases: ['math', 'formula', 'latex', '$$'] },
]
export const markdownLabel = (lang: Lang, item: MarkdownToolItem): string =>
  translate(lang, item.key, item.values)
export function filterMarkdownTools(lang: Lang, query: string): MarkdownToolItem[] {
  const search = query.trim().toLocaleLowerCase()
  return markdownSlash.filter((item) =>
    [item.id, markdownLabel(lang, item), ...item.aliases].some((term) =>
      term.toLocaleLowerCase().includes(search),
    ),
  )
}
export interface MarkdownSlashMatch {
  target: MarkdownCommandTarget
  range: { from: number; to: number }
  query: string
}
export function markdownSlashMatch(
  editor: Editor,
  target: MarkdownCommandTarget,
): MarkdownSlashMatch | null {
  const { $from, empty } = editor.state.selection
  if (
    !empty ||
    $from.depth !== 1 ||
    !$from.parent.isTextblock ||
    !['docParagraph', 'docHeading', 'docListItem'].includes($from.parent.type.name)
  )
    return null
  const text = $from.parent.textBetween(0, $from.parentOffset, undefined, '\ufffc')
  const match = /(?:^|\s)\/([^\s/]*)$/.exec(text)
  if (!match) return null
  return {
    target,
    range: { from: $from.pos - match[1]!.length - 1, to: $from.pos },
    query: match[1]!,
  }
}

/** Viewport pixels also work when the document canvas is zoomed. */
export function markdownPopupPosition(
  anchor: Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>,
  width: number,
  height: number,
  viewport: { width: number; height: number },
  rtl = false,
): { left: number; top: number } {
  const margin = 8
  const left = rtl ? anchor.right - width : anchor.left
  const below = anchor.bottom + 4
  const top = below + height <= viewport.height - margin ? below : anchor.top - height - 4
  return {
    left: Math.max(margin, Math.min(left, viewport.width - width - margin)),
    top: Math.max(margin, Math.min(top, viewport.height - height - margin)),
  }
}

export function createMarkdownInsertRequest(
  props: () => MarkdownToolsProps,
  target: MarkdownCommandTarget,
  isDisposed: () => boolean,
): MarkdownInsertRequest {
  const owner = target.editor
  const documentKey = props().documentKey
  const doc = owner.state.doc
  const selection = owner.state.selection
  const isCurrent = () =>
    !isDisposed() &&
    props().editor === owner &&
    props().documentKey === documentKey &&
    props().canEdit &&
    !owner.isDestroyed &&
    owner.isEditable &&
    !getActiveSubEditor() &&
    owner.state.doc === doc &&
    owner.state.selection.eq(selection)
  return {
    editor: owner,
    documentKey,
    selection,
    isCurrent,
    restoreSelection() {
      if (!isCurrent()) return false
      owner.view.dispatch(owner.state.tr.setSelection(selection))
      owner.view.focus()
      return true
    },
  }
}
