// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { Editor, getNodeType, Node, type ChainedCommands, type RawCommands } from '@tiptap/core'
import type { Node as PmNode } from '@tiptap/pm/model'
import { Plugin, type EditorState, type Transaction } from '@tiptap/pm/state'
import { ReplaceStep } from '@tiptap/pm/transform'
import type { DocDefaults, NumberingDef, StyleInfo } from '@gladoffice/docx-engine'
import { isIgnored } from '../revision-fields'
import { writtenLevel } from '../headings'
import { listNumber } from '../list-starts'
import { anchorAttrs, clipboardParaAttrs, paraContentSpec, blockAttrs } from './block-attrs'

export const DocParagraph = Node.create({
  name: 'docParagraph',
  group: 'block',
  content: 'inline*',
  addAttributes() {
    return { ...anchorAttrs, unnumberedStyle: { default: null as string | null } }
  },
  parseHTML() {
    // getAttrs null = match with defaults (foreign HTML); data-para restores formatting
    return [{ tag: 'p', getAttrs: (el) => clipboardParaAttrs(el as HTMLElement) }]
  },
  renderHTML({ node }) {
    return ['p', blockAttrs(node), paraContentSpec(node)]
  },
  addProseMirrorPlugins() {
    return [new Plugin({ appendTransaction: markCellBefore })]
  },
  addKeyboardShortcuts() {
    return {
      // Word: Backspace at the start of a paragraph takes its first-line indent away, then its
      // own left indent (a list item after its number was removed), and only then joins the
      // previous paragraph
      Backspace: () => {
        const { state } = this.editor
        const { $from, empty } = state.selection
        if (!empty || $from.parentOffset !== 0) return false
        const node = $from.parent
        if (node.type.name !== 'docParagraph') return false
        const styleFirst = styleFirstLineTw(node.attrs.styleId as string | null, this.editor)
        const firstLine = node.attrs.indentFirstLine as number | null
        if ((firstLine ?? styleFirst) > 0)
          return this.editor.commands.command(({ tr }) => {
            tr.setNodeAttribute($from.before(), 'indentFirstLine', styleFirst > 0 ? 0 : null)
            return true
          })
        if (!(Number(node.attrs.indentLeft) > 0)) return false
        const styleLeft = styleIndentLeftTw(node.attrs.styleId as string | null, this.editor)
        return this.editor.commands.command(({ tr }) => {
          tr.setNodeMarkup($from.before(), undefined, {
            ...node.attrs,
            indentLeft: styleLeft ? 0 : null,
            indentFirstLine: firstLine != null && firstLine < 0 ? null : firstLine,
          })
          return true
        })
      },
    }
  },
})

/**
 * Enter at the very start of a cell paragraph: both parts keep its cellSource, so the empty
 * part before it is marked, and the save keeps the control around the text after it
 * (docs/spec/docs-source-roundtrip.md)
 */
function markCellBefore(trs: readonly Transaction[], _old: EditorState, state: EditorState) {
  const at: number[] = []
  trs.forEach((t, n) =>
    t.steps.forEach((step, i) => {
      // a split: an empty closing part and an empty opening part, inserted at one point; that of an
      // undone join gives back what was there
      if (isIgnored(t) || !(step instanceof ReplaceStep) || step.from !== step.to) return
      const { content, openStart, openEnd } = step.slice
      if (openStart !== 1 || openEnd !== 1 || content.childCount !== 2 || content.size !== 4) return
      const $at = t.docs[i]!.resolve(step.from)
      const para = $at.parent
      if ($at.parentOffset || !para.content.size || typeof para.attrs.cellSource !== 'number')
        return
      let pos = t.mapping.slice(i).map(step.from, -1)
      for (const later of trs.slice(n + 1)) pos = later.mapping.map(pos, -1)
      at.push(pos)
    }),
  )
  if (!at.length) return null
  const tr = state.tr
  for (const pos of at) {
    const $pos = state.doc.resolve(pos)
    const node = $pos.parent
    if (node.isTextblock && typeof node.attrs.cellSource === 'number' && !node.attrs.cellBefore)
      tr.setNodeAttribute($pos.before(), 'cellBefore', true)
  }
  return tr.docChanged ? tr : null
}

