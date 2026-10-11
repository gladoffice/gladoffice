// SPDX-License-Identifier: Apache-2.0
import { Extension, type Editor } from '@tiptap/core'
import type { Node as PmNode } from '@tiptap/pm/model'
import { Plugin, PluginKey, Selection, TextSelection, type Transaction } from '@tiptap/pm/state'
import { closeHistory } from '@tiptap/pm/history'
import { getActiveSubEditor } from '@gladoffice/docs-core/editor/active-editor'
import type { MarkdownBlockMetadata, MarkdownContainer } from './markdown-metadata'

export interface MarkdownKeymapOptions {
  canEdit: () => boolean
  isCurrent: (editor: Editor) => boolean
}
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T
const hasSource = (editor: Editor) =>
  typeof editor.state.doc.attrs.markdownId === 'string' && !!editor.state.doc.attrs.markdownId
const codeText = (node: PmNode) => node.textBetween(0, node.content.size, '', '\n')
const containsPath = (a: MarkdownContainer[], b: MarkdownContainer[]) =>
  a.length <= b.length && a.every((item, index) => item.id === b[index].id)

/** These are fresh paragraphs, not extra patches against an imported DOCX paragraph. */
function freshAttrs(node: PmNode) {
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
  ])
    if (key in attrs) attrs[key] = null
  return attrs
}
function bodyAttrs(containers: MarkdownContainer[]) {
  const depth = containers.filter((item) => /List$/.test(item.type)).length
  const quoted = containers.some((item) => item.type === 'blockquote')
  return {
    markdown: { kind: 'paragraph', containers, listLead: false, taskPrefix: false },
    indentLeft: depth ? depth * 360 : quoted ? 360 : null,
    borders: quoted ? 'l' : null,
  }
}

