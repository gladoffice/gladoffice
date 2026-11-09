// SPDX-License-Identifier: Apache-2.0
import type { Editor } from '@tiptap/core'
import { Fragment, type Node as PmNode } from '@tiptap/pm/model'
import { Selection, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state'
import { closeHistory } from '@tiptap/pm/history'
import { getActiveSubEditor } from '@gladoffice/docs-core/editor/active-editor'
import type { MarkdownBlockMetadata, MarkdownContainer } from './markdown-metadata'

export const MARKDOWN_COMMAND_IDS = [
  'text',
  'heading-1',
  'heading-2',
  'heading-3',
  'heading-4',
  'heading-5',
  'heading-6',
  'quote',
  'code-block',
  'inline-code',
  'bullet-list',
  'ordered-list',
  'task-list',
  'task-toggle',
  'divider',
  'add-below',
  'duplicate',
  'move-up',
  'move-down',
  'delete',
] as const
export type MarkdownCommandId = (typeof MARKDOWN_COMMAND_IDS)[number]
export interface MarkdownCommandTarget {
  editor: Editor
  state: EditorState
  documentKey: unknown
  from: number
  to: number
  index: number
  /** Physical text blocks selected within the logical top-level Markdown block. */
  leafFrom: number
  leafTo: number
  explicit: boolean
}
export interface MarkdownBlockState {
  kind: MarkdownCommandId | 'other'
  checked: boolean | null
  language: string
  inlineCode: boolean
  from: number
  to: number
  index: number
}
interface MarkdownQueryRange {
  from: number
  to: number
}
interface MarkdownCommandOptions {
  language?: string
  range?: MarkdownQueryRange
  slash?: boolean
}
interface Block {
  node: PmNode
  pos: number
  index: number
}
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T
const uid = () => crypto.randomUUID()
const textKinds = new Set(['docParagraph', 'docHeading', 'docListItem'])
const metadata = (node: PmNode): MarkdownBlockMetadata =>
  clone(
    node.attrs.markdown ?? {
      kind: node.type.name === 'docHeading' ? 'heading' : 'paragraph',
      containers: [],
    },
  )
const blocks = (doc: PmNode): Block[] => {
  const result: Block[] = []
  doc.forEach((node, pos, index) => result.push({ node, pos, index }))
  return result
}
const group = (node: PmNode): string | undefined => {
  const value = metadata(node)
  return value.containers[0]?.id ?? value.group
}
const lastItem = (value: MarkdownBlockMetadata) => {
  for (let index = value.containers.length - 1; index >= 0; index--)
    if (/Item$/.test(value.containers[index].type)) return index
  return -1
}
const isList = (id: MarkdownCommandId) => ['bullet-list', 'ordered-list', 'task-list'].includes(id)
/** Word's built-in code styles the Markdown converter uses (docs/spec/docs-built-in-styles.md) */
const CODE_STYLE = 'HTMLPreformatted'
const CODE_CHAR_STYLE = 'HTMLCode'
const CODE_MARK = { font: 'Consolas', fontAscii: 'Consolas', styleId: CODE_CHAR_STYLE }
/**
 * Match the shared Markdown converter's document formatting, independent of chrome themes:
 * a quoted paragraph takes Word's Quote style, kept left-aligned at the quote's indent
 * (docs/spec/docs-built-in-styles.md).
 */
function presentation(containers: MarkdownContainer[], paragraph: boolean) {
  const quoted = containers.some((item) => item.type === 'blockquote')
  const depth = containers.filter((item) => /List$/.test(item.type)).length
  const quote = paragraph && quoted && !depth
  return {
    indentLeft: paragraph && depth ? 360 * depth : quoted ? 360 : null,
    indentFirstLine: null,
    borders: quoted ? 'l' : null,
    borderLines: null,
    ...(paragraph
      ? {
          styleId: quote ? 'Quote' : null,
          align: quote ? 'left' : null,
          indentRight: quote ? 0 : null,
        }
      : {}),
  }
}
const plainInline = (node: PmNode) => {
  let plain = true
  node.forEach((child) => {
    if (
      (!child.isText && child.type.name !== 'hardBreak') ||
      child.marks.some((mark) => mark.type.name === 'markdownImage')
    )
      plain = false
  })
  return plain
}
function copiedBlock(node: PmNode, ids: Map<string, string>): PmNode {
  const fresh = (id: string) => {
    if (!ids.has(id)) ids.set(id, uid())
    return ids.get(id)!
  }
  const attrs = { ...node.attrs }
  for (const key of [
    'docxIndex',
    'bookmarks',
    'hiddenBookmarks',
    'commentStarts',
    'commentEnds',
    'sdtShell',
    'blockRevision',
    'pPrChange',
    'paraMarkDel',
    'moveRevision',
  ]) {
    if (key in attrs) attrs[key] = null
  }
  if (attrs.markdown) {
    const value = metadata(node)
    value.containers = value.containers.map((item) => ({ ...item, id: fresh(item.id) }))
    if (value.group) value.group = fresh(value.group)
    attrs.markdown = value
  }
  if (node.isText) return node
  const children: PmNode[] = []
  node.forEach((child) => children.push(copiedBlock(child, ids)))
  return node.type.create(attrs, Fragment.fromArray(children), node.marks)
}

/** Semantic operations are one transaction because the DOCX model flattens Markdown containers. */
export function createMarkdownCommands(
  editor: () => Editor | null,
  canEdit: () => boolean,
  documentKey: () => unknown,
) {
  let disposed = false
  const targets = new WeakSet<MarkdownCommandTarget>()
  function available(): Editor | null {
    const current = editor()
    return !disposed &&
      current &&
      !current.isDestroyed &&
      !getActiveSubEditor() &&
      typeof current.state.doc.attrs.markdownId === 'string' &&
      current.schema.marks.markdownCode
      ? current
      : null
  }
  function capture(position?: number): MarkdownCommandTarget | null {
    const current = available()
    if (!current) return null
    const doc = current.state.doc
    const at = position ?? current.state.selection.from
    if (!Number.isInteger(at) || at < 0 || at >= doc.content.size) return null
    const all = blocks(doc)
    let first = all.findIndex((block) => block.pos <= at && at < block.pos + block.node.nodeSize)
    let last = first
    if (position === undefined && !current.state.selection.empty) {
      const end = current.state.selection.to
      while (last + 1 < all.length && all[last + 1].pos < end - 1) last++
    }
    const leafFrom = all[first].pos
    const leafTo = all[last].pos + all[last].node.nodeSize
    const firstGroup = group(all[first].node),
      lastGroup = group(all[last].node)
    while (first > 0 && firstGroup && group(all[first - 1].node) === firstGroup) first--
    while (last + 1 < all.length && lastGroup && group(all[last + 1].node) === lastGroup) last++
    const target = {
      editor: current,
      state: current.state,
      documentKey: documentKey(),
      from: all[first].pos,
      to: all[last].pos + all[last].node.nodeSize,
      index: first,
      leafFrom,
      leafTo,
      explicit: position !== undefined,
    }
    targets.add(target)
    return target
  }
  function valid(
    target: MarkdownCommandTarget | null | undefined,
    write = true,
  ): target is MarkdownCommandTarget {
    return (
      !!target &&
      targets.has(target) &&
      available() === target.editor &&
      target.documentKey === documentKey() &&
      target.state.doc === target.editor.state.doc &&
      (target.explicit || target.state.selection.eq(target.editor.state.selection)) &&
      (!write || (canEdit() && target.editor.isEditable))
    )
  }
  function state(target = capture()): MarkdownBlockState | null {
    if (!valid(target, false)) return null
    const node = target.state.doc.nodeAt(target.leafFrom)!
    const value = metadata(node)
    let kind: MarkdownBlockState['kind'] = 'other'
    if (value.kind === 'horizontalRule') kind = 'divider'
    else if (value.kind === 'codeBlock') kind = 'code-block'
    else if (node.type.name === 'docHeading')
      kind = `heading-${node.attrs.level}` as MarkdownCommandId
    else if (value.taskPrefix) kind = 'task-list'
    else if (node.type.name === 'docListItem')
      kind = node.attrs.kind === 'ordered' ? 'ordered-list' : 'bullet-list'
    else if (value.containers.some((item) => item.type === 'blockquote')) kind = 'quote'
    else if (textKinds.has(node.type.name)) kind = 'text'
    const selection = target.state.selection
    const code = target.editor.schema.marks.markdownCode
    return {
      kind,
      checked: value.taskPrefix ? node.textContent.startsWith('☑') : null,
      language: value.kind === 'codeBlock' ? String(value.attrs?.language ?? '') : '',
      inlineCode: selection.empty
        ? !!code.isInSet(target.state.storedMarks ?? selection.$from.marks())
        : target.state.doc.rangeHasMark(selection.from, selection.to, code),
      from: target.from,
      to: target.to,
      index: target.index,
    }
  }
  function selected(target: MarkdownCommandTarget, logical = false): Block[] {
    return blocks(target.state.doc).filter(
      (block) =>
        block.pos >= (logical ? target.from : target.leafFrom) &&
        block.pos < (logical ? target.to : target.leafTo),
    )
  }
  function canExecute(id: MarkdownCommandId, target = capture()): boolean {
    if (!valid(target) || !MARKDOWN_COMMAND_IDS.includes(id)) return false
    if (id === 'move-up') return target.from > 0
    if (id === 'move-down') return target.to < target.state.doc.content.size
    if (['add-below', 'divider', 'duplicate', 'delete'].includes(id)) return true
    if (
      id === 'quote' ||
      (id === 'text' &&
        metadata(target.state.doc.nodeAt(target.leafFrom)!).containers[0]?.type === 'blockquote')
    )
      return true
    if (id === 'inline-code') {
      const selection = target.state.selection
      if (!(selection instanceof TextSelection) || selection.$from.parent !== selection.$to.parent)
        return false
      return (
        textKinds.has(selection.$from.parent.type.name) &&
        plainInline(selection.$from.parent) &&
        metadata(selection.$from.parent).kind !== 'codeBlock'
      )
    }
    if (id === 'task-toggle')
      return selected(target).every(
        (block) => metadata(block.node).taskPrefix && /^[☐☑] /.test(block.node.textContent),
      )
    const rows = selected(target)
    if (
      (id === 'text' || id.startsWith('heading-')) &&
      rows.every((block) => metadata(block.node).group)
    )
      return true
    return (
      rows.length > 0 &&
      rows.every(
        (block) =>
          textKinds.has(block.node.type.name) &&
          !metadata(block.node).group &&
          (id !== 'code-block' || plainInline(block.node)),
      )
    )
  }
  function queryValid(target: MarkdownCommandTarget, range: MarkdownQueryRange): boolean {
    const { from, to } = range
    if (
      !Number.isInteger(from) ||
      !Number.isInteger(to) ||
      from >= to ||
      from < 1 ||
      to > target.state.doc.content.size
    )
      return false
    const start = target.state.doc.resolve(from),
      end = target.state.doc.resolve(to)
    return (
      start.parent === end.parent &&
      start.parent.isTextblock &&
      start.depth === 1 &&
      start.before() === target.leafFrom &&
      target.state.selection.empty &&
      to === target.state.selection.to &&
      /^\/[^\n]*$/.test(target.state.doc.textBetween(from, to, '\n', '\ufffc'))
    )
  }
  function finish(target: MarkdownCommandTarget, tr: Transaction): boolean {
    if (!valid(target)) return false
    if (!tr.docChanged && !tr.storedMarksSet) return false
    target.editor.view.dispatch(closeHistory(tr))
    target.editor.view.dispatch(closeHistory(target.editor.state.tr))
    target.editor.view.focus()
    return true
  }
  const paragraph = (
    current: Editor,
    text = '',
    value: MarkdownBlockMetadata = { kind: 'paragraph', containers: [] },
  ) =>
    current.schema.nodes.docParagraph.create(
      { markdown: value },
      text ? current.schema.text(text) : undefined,
    )
  function stripTask(tr: Transaction, pos: number): void {
    const node = tr.doc.nodeAt(pos)!
    if (metadata(node).taskPrefix && /^[☐☑] /.test(node.textContent)) tr.delete(pos + 1, pos + 3)
  }
  function cleanCodeFont(tr: Transaction, from: number, to: number): void {
    const type = tr.doc.type.schema.marks.docTextStyle
    const jobs: { from: number; to: number; attrs: Record<string, unknown> }[] = []
    tr.doc.nodesBetween(from, to, (node, pos) => {
      const mark = type?.isInSet(node.marks)
      if (
        node.isText &&
        mark &&
        (mark.attrs.font === 'Consolas' || mark.attrs.fontAscii === 'Consolas')
      ) {
        jobs.push({
          from: Math.max(pos, from),
          to: Math.min(pos + node.nodeSize, to),
          attrs: {
            ...mark.attrs,
            font: null,
            fontAscii: null,
            ...(mark.attrs.sizeHalfPoints === 19 ? { sizeHalfPoints: null } : {}),
            ...(mark.attrs.styleId === CODE_CHAR_STYLE ? { styleId: null } : {}),
          },
        })
      }
    })
    for (const job of jobs) {
      tr.removeMark(job.from, job.to, type)
      if (Object.values(job.attrs).some((value) => value !== null && value !== false))
        tr.addMark(job.from, job.to, type.create(job.attrs))
    }
  }
  function listChange(tr: Transaction, target: MarkdownCommandTarget, id: MarkdownCommandId): void {
    const listType =
      id === 'task-list' ? 'taskList' : id === 'ordered-list' ? 'orderedList' : 'bulletList'
    const sharedList = uid()
    const done = new Set<string>()
    for (const row of selected(target)) {
      const old = metadata(row.node),
        at = lastItem(old)
      const itemId = at >= 0 ? old.containers[at].id : null
      if (itemId && done.has(itemId)) continue
      if (itemId) done.add(itemId)
      const affected = itemId
        ? blocks(target.state.doc).filter((block) =>
            metadata(block.node).containers.some((item) => item.id === itemId),
          )
        : [row]
      const previousList = at > 0 ? old.containers[at - 1] : undefined
      const checked = old.taskPrefix && row.node.textContent.startsWith('☑')
      const list: MarkdownContainer =
        previousList?.type === listType
          ? previousList
          : {
              id: sharedList,
              type: listType,
              attrs: listType === 'orderedList' ? { start: 1 } : {},
            }
      const item: MarkdownContainer = {
        id: uid(),
        type: id === 'task-list' ? 'taskItem' : 'listItem',
        attrs: id === 'task-list' ? { checked: !!checked } : {},
      }
      for (const [index, block] of affected.entries()) {
        const pos = tr.mapping.map(block.pos),
          node = tr.doc.nodeAt(pos)!,
          value = metadata(node)
        const lead = index === 0
        const containers = itemId
          ? [...value.containers.slice(0, at - 1), list, item, ...value.containers.slice(at + 1)]
          : [...value.containers, list, item]
        if (lead) stripTask(tr, pos)
        const current = tr.doc.nodeAt(pos)!
        tr.setNodeMarkup(
          pos,
          lead
            ? id === 'task-list'
              ? target.editor.schema.nodes.docParagraph
              : target.editor.schema.nodes.docListItem
            : undefined,
          {
            ...current.attrs,
            ...(lead
              ? {
                  kind: id === 'ordered-list' ? 'ordered' : 'bullet',
                  numId: previousList?.type === listType ? current.attrs.numId : null,
                  ilvl: Math.max(
                    0,
                    containers.filter((container) => /List$/.test(container.type)).length - 1,
                  ),
                  styleId: null,
                  ...presentation(containers, id === 'task-list'),
                  ...(value.kind === 'codeBlock'
                    ? { shadingFill: null, shadingDisplay: null }
                    : {}),
                }
              : {}),
            markdown: {
              ...value,
              containers,
              ...(lead
                ? { kind: 'paragraph', attrs: {}, taskPrefix: id === 'task-list', listLead: true }
                : {}),
            },
          },
        )
        if (lead && value.kind === 'codeBlock')
          cleanCodeFont(tr, pos + 1, pos + current.nodeSize - 1)
        if (lead && id === 'task-list') tr.insertText(checked ? '☑ ' : '☐ ', pos + 1)
      }
    }
  }
  function execute(
    id: MarkdownCommandId,
    target = capture(),
    options: MarkdownCommandOptions = {},
  ): boolean {
    if (!canExecute(id, target) || !target || (options.range && !queryValid(target, options.range)))
      return false
    if (id === 'move-up' || id === 'move-down') {
      if (options.range) return false
      const neighbor = capture(id === 'move-up' ? target.from - 1 : target.to)
      return (
        !!neighbor &&
        move(
          target,
          id === 'move-up'
            ? neighbor
            : neighbor.to < target.state.doc.content.size
              ? capture(neighbor.to)
              : null,
        )
      )
    }
    const current = target.editor,
      tr = current.state.tr
    if (options.range) tr.delete(options.range.from, options.range.to)
    const map = (pos: number) => tr.mapping.map(pos)
    if (id === 'inline-code') {
      const { from, to, empty } = tr.selection
      const code = current.schema.marks.markdownCode
      const active = empty
        ? !!code.isInSet(tr.storedMarks ?? tr.selection.$from.marks())
        : tr.doc.rangeHasMark(from, to, code)
      const font = current.schema.marks.docTextStyle
      if (empty) {
        if (active) {
          tr.removeStoredMark(code)
          tr.removeStoredMark(font)
        } else {
          // other marks (a link) stay; the code font replaces the text font
          tr.addStoredMark(code.create())
          tr.addStoredMark(font.create(CODE_MARK))
        }
      } else if (active) {
        tr.removeMark(from, to, code)
        cleanCodeFont(tr, from, to)
      } else {
        tr.removeMark(from, to, font)
        tr.addMark(from, to, code.create())
        tr.addMark(from, to, font.create(CODE_MARK))
      }
    } else if (id === 'add-below' || id === 'divider') {
      const at = map(target.to)
      const added = paragraph(current, options.slash ? '/' : '')
      const content =
        id === 'divider'
          ? [
              current.schema.nodes.docParagraph.create({
                borders: 'b',
                markdown: { kind: 'horizontalRule', containers: [] },
              }),
              added,
            ]
          : [added]
      tr.insert(at, content)
      tr.setSelection(
        TextSelection.create(
          tr.doc,
          at + (id === 'divider' ? content[0].nodeSize : 0) + 1 + (options.slash ? 1 : 0),
        ),
      )
    } else if (id === 'duplicate') {
      const ids = new Map<string, string>()
      const content = selected(target, true).map((block) =>
        copiedBlock(tr.doc.nodeAt(map(block.pos))!, ids),
      )
      const at = map(target.to)
      tr.insert(at, content)
      tr.setSelection(Selection.near(tr.doc.resolve(at + 1)))
    } else if (id === 'delete') {
      const from = map(target.from),
        to = map(target.to)
      if (from === 0 && to === tr.doc.content.size) tr.replaceWith(from, to, paragraph(current))
      else tr.delete(from, to)
      tr.setSelection(Selection.near(tr.doc.resolve(Math.min(from + 1, tr.doc.content.size))))
    } else if (id === 'quote') {
      const quote = { id: uid(), type: 'blockquote' }
      for (const block of selected(target, true)) {
        const pos = map(block.pos),
          node = tr.doc.nodeAt(pos)!,
          value = metadata(node)
        if (value.containers[0]?.type !== 'blockquote')
          tr.setNodeMarkup(pos, undefined, {
            ...node.attrs,
            ...(textKinds.has(node.type.name)
              ? presentation([quote, ...value.containers], node.type.name === 'docParagraph')
              : {}),
            ...(value.kind === 'horizontalRule' ? { borders: 'bl' } : {}),
            markdown: { ...value, containers: [quote, ...value.containers] },
          })
      }
    } else if (isList(id)) {
      listChange(tr, target, id)
    } else if (id === 'task-toggle') {
      const checked = !selected(target).every((block) => block.node.textContent.startsWith('☑'))
      for (const block of selected(target)) {
        const pos = map(block.pos),
          node = tr.doc.nodeAt(pos)!,
          value = metadata(node)
        value.containers = value.containers.map((item) =>
          item.type === 'taskItem' ? { ...item, attrs: { ...item.attrs, checked } } : item,
        )
        tr.setNodeMarkup(pos, undefined, { ...node.attrs, markdown: value })
        tr.insertText(checked ? '☑' : '☐', pos + 1, pos + 2)
      }
    } else {
      const unquote =
        id === 'text' &&
        metadata(target.state.doc.nodeAt(target.leafFrom)!).containers[0]?.type === 'blockquote'
      if (!unquote) {
        const lifted = new Set<string>()
        for (const block of selected(target)) {
          const value = metadata(block.node),
            at = lastItem(value)
          if (at < 1 || lifted.has(value.containers[at].id)) continue
          const itemId = value.containers[at].id
          lifted.add(itemId)
          for (const related of blocks(target.state.doc)) {
            if (!metadata(related.node).containers.some((item) => item.id === itemId)) continue
            const pos = map(related.pos),
              node = tr.doc.nodeAt(pos)!,
              next = metadata(node)
            const index = next.containers.findIndex((item) => item.id === itemId)
            next.containers.splice(index - 1, 2)
            tr.setNodeMarkup(pos, undefined, {
              ...node.attrs,
              ...(textKinds.has(node.type.name)
                ? presentation(next.containers, node.type.name === 'docParagraph')
                : {}),
              ...(node.type.name === 'docListItem' && related.pos !== block.pos
                ? { ilvl: Math.max(0, Number(node.attrs.ilvl) - 1) }
                : {}),
              markdown: next,
            })
          }
        }
      }
      const groups = new Set(
        selected(target)
          .map((block) => metadata(block.node).group)
          .filter(Boolean),
      )
      const rows = unquote
        ? selected(target, true)
        : blocks(target.state.doc).filter(
            (block) =>
              (block.pos >= target.leafFrom && block.pos < target.leafTo) ||
              groups.has(metadata(block.node).group),
          )
      for (const block of rows) {
        const pos = map(block.pos),
          node = tr.doc.nodeAt(pos)!,
          value = metadata(node)
        if (unquote) {
          value.containers.shift()
          tr.setNodeMarkup(pos, undefined, {
            ...node.attrs,
            ...(textKinds.has(node.type.name)
              ? presentation(value.containers, node.type.name === 'docParagraph')
              : {}),
            ...(value.kind === 'horizontalRule'
              ? {
                  borders: value.containers.some((item) => item.type === 'blockquote') ? 'bl' : 'b',
                }
              : {}),
            markdown: value,
          })
          if (
            block.pos < target.leafFrom ||
            block.pos >= target.leafTo ||
            node.type.name === 'docListItem' ||
            !textKinds.has(node.type.name)
          )
            continue
        }
        stripTask(tr, pos)
        const latest = tr.doc.nodeAt(pos)!
        const heading = id.startsWith('heading-') ? Number(id.slice(-1)) : null
        const containers = value.containers.filter((item) => item.type === 'blockquote')
        const next: MarkdownBlockMetadata = {
          kind: id === 'code-block' ? 'codeBlock' : heading ? 'heading' : 'paragraph',
          containers,
          attrs:
            id === 'code-block'
              ? { language: options.language ?? value.attrs?.language ?? null }
              : heading
                ? { level: heading }
                : {},
          ...(value.group
            ? {
                group: value.group,
                groupType: heading ? 'heading' : 'paragraph',
                groupAttrs: heading ? { level: heading } : {},
              }
            : {}),
        }
        if (node.type.name === 'docProtected' && value.group) {
          tr.setNodeMarkup(pos, undefined, {
            ...node.attrs,
            markdown: {
              ...value,
              containers,
              groupType: next.groupType,
              groupAttrs: next.groupAttrs,
            },
          })
          continue
        }
        tr.setNodeMarkup(
          pos,
          heading ? current.schema.nodes.docHeading : current.schema.nodes.docParagraph,
          {
            ...latest.attrs,
            styleId: null,
            level: heading,
            outlineOnly: null,
            ...presentation(containers, !heading),
            ...(id === 'code-block' ? { shadingFill: 'F2F3F5', styleId: CODE_STYLE } : {}),
            ...(value.kind === 'codeBlock' && id !== 'code-block'
              ? { shadingFill: null, shadingDisplay: null }
              : {}),
            markdown: next,
          },
        )
        if (id === 'code-block') {
          tr.removeMark(pos + 1, pos + latest.nodeSize - 1)
          tr.addMark(
            pos + 1,
            pos + latest.nodeSize - 1,
            current.schema.marks.docTextStyle.create({
              font: 'Consolas',
              fontAscii: 'Consolas',
              sizeHalfPoints: 19,
            }),
          )
        } else if (value.kind === 'codeBlock') cleanCodeFont(tr, pos + 1, pos + latest.nodeSize - 1)
      }
    }
    return finish(target, tr)
  }
  function move(
    source: MarkdownCommandTarget | null,
    before: MarkdownCommandTarget | null,
  ): boolean {
    if (!valid(source) || (before !== null && !valid(before))) return false
    const at = before?.from ?? source.state.doc.content.size
    if (at >= source.from && at <= source.to) return false
    const tr = source.editor.state.tr
    const moved = tr.doc.slice(source.from, source.to).content
    const selection = tr.selection
    const inside = selection.from >= source.from && selection.to <= source.to
    tr.delete(source.from, source.to)
    const destination = at > source.to ? at - (source.to - source.from) : at
    tr.insert(destination, moved)
    if (inside) {
      const json = selection.toJSON()
      if (typeof json.anchor === 'number') json.anchor += destination - source.from
      if (typeof json.head === 'number') json.head += destination - source.from
      tr.setSelection(Selection.fromJSON(tr.doc, json))
    }
    return finish(source, tr)
  }
  function clearSlash(
    target: MarkdownCommandTarget | null,
    range: MarkdownQueryRange,
  ): MarkdownCommandTarget | null {
    if (!valid(target) || !queryValid(target, range)) return null
    if (!finish(target, target.editor.state.tr.delete(range.from, range.to))) return null
    return capture()
  }
  return {
    capture,
    state,
    canExecute,
    execute,
    move,
    clearSlash,
    dispose: () => {
      disposed = true
    },
  }
}