/** the style's first-line indent; a paragraph without a style has the default one's */
function styleFirstLineTw(styleId: string | null, editor: Editor): number {
  const storage = editor.storage.listNumbering as ListNumberingStorage | undefined
  const styles = storage?.styles
  const style = styleId
    ? styles?.get(styleId)
    : [...(styles?.values() ?? [])].find((s) => s.isDefault && s.type === 'paragraph')
  return style?.display?.indentFirstLineTwips ?? 0
}

function styleIndentLeftTw(styleId: string | null, editor: Editor): number | null {
  if (!styleId) return null
  const storage = editor.storage.listNumbering as ListNumberingStorage | undefined
  return storage?.styles?.get(styleId)?.display?.indentLeftTwips ?? null
}

/**
 * Where a list item's text starts (twips): its own w:ind, else the numbering
 * level's, else the style's, else the CSS default the item renders with.
 */
function listTextIndentTw(node: PmNode, editor: Editor): number {
  if (node.attrs.indentLeft != null) return Number(node.attrs.indentLeft)
  const ilvl = Number(node.attrs.ilvl) || 0
  const storage = editor.storage.listNumbering as ListNumberingStorage | undefined
  const numId = node.attrs.numId as string | null
  const level = numId != null ? storage?.defs.get(numId)?.levels[ilvl] : undefined
  if (level?.indentLeft !== undefined) return level.indentLeft
  return (
    styleIndentLeftTw(node.attrs.styleId as string | null, editor) ?? 792 + 432 * Math.min(ilvl, 4)
  )
}

// A newly applied style should still supply its number.
function unnumberedStyle(node: PmNode, editor: Editor) {
  const styleId = node.attrs.styleId as string | null
  const numbering = styleId && editor.storage.listNumbering.styles?.get(styleId)?.numPr
  return numbering && numbering !== 'none' ? styleId : null
}

function paragraphAttrsOfListItem(node: PmNode): Record<string, unknown> {
  const {
    kind: _k,
    numId: _n,
    ilvl: _l,
    indentLeft: _il,
    indentFirstLine: _if,
    ...rest
  } = node.attrs
  return rest
}

export const DocHeading = Node.create({
  name: 'docHeading',
  group: 'block',
  content: 'inline*',
  addAttributes() {
    return {
      ...anchorAttrs,
      level: { default: 1 },
      /** level from a direct w:outlineLvl on a non-heading style (body formatting) */
      outlineOnly: { default: null as boolean | null },
    }
  },
  parseHTML() {
    return [1, 2, 3, 4, 5, 6].map((level) => ({
      tag: `h${level}`,
      getAttrs: (el) => ({ level, ...clipboardParaAttrs(el as HTMLElement) }),
    }))
  },
  renderHTML({ node }) {
    const level = writtenLevel(node.attrs.level)
    const attrs = blockAttrs(node)
    // heading by direct w:outlineLvl alone: the built-in h1-h6 font rules skip this class
    if (node.attrs.outlineOnly) attrs.class = `${attrs.class ?? ''} doc-outline-only`.trim()
    return [`h${level}`, attrs, paraContentSpec(node)]
  },
})