/** Keyboard parity for Markdown containers flattened into the Docs paragraph schema. */
export const MarkdownKeymap = Extension.create<MarkdownKeymapOptions>({
  name: 'markdownKeymap',
  priority: 1100,
  addOptions: () => ({ canEdit: () => true, isCurrent: () => true }),
  addProseMirrorPlugins() {
    const editor = this.editor
    const allowed = () =>
      !editor.isDestroyed &&
      editor.isEditable &&
      !getActiveSubEditor() &&
      this.options.canEdit() &&
      this.options.isCurrent(editor)
    function commit(tr: Transaction) {
      if (!allowed() || !hasSource(editor) || tr.before !== editor.state.doc) return
      if (tr.docChanged) {
        editor.view.dispatch(closeHistory(tr))
        // Separate subsequent typing and the next Enter from this structural edit.
        editor.view.dispatch(closeHistory(editor.state.tr))
      } else editor.view.dispatch(tr)
    }
    function exitCode(
      node: PmNode,
      pos: number,
      metadata: MarkdownBlockMetadata,
      before = false,
      trim = false,
    ) {
      const tr = editor.state.tr
      if (trim) tr.delete(pos + node.nodeSize - 3, pos + node.nodeSize - 1)
      const insertion = before ? pos : tr.mapping.map(pos + node.nodeSize)
      tr.insert(
        insertion,
        editor.schema.nodes.docParagraph.create(bodyAttrs(clone(metadata.containers))),
      )
      tr.setSelection(TextSelection.create(tr.doc, insertion + 1)).setStoredMarks(null)
      commit(tr)
    }
    function clearCode(node: PmNode, pos: number, metadata: MarkdownBlockMetadata) {
      const tr = editor.state.tr
      tr.setNodeMarkup(pos, editor.schema.nodes.docParagraph, {
        ...node.attrs,
        ...bodyAttrs([]),
        styleId: null,
        shadingFill: null,
        shadingDisplay: null,
      })
      const font = editor.schema.marks.docTextStyle
      node.forEach((child, offset) => {
        const mark = font?.isInSet(child.marks)
        if (!mark || (mark.attrs.font !== 'Consolas' && mark.attrs.fontAscii !== 'Consolas')) return
        const attrs = {
          ...mark.attrs,
          font: null,
          fontAscii: null,
          ...(mark.attrs.sizeHalfPoints === 19 ? { sizeHalfPoints: null } : {}),
        }
        tr.removeMark(pos + offset + 1, pos + offset + 1 + child.nodeSize, font)
        if (Object.values(attrs).some((value) => value !== null && value !== false))
          tr.addMark(pos + offset + 1, pos + offset + 1 + child.nodeSize, font.create(attrs))
      })
      // Lifting one leaf splits its surrounding containers, leaving both neighbors intact.
      const ids = new Map(metadata.containers.map((item) => [item.id, crypto.randomUUID()]))
      const seenItems = new Set<string>()
      // clearNodes also lifts a selected nested quote before clearing its code child.
      const quoteChain = metadata.containers.every((item) => item.type === 'blockquote')
      const outerQuotes = quoteChain ? metadata.containers.slice(0, -1).map((item) => item.id) : []
      const innerQuote = quoteChain ? metadata.containers.at(-1)?.id : undefined
      editor.state.doc.forEach((child, childPos) => {
        const value = child.attrs.markdown as MarkdownBlockMetadata | null
        if (childPos === pos || !value?.containers.some((item) => ids.has(item.id))) return
        const updated = clone(value)
        if (innerQuote && updated.containers.some((item) => item.id === innerQuote))
          updated.containers = updated.containers.filter((item) => !outerQuotes.includes(item.id))
        if (childPos < pos) {
          if (outerQuotes.length)
            tr.setNodeMarkup(childPos, undefined, { ...child.attrs, markdown: updated })
          return
        }
        updated.containers = updated.containers.map((item) => ({
          ...item,
          id: ids.get(item.id) ?? item.id,
        }))
        const item = value.containers.at(-1)
        const firstItem = item && ids.has(item.id) && !seenItems.has(item.id)
        for (const entry of value.containers) if (/Item$/.test(entry.type)) seenItems.add(entry.id)
        const at = tr.mapping.map(childPos)
        if (
          firstItem &&
          item.type === 'taskItem' &&
          !value.taskPrefix &&
          value.kind === 'paragraph'
        ) {
          updated.taskPrefix = true
          updated.listLead = true
          tr.insert(at + 1, editor.schema.text(item.attrs?.checked ? '☑ ' : '☐ '))
        }
        tr.setNodeMarkup(at, undefined, { ...child.attrs, markdown: updated })
      })
      tr.setStoredMarks(null)
      commit(tr)
    }
    function taskBreak(node: PmNode, pos: number, metadata: MarkdownBlockMetadata) {
      const { selection } = editor.state
      if (metadata.taskPrefix && !/^[☐☑] /.test(node.textContent)) return
      const from = Math.max(pos + 1 + (metadata.taskPrefix ? 2 : 0), selection.from)
      const to = Math.max(from, selection.to)
      const tr = editor.state.tr.replaceWith(from, to, editor.schema.nodes.hardBreak.create())
      tr.setSelection(TextSelection.create(tr.doc, from + 1))
      tr.setStoredMarks(
        (editor.state.storedMarks ?? selection.$from.marks()).filter((mark) =>
          editor.extensionManager.splittableMarks.includes(mark.type.name),
        ),
      )
      commit(tr)
    }
    function taskEnter(node: PmNode, pos: number, metadata: MarkdownBlockMetadata) {
      const { selection } = editor.state
      const prefix = metadata.taskPrefix ? 2 : 0
      if (prefix && !/^[☐☑] /.test(node.textContent)) return
      const from = Math.max(pos + 1 + prefix, selection.from)
      const to = Math.max(from, selection.to)
      const itemIndex = metadata.containers.length - 1
      const item = metadata.containers[itemIndex]
      const next = editor.state.doc.nodeAt(pos + node.nodeSize)
      const hasChildren = !!next?.attrs.markdown?.containers.some(
        (entry: MarkdownContainer) => entry.id === item.id,
      )
      const empty = node.content.size === prefix && selection.empty && !hasChildren
      if (empty) {
        const tr = editor.state.tr
        let containers = clone(metadata.containers.slice(0, itemIndex - 1))
        const outer = containers.at(-1)
        const nextContainers = next?.attrs.markdown?.containers as MarkdownContainer[] | undefined
        const lastNestedItem =
          nextContainers?.[itemIndex - 1]?.id !== metadata.containers[itemIndex - 1].id
        const nestedTask = outer?.type === 'taskItem' && lastNestedItem
        if (nestedTask) {
          containers = [
            ...containers.slice(0, -1),
            { ...outer, id: crypto.randomUUID(), attrs: { ...outer.attrs, checked: false } },
          ]
        }
        const attrs = { ...freshAttrs(node), ...bodyAttrs(containers) }
        attrs.markdown = { ...attrs.markdown, listLead: nestedTask, taskPrefix: nestedTask }
        tr.replaceWith(
          pos,
          pos + node.nodeSize,
          node.type.create(attrs, nestedTask ? editor.schema.text('☐ ') : undefined),
        )
        tr.setSelection(
          TextSelection.create(tr.doc, pos + 1 + (nestedTask ? 2 : 0)),
        ).setStoredMarks(null)
        commit(tr)
        return
      }
      const newItem = { ...item, id: crypto.randomUUID(), attrs: { ...item.attrs, checked: false } }
      const newMetadata = clone(metadata)
      newMetadata.containers[itemIndex] = newItem
      newMetadata.taskPrefix = true
      newMetadata.listLead = true
      const tr = editor.state.tr.delete(from, to)
      tr.split(from, 1, [
        { type: node.type, attrs: { ...freshAttrs(node), markdown: newMetadata } },
      ])
      tr.insert(from + 2, editor.schema.text('☐ '))
      const trailingStart = pos + node.nodeSize
      editor.state.doc.forEach((child, childPos) => {
        if (childPos < trailingStart) return
        const value = child.attrs.markdown as MarkdownBlockMetadata | null
        if (value?.containers[itemIndex]?.id !== item.id) return
        const updated = clone(value)
        updated.containers[itemIndex] = clone(newItem)
        tr.setNodeMarkup(tr.mapping.map(childPos), undefined, { ...child.attrs, markdown: updated })
      })
      tr.setSelection(TextSelection.create(tr.doc, from + 4))
      const splittable = editor.extensionManager.splittableMarks
      tr.setStoredMarks(
        (editor.state.storedMarks ?? selection.$from.marks()).filter((mark) =>
          splittable.includes(mark.type.name),
        ),
      )
      commit(tr)
    }
    return [
      new Plugin({
        key: new PluginKey('markdownKeymap'),
        props: {
          handleDOMEvents: {
            // Returning true here bypasses PM's keymaps without cancelling browser IME input.
            keydown: (view, event) =>
              hasSource(editor) && (view.composing || event.isComposing || event.keyCode === 229),
          },
          handleKeyDown(view, event) {
            if (!hasSource(editor) || view.composing || event.isComposing || event.keyCode === 229)
              return false
            const { selection } = view.state
            const node = selection.$from.parent
            const metadata = node.attrs.markdown as MarkdownBlockMetadata | null
            const code = metadata?.kind === 'codeBlock'
            const task =
              metadata?.kind === 'paragraph' && metadata.containers.at(-1)?.type === 'taskItem'
            if (
              (!code && !task) ||
              !['Enter', 'Backspace', 'ArrowUp', 'ArrowDown'].includes(event.key)
            )
              return false
            // Arrows always navigate; only edits are refused without permission.
            if (!allowed()) return event.key === 'Enter' || event.key === 'Backspace'
            // A cross-block selection: Enter is refused, arrows and Backspace (like
            // Delete) keep their native behaviour.
            if (
              !(selection instanceof TextSelection) ||
              selection.$from.depth !== 1 ||
              selection.$from.parent !== selection.$to.parent
            )
              return event.key === 'Enter'
            const pos = selection.$from.before()
            const modified = event.shiftKey || event.ctrlKey || event.metaKey
            if (code) {
              if (event.key === 'Enter') {
                const triple =
                  !modified &&
                  selection.empty &&
                  selection.$from.parentOffset === node.content.size &&
                  codeText(node).endsWith('\n\n')
                if (modified || triple) exitCode(node, pos, metadata!, false, triple)
                else {
                  const font = editor.schema.marks.docTextStyle
                  const marks = view.state.storedMarks ?? selection.$from.marks()
                  const codeFont =
                    font.isInSet(marks) ??
                    font.create({ font: 'Consolas', fontAscii: 'Consolas', sizeHalfPoints: 19 })
                  commit(
                    view.state.tr
                      .replaceSelectionWith(editor.schema.nodes.hardBreak.create(), false)
                      .setStoredMarks([codeFont]),
                  )
                }
                return true
              }
              if (modified || event.altKey || !selection.empty) return false
              if (
                event.key === 'ArrowUp' &&
                pos === 0 &&
                !metadata!.containers.length &&
                selection.$from.parentOffset === 0
              ) {
                exitCode(node, pos, metadata!, true)
                return true
              }
              if (event.key === 'ArrowDown' && selection.$from.parentOffset === node.content.size) {
                const after = pos + node.nodeSize
                const next = view.state.doc.nodeAt(after)
                const containers = next?.attrs.markdown?.containers ?? []
                if (next && containsPath(metadata!.containers, containers)) {
                  commit(view.state.tr.setSelection(Selection.near(view.state.doc.resolve(after))))
                } else exitCode(node, pos, metadata!)
                return true
              }
              if (event.key === 'Backspace' && (selection.from === 1 || !node.content.size)) {
                clearCode(node, pos, metadata!)
                return true
              }
            } else if (event.key === 'Enter') {
              if (modified) taskBreak(node, pos, metadata!)
              else taskEnter(node, pos, metadata!)
              return true
            }
            return false
          },
        },
      }),
    ]
  },
})