export const DocListItem = Node.create({
  name: 'docListItem',
  group: 'block',
  content: 'inline*',
  addAttributes() {
    return {
      ...anchorAttrs,
      kind: { default: 'bullet' as 'bullet' | 'ordered' },
      numId: { default: null as string | null },
      ilvl: { default: 0 },
      /** the number an HTML list sets, until settleListNumbers takes it off (list-starts.ts) */
      setNumber: { default: null as number | null },
      /** the paragraph's own w:outlineLvl as a heading level, 0 for body text (headings.ts) */
      outlineLevel: { default: null as number | null },
    }
  },
  parseHTML() {
    const ilvlOf = (el: HTMLElement): number => {
      let depth = -1
      for (let node = el.parentElement; node; node = node.parentElement) {
        if (node.tagName === 'UL' || node.tagName === 'OL') depth++
      }
      return Math.max(0, Math.min(depth, 8))
    }
    return [
      {
        tag: 'li',
        getAttrs: (el) => ({
          kind: (el as HTMLElement).closest('ol') ? 'ordered' : 'bullet',
          ilvl: ilvlOf(el as HTMLElement),
          setNumber: listNumber((el as HTMLElement).dataset.gladNumber),
          ...clipboardParaAttrs(el as HTMLElement),
        }),
      },
      // our own clipboard HTML: renderHTML emits <div class="doc-li …">, which
      // no rule matched before r117 — pasting a GladOffice list item degraded it
      // to plain text. kind/ilvl ride in data-para; classes are the fallback.
      {
        tag: 'div.doc-li',
        getAttrs: (el) => {
          const div = el as HTMLElement
          const attrs = clipboardParaAttrs(div) ?? {}
          if (attrs.kind === undefined) {
            attrs.kind = div.classList.contains('doc-li-ordered') ? 'ordered' : 'bullet'
          }
          if (attrs.ilvl === undefined) {
            const m = /(?:^|\s)ilvl-(\d)(?:\s|$)/.exec(div.className)
            attrs.ilvl = m ? Number(m[1]) : 0
          }
          return attrs
        },
      },
    ]
  },
  renderHTML({ node }) {
    const base = blockAttrs(node, { includeIndent: false, listGeometry: true })
    const cls = [
      'doc-li',
      `doc-li-${node.attrs.kind}`,
      `ilvl-${Math.min(Number(node.attrs.ilvl) || 0, 4)}`,
      base['class'] ?? '',
    ]
      .filter(Boolean)
      .join(' ')
    // doc-style-css keys the auto-spacing collapse between items on the list identity
    if (node.attrs.numId != null) base['data-num'] = String(node.attrs.numId)
    return ['div', { ...base, class: cls }, paraContentSpec(node)]
  },
  addCommands() {
    return {
      // TipTap's own keeps the attributes of one block only: over several, each lost what ties
      // it to the file (its place, its section break)
      setNode:
        (typeOrName, attributes = {}) =>
        ({ state, tr, dispatch }) => {
          const type = getNodeType(typeOrName, state.schema)
          const attrs = (node: PmNode) => ({
            ...node.attrs,
            ...(type.name === 'docParagraph' &&
              node.type.name === 'docListItem' && {
                unnumberedStyle: unnumberedStyle(node, this.editor),
              }),
            ...attributes,
          })
          if (dispatch)
            for (const { $from, $to } of tr.selection.ranges)
              tr.setBlockType($from.pos, $to.pos, type, attrs)
          return true
        },
      /**
       * Word's Enter behavior inside a list: a non-empty item splits
       * into a sibling item (same kind/numId/level, numbering follows), an empty
       * one leaves the list. ProseMirror's default splitBlock produces the
       * schema's default block — a paragraph — which broke continuous entry.
       */
      continueDocList:
        () =>
        ({ state, chain }: { state: EditorState; chain: () => ChainedCommands }) => {
          const { $from, empty } = state.selection
          if (!empty) return false
          const node = $from.parent
          if (node.type.name !== 'docListItem') return false
          if (node.content.size === 0) {
            // Word: an empty nested item climbs one level per Enter; at the top
            // level it becomes a Normal paragraph with no indent
            const ilvl = Number(node.attrs.ilvl) || 0
            if (ilvl > 0)
              return chain()
                .updateAttributes('docListItem', { ilvl: ilvl - 1 })
                .run()
            return chain()
              .command(({ tr }) => {
                tr.setNodeMarkup($from.before(), state.schema.nodes.docParagraph, {
                  ...paragraphAttrsOfListItem(node),
                  styleId: null,
                })
                return true
              })
              .run()
          }
          // Word: Enter at the start of an item adds an empty item before it; the item keeps
          // its anchor and, in a cell, its content control
          if ($from.parentOffset === 0)
            return chain()
              .command(({ tr }) => {
                tr.insert(
                  $from.before(),
                  node.type.create({
                    ...node.attrs,
                    // The save wraps both halves of a controlled body item by their shared index.
                    docxIndex: node.attrs.sdtShell ? node.attrs.docxIndex : null,
                    bookmarks: null,
                    hiddenBookmarks: null,
                    commentStarts: null,
                    commentEnds: null,
                    // kept on one half only (keepOnSplit: false): the item's own
                    pageBreakBefore: false,
                    markHidden: false,
                    cellBefore: typeof node.attrs.cellSource === 'number',
                  }),
                )
                return true
              })
              .run()
          return chain()
            .splitBlock()
            .command(({ tr, dispatch }) => {
              const pos = tr.selection.$from.before(tr.selection.$from.depth)
              const created = tr.doc.nodeAt(pos)
              if (!created) return false
              // The split half is a fresh paragraph: turn it back into a sibling list item
              if (dispatch) {
                tr.setNodeMarkup(pos, state.schema.nodes.docListItem, {
                  ...created.attrs,
                  docxIndex: node.attrs.docxIndex,
                  kind: node.attrs.kind,
                  numId: node.attrs.numId,
                  ilvl: node.attrs.ilvl,
                })
              }
              return true
            })
            .run()
        },
    } as Partial<RawCommands>
  },
  addKeyboardShortcuts() {
    // Word: Tab / Shift+Tab change the level only from the start of an item
    // (or across several selected items); inside the text Tab is a tab character
    const atLevelPoint = () => {
      const { $from, $to } = this.editor.state.selection
      return $from.parentOffset === 0 || !$from.sameParent($to)
    }
    const changeLevel = (delta: number) => () => {
      if (!this.editor.isActive('docListItem')) return false
      if (!atLevelPoint()) {
        if (delta < 0) return true
        return this.editor.commands.command(({ tr }) => {
          tr.insertText('\t').scrollIntoView()
          return true
        })
      }
      const ilvl = Number(this.editor.getAttributes('docListItem').ilvl) || 0
      const next = Math.min(Math.max(ilvl + delta, 0), 8)
      if (next === ilvl) return true
      return this.editor.commands.updateAttributes('docListItem', { ilvl: next })
    }
    // Word's first Backspace at the start of an item: the number goes, the
    // paragraph keeps its text position as a plain left indent
    const removeMarker = () => {
      const { state } = this.editor
      const { $from, empty } = state.selection
      if (!empty || $from.parentOffset !== 0) return false
      const node = $from.parent
      if (node.type.name !== 'docListItem') return false
      const left = listTextIndentTw(node, this.editor)
      // an explicit 0 must survive when the style has an indent of its own
      const keepZero = !!styleIndentLeftTw(node.attrs.styleId as string | null, this.editor)
      return this.editor.commands.command(({ tr }) => {
        tr.setNodeMarkup($from.before(), state.schema.nodes.docParagraph, {
          ...paragraphAttrsOfListItem(node),
          unnumberedStyle: unnumberedStyle(node, this.editor),
          indentLeft: left > 0 || keepZero ? left : null,
        })
        return true
      })
    }
    return {
      Tab: changeLevel(1),
      'Shift-Tab': changeLevel(-1),
      Enter: () => (this.editor.commands as unknown as DocListCommands).continueDocList(),
      Backspace: removeMarker,
    }
  },
})

interface DocListCommands {
  continueDocList: () => boolean
}

export interface ListNumberingStorage {
  /** numId -> definition, from the open document's numbering.xml */
  defs: Map<string, NumberingDef>
  /** style/docDefaults display info: marker measurement reads the same font
   *  chain the ::before inherits (data-style rule -> .doc-page baseline) */
  styles?: Map<string, StyleInfo>
  docDefaults?: DocDefaults
  /** settings.xml w:defaultTabStop (twips) the marker tab falls back to */
  defaultTabTwips?: number
  /** w:doNotUseIndentAsNumberingTabStop: the marker tab never stops at the hanging indent */
  indentNotTabStop?: boolean
}

declare module '@tiptap/core' {
  interface Storage {
    listNumbering: ListNumberingStorage
  }
}
