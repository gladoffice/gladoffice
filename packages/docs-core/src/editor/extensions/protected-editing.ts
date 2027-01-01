// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { trustedHtml } from '@gladoffice/platform/trusted-types'
import { isComposing } from '@gladoffice/ui/composing'
import { pastePlainText } from '@gladoffice/ui/pasted-html'
import { Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { DOMSerializer, type Node as PmNode } from '@tiptap/pm/model'
import { NodeSelection, Plugin, PluginKey, TextSelection, type EditorState } from '@tiptap/pm/state'
import type { EditorView, NodeView } from '@tiptap/pm/view'
import { t } from '../../i18n/locale'
import {
  patchFieldParagraphXml,
  patchMathTokens,
  type FieldDisplay,
  type FormulaDisplay,
  type TableModel,
  type TextboxDisplay,
} from '@gladoffice/docx-engine'
import { ommlFragmentsOf, ommlToMathML } from '@gladoffice/math-latex'
import {
  countOpenText,
  dropActiveSubEditor,
  notifySubEditorState,
  setActiveSubEditor,
} from '../active-editor'
import { inlineToRuns, runsToInline, textboxParaSignature, type PmNode as PmJson } from '../convert'
import { boxStillEmpty, fieldTextPatch } from '../convert/save-patches'
import { formulaLatex, inlineMathML } from '../equation'
import { notExported } from '../not-exported'
import { namePastedMissing } from '../paste-source'
import { textboxBoxStyle, textboxIsFilled } from '../protected-render'
import { isBoxInText, setPictureAttrs } from '../run-picture'
import { boxInTextSpec } from './box-in-text-spec'
import { textboxSubExtensions } from './inline-nodes'
import { caretFromPoint } from './pictures'
// added where a box's editor mounts: in inline-nodes' module-level list it closed an import
// cycle through pictures.ts that ran the list before this extension existed (office page)
import { RunPictureExtension } from './run-picture-plugin'
import { textboxBandBottom, textboxBandTop } from './protected-box-spec'
import { protectedDomSpec } from './protected-spec'

export function buildProtectedDom(node: PmNode): HTMLElement {
  const { dom } = DOMSerializer.renderSpec(document, protectedDomSpec(node) as never)
  const el = dom as HTMLElement
  const mathml = (node.attrs.formulaDisplay as FormulaDisplay | null)?.mathml
  const mathHost = el.querySelector?.('.doc-formula-math')
  if (mathml && mathHost) {
    mathHost.innerHTML = trustedHtml(mathml)
    // MathML alone is only as high as its ink: each equation goes in a line of text
    for (const math of [...mathHost.children]) {
      const line = document.createElement('span')
      line.className = 'doc-formula-line'
      math.replaceWith(line)
      line.append(math)
    }
  }
  el.querySelectorAll?.('.doc-field-math').forEach((host) => {
    host.innerHTML = trustedHtml(inlineMathML(host.getAttribute('data-omml') ?? ''))
  })
  return el
}

export interface ProtectedContentEditor {
  /** its text is a line of the document: one click puts the caret there, as in Word */
  opensOnClick?: boolean
  setEditable(editable: boolean): void
  commit(): void
}

/** a new paragraph after the selected block, with the caret and `text` in it */
function lineBelow({ tr, schema, selection }: EditorState, text = '') {
  tr.insert(selection.to, schema.nodes.docParagraph!.create())
  tr.setSelection(TextSelection.create(tr.doc, selection.to + 1))
  return (text ? tr.insertText(text) : tr).scrollIntoView()
}

/** the line made for a composition, until that ends with a text in it, and the state before */
interface ComposedLine {
  /** where its text starts: a mark recorded on the line replaces the place before it */
  start: number
  before: EditorState
}
const composedLine = new PluginKey<ComposedLine | null>('composedLine')

/** Takes the line of a cancelled composition away as if it never was, also for Undo and Redo. */
function dropEmptyLine(view: EditorView) {
  if (view.isDestroyed || view.composing) return
  const { tr, selection } = view.state
  const line = composedLine.getState(view.state)
  if (!line) return
  tr.setMeta(composedLine, null)
  if (!tr.doc.resolve(line.start).parent.content.size) {
    const wasInLine = selection.from === line.start
    tr.delete(line.start - 1, line.start + 1)
    const { doc, selection: block } = line.before
    if (tr.doc.eq(doc)) {
      tr.setMeta('history$', { redo: false, historyState: Reflect.get(line.before, 'history$') })
      if (wasInLine) tr.setSelection(NodeSelection.create(tr.doc, block.from))
    } else tr.setMeta('addToHistory', false)
  }
  view.dispatch(tr)
}

/** presses and keys that a protected block, or a text box among words, keeps from the document */
export function keepsEvent(dom: HTMLElement, event: Event, boxes: TextboxDisplay[] | null) {
  const target = event.target as HTMLElement | null
  // Let ProseMirror plugins receive handle presses; floating-object
  // dragging is implemented at the editor-view level.
  if (target?.closest?.('.doc-move-handle')) return false
  const editing = dom.classList.contains('doc-content-editing')
  // Shape bodies (prst textboxes) drag-to-move on a plain press (Word
  // parity); a double-click still reaches the inner editor for the caret
  if (
    event.type === 'mousedown' &&
    (event as MouseEvent).detail < 2 &&
    target?.closest?.('.doc-textbox') &&
    !editing &&
    boxes?.[0]?.prst
  )
    return false
  const contentTarget = target?.closest?.(EDITABLE_PROTECTED_SELECTOR)
  return !!contentTarget && (event.type === 'mousedown' || editing)
}

/** a text box among its paragraph's words, its text edited in place; other pictures as drawn */
export function boxInTextView(
  node: PmNode,
  view: EditorView,
  getPos: () => number | undefined,
): NodeView {
  if (!isBoxInText(node)) return null as unknown as NodeView
  const dom = DOMSerializer.renderSpec(document, boxInTextSpec(node)).dom as HTMLElement
  let current = node
  const content = mountTextboxEditors(dom, () => current, getPos, view)
  const unwire = wireProtectedInteractionMode(dom, getPos, view, content)
  // what is typed in it, and its growth by that, stay with the open editor
  const look = ({ attrs: { textboxes, ...rest } }: PmNode) =>
    JSON.stringify([{ ...textboxes[0], paras: null, heightPx: null }, rest.wrap, rest.z])
  return {
    dom,
    update(next) {
      if (!isBoxInText(next) || look(next) !== look(current)) return false
      current = next
      content?.sync(next.attrs.textboxes)
      return true
    },
    ignoreMutation: () => true,
    stopEvent: (event) => keepsEvent(dom, event, current.attrs.textboxes),
    destroy() {
      unwire?.()
      content?.cleanup()
    },
  }
}

/**
 * ProseMirror puts a typed letter in place of a selected block. One that holds text, a field or a
 * drawing goes only by Delete or Backspace: what is typed gets a paragraph of its own below it.
 * A picture is replaced, as in Word.
 */
export function typingBesideBlock(): Plugin {
  const isKept = ({ selection }: EditorState) =>
    selection instanceof NodeSelection &&
    selection.node.type.name === 'docProtected' &&
    selection.node.attrs.blockType !== 'image'
  /** the place of what is typed while a text box among words is selected */
  const behindBox = ({ doc, selection }: EditorState) =>
    selection instanceof NodeSelection && isBoxInText(selection.node)
      ? TextSelection.create(doc, selection.to)
      : null
  return new Plugin({
    key: composedLine,
    state: {
      init: () => null,
      apply(tr, line: ComposedLine | null) {
        const set = tr.getMeta(composedLine) as ComposedLine | null | undefined
        if (set !== undefined || !line) return set ?? null
        const { pos: start, deletedAcross } = tr.mapping.mapResult(line.start, -1)
        return deletedAcross ? null : { ...line, start }
      },
    },
    props: {
      nodeViews: { docInlineImage: boxInTextView },
      handleTextInput: (view, _from, _to, text) => {
        const behind = behindBox(view.state)
        if (behind) {
          view.dispatch(view.state.tr.setSelection(behind).insertText(text).scrollIntoView())
          return true
        }
        if (!isKept(view.state)) return false
        view.dispatch(lineBelow(view.state, text))
        return true
      },
      handleDOMEvents: {
        compositionstart: (view) => {
          const before = view.state
          const behind = behindBox(before)
          if (behind) view.dispatch(before.tr.setSelection(behind))
          if (!isKept(before)) return false
          // one Undo step of its own with the text composed, however long that takes
          const { input } = view as unknown as { input: { compositionID: number } }
          const tr = lineBelow(before).setMeta('composition', input.compositionID)
          view.dispatch(
            closeHistory(tr.setMeta(composedLine, { start: tr.selection.from, before })),
          )
          return false
        },
        compositionend: (view) => {
          // ProseMirror reads what the composition left on the page within 20 ms
          if (composedLine.getState(view.state)) setTimeout(() => dropEmptyLine(view), 50)
          return false
        },
      },
    },
  })
}

/**
 * A paste into a field edited in place (a cell, a chart label, a field's text) takes the
 * clipboard's plain text: ProseMirror leaves these to the browser, whose own paste would
 * put the clipboard's HTML, remote pictures included, into the page
 * (docs-native-clipboard.md, Text fields). Text boxes are ProseMirror editors of their
 * own and parse their pastes themselves.
 */
export function pasteIntoField(event: ClipboardEvent): void {
  const target = event.target as globalThis.Node | null
  const element = target?.nodeType === 1 ? (target as Element) : target?.parentElement
  const field = element?.closest('[contenteditable]')
  if (field?.getAttribute('contenteditable') !== 'true') return
  if (field.classList.contains('ProseMirror')) return
  pastePlainText(event)
}

export const EDITABLE_PROTECTED_SELECTOR =
  'td, .doc-textbox, .doc-toc-title, .doc-toc-page, .doc-field-text, .doc-formula-token, ' +
  '.doc-formula-math, .doc-chart-title, .doc-chart-cell'

/** Object mode (single click/drag) and text mode (double click). */
export function wireProtectedInteractionMode(
  dom: HTMLElement,
  getPos: () => number | undefined,
  view: EditorView,
  contentEditor: ProtectedContentEditor | null,
): (() => void) | null {
  const handle = dom.querySelector('.doc-move-handle') as HTMLElement | null
  if (!handle && !contentEditor) return null

  const selectObject = () => {
    const pos = getPos()
    if (typeof pos !== 'number') return
    view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, pos)))
  }
  const setEditing = (editing: boolean) => {
    if (!contentEditor) editing = false
    if (editing === dom.classList.contains('doc-content-editing')) {
      contentEditor?.setEditable(editing)
      dom.draggable = !!handle && !editing
      return
    }
    if (!editing) contentEditor?.commit()
    contentEditor?.setEditable(editing)
    dom.classList.toggle('doc-content-editing', editing)
    dom.draggable = !!handle && !editing
  }
  const onMouseDown = (event: MouseEvent) => {
    if (event.button !== 0) return
    const target = event.target as HTMLElement | null
    if (!target) return
    if (target.closest('.doc-move-handle')) {
      setEditing(false)
      selectObject()
      return
    }
    const content = target.closest(EDITABLE_PROTECTED_SELECTOR)
    if (content && dom.contains(content)) {
      if (!dom.classList.contains('doc-content-editing')) selectObject()
      dom.draggable = !!handle && !dom.classList.contains('doc-content-editing')
      return
    }
    if (dom.classList.contains('doc-content-editing')) setEditing(false)
    selectObject()
  }
  const onDoubleClick = (event: MouseEvent) => {
    if (!contentEditor || !view.editable) return
    const target = event.target as HTMLElement | null
    const content = target?.closest<HTMLElement>(EDITABLE_PROTECTED_SELECTOR)
    if (!content || !dom.contains(content)) return
    setEditing(true)
    // the press before it selected the block, which left the focus with the document
    if (content.contains(document.activeElement)) return
    // a text box takes no focus itself, only the editor in it
    const field = content.querySelector<HTMLElement>('.ProseMirror') ?? content
    field.focus()
    const selection = getSelection()
    // a word or a stretch that the mouse selected stays
    if (!selection || (!selection.isCollapsed && field.contains(selection.anchorNode))) return
    const at = caretFromPoint(event.clientX, event.clientY)
    if (at && field.contains(at.node)) selection.collapse(at.node, at.offset)
  }
  const onClick = (event: MouseEvent) => {
    const isPlain = !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey
    if (contentEditor?.opensOnClick && isPlain) onDoubleClick(event)
  }
  const onDocumentMouseDown = (event: MouseEvent) => {
    const target = event.target
    if (
      target instanceof HTMLElement &&
      !dom.contains(target) &&
      dom.classList.contains('doc-content-editing')
    ) {
      setEditing(false)
    }
  }
  /** a line of text is left as any other: by an arrow key at its first or last line, by Enter */
  const isLeaving = ({ key, shiftKey, target }: KeyboardEvent) => {
    if (!contentEditor?.opensOnClick || shiftKey) return false
    if (key === 'Enter') return true
    if (key !== 'ArrowUp' && key !== 'ArrowDown') return false
    const selection = getSelection()
    const caret = selection?.rangeCount ? selection.getRangeAt(0).getClientRects()[0] : null
    if (!caret) return true
    const box = (target as HTMLElement).getBoundingClientRect()
    return (key === 'ArrowUp' ? caret.top - box.top : box.bottom - caret.bottom) < caret.height
  }
  const onKeyDown = (event: KeyboardEvent) => {
    if (isComposing(event) || !dom.classList.contains('doc-content-editing')) return
    if (event.key !== 'Escape' && !isLeaving(event)) return
    setEditing(false)
    selectObject()
    // an arrow key goes on to the document, which moves from the selected block
    view.focus()
    if (event.key === 'Enter') view.dispatch(lineBelow(view.state))
  }

  // a save commits what is typed and leaves it open; a document no longer edited here ends it
  const onCommit = (event: Event) => {
    if ((event as CustomEvent).detail === 'end') setEditing(false)
  }

  setEditing(false)
  window.addEventListener('ai-docs-commit-tables', onCommit)
  dom.addEventListener('mousedown', onMouseDown, true)
  dom.addEventListener('dblclick', onDoubleClick, true)
  dom.addEventListener('click', onClick, true)
  document.addEventListener('mousedown', onDocumentMouseDown, true)
  dom.addEventListener('keydown', onKeyDown, true)
  return () => {
    window.removeEventListener('ai-docs-commit-tables', onCommit)
    dom.removeEventListener('mousedown', onMouseDown, true)
    dom.removeEventListener('dblclick', onDoubleClick, true)
    dom.removeEventListener('click', onClick, true)
    document.removeEventListener('mousedown', onDocumentMouseDown, true)
    dom.removeEventListener('keydown', onKeyDown, true)
  }
}

export function tdBlocks(td: HTMLElement) {
  // one rendered block per paragraph (below the exact-height / vertical-text
  // wrapper): read them structurally so empty paragraphs survive (innerText
  // drops trailing empty blocks) and NBSP stays document text
  const wrapper = td.children.length === 1 ? td.children[0] : null
  const host = wrapper?.matches('.cell-clip, .cell-vert') ? wrapper : td
  const blocks = Array.from(host.childNodes)
  if (
    blocks.length &&
    blocks.every((n): n is HTMLElement => n instanceof HTMLElement && n.tagName === 'DIV')
  )
    return blocks
}

export function tdParas(td: HTMLElement, blocks = tdBlocks(td)): string[] {
  if (blocks) {
    return blocks.map((el) => {
      return (el.innerText ?? el.textContent ?? '').replace(/\n$/, '')
    })
  }
  const text = (td.innerText ?? td.textContent ?? '').replace(/\n+$/, '')
  const paras = text.split('\n')
  if (paras.length === 1 && paras[0].trim() === '') return ['']
  return paras
}

/**
 * In-place cell editing: cells become contenteditable islands and
 * their text is committed back into the node's TableModel when focus leaves
 * the table (or when App broadcasts 'ai-docs-commit-tables' before saving).
 */
export function wireTableEditing(
  dom: HTMLElement,
  getNode: () => PmNode,
  getPos: () => number | undefined,
  view: EditorView,
): (ProtectedContentEditor & { cleanup(): void }) | null {
  const node = getNode()
  if (node.attrs.blockType !== 'table' || !node.attrs.table) return null
  const setEditable = (editable: boolean) => {
    for (const td of Array.from(dom.querySelectorAll('td'))) {
      td.setAttribute('contenteditable', editable ? 'true' : 'false')
    }
  }
  const dirty = new Set<HTMLElement>()
  dom.addEventListener('input', (e) => {
    const td = (e.target as HTMLElement | null)?.closest?.('td')
    if (td) dirty.add(td)
  })

  const { commit, settle } = countOpenText(dom, () => {
    const current = getNode()
    const model = current.attrs.table as TableModel
    const domTds = Array.from(dom.querySelectorAll('td'))
    let k = 0
    let changed = false
    const rows = model.rows.map((row) =>
      row.map((cell) => {
        if (cell.vMerge === 'continue') return cell
        const td = domTds[k++]
        if (!td || !dirty.has(td as HTMLElement)) return cell
        const paras = tdParas(td as HTMLElement)
        if (paras.join('\n') === cell.paras.join('\n')) return cell
        changed = true
        return { ...cell, paras }
      }),
    )
    dirty.clear()
    if (!changed) return
    const pos = getPos()
    if (typeof pos !== 'number') return
    view.dispatch(
      view.state.tr.setNodeMarkup(pos, undefined, { ...current.attrs, table: { ...model, rows } }),
    )
  })

  dom.addEventListener('focusout', (e) => {
    const next = (e as FocusEvent).relatedTarget as HTMLElement | null
    if (next && dom.contains(next)) return // moving between cells: not yet
    commit()
  })
  window.addEventListener('ai-docs-commit-tables', commit)
  return {
    setEditable,
    commit,
    cleanup: () => {
      window.removeEventListener('ai-docs-commit-tables', commit)
      settle()
    },
  }
}

/** the renderer pads empty protected content with one NBSP; every other NBSP is document text */
export function protectedText(element: HTMLElement): string {
  const text = element.innerText ?? element.textContent ?? ''
  return text === '\u00a0' ? '' : text
}

export function preventProtectedLineBreak(event: KeyboardEvent) {
  if (event.key === 'Enter') event.preventDefault()
}

function wireProtectedTextEditing(
  dom: HTMLElement,
  targets: HTMLElement[],
  commitChanges: () => void,
) {
  const setEditable = (editable: boolean) => {
    for (const target of targets)
      target.setAttribute('contenteditable', editable ? 'true' : 'false')
  }
  // only user input may rewrite the cached result: re-reading untouched DOM
  // text is lossy (innerText normalisation) and would dirty untouched content on save
  let dirty = false
  const markDirty = () => {
    dirty = true
  }
  const { commit, settle } = countOpenText(dom, () => {
    if (!dirty) return
    dirty = false
    commitChanges()
  })
  for (const target of targets) target.addEventListener('keydown', preventProtectedLineBreak)
  dom.addEventListener('input', markDirty)
  window.addEventListener('ai-docs-commit-tables', commit)
  return {
    setEditable,
    commit,
    cleanup: () => {
      for (const target of targets) target.removeEventListener('keydown', preventProtectedLineBreak)
      dom.removeEventListener('input', markDirty)
      window.removeEventListener('ai-docs-commit-tables', commit)
      settle()
    },
  }
}

/** Edit cached visible field results without exposing field instructions. */
export function wireFieldEditing(
  dom: HTMLElement,
  getNode: () => PmNode,
  getPos: () => number | undefined,
  view: EditorView,
): (ProtectedContentEditor & { cleanup(): void }) | null {
  const field = getNode().attrs.fieldDisplay as FieldDisplay | null
  // a chart caption is display-only: its field commit would rebuild the paragraph text
  if (!field || field.kind === 'pageBreak' || getNode().attrs.chartDisplay) return null
  const targets = Array.from(
    dom.querySelectorAll<HTMLElement>('.doc-toc-title, .doc-toc-page, .doc-field-text'),
  )
  if (targets.length === 0) return null

  const editor = wireProtectedTextEditing(dom, targets, () => {
    const current = getNode()
    const currentField = current.attrs.fieldDisplay as FieldDisplay | null
    if (!currentField) return
    const next: FieldDisplay = { ...currentField }
    if (currentField.kind === 'tocLine') {
      const left = dom.querySelector<HTMLElement>('.doc-toc-title')
      const right = dom.querySelector<HTMLElement>('.doc-toc-page')
      if (left) next.left = protectedText(left)
      if (right) next.right = protectedText(right)
    } else {
      const text = dom.querySelector<HTMLElement>('.doc-field-text')
      if (text) next.left = protectedText(text)
      // the formatted runs describe the pre-edit text: an edited result renders
      // as the plain string (a rebuild would otherwise redraw the stale runs)
      if (next.left !== currentField.left) delete next.runs
    }
    if (JSON.stringify(next) === JSON.stringify(currentField)) return
    const pos = getPos()
    if (typeof pos !== 'number') return
    const attrs: Record<string, unknown> = { ...current.attrs, fieldDisplay: next }
    const patch = current.attrs.genXml && fieldTextPatch({ fieldDisplay: next }, currentField)
    if (patch) attrs.genXml = patchFieldParagraphXml(String(current.attrs.genXml), patch)
    view.dispatch(view.state.tr.setNodeMarkup(pos, undefined, attrs))
  })
  return { ...editor, opensOnClick: field.kind === 'text' }
}

/** hover button beside each display formula of the block: full re-edit of its LaTeX */
export function wireFormulaLatexEdit(
  dom: HTMLElement,
  getNode: () => PmNode,
  getPos: () => number | undefined,
): (() => void) | null {
  const formula = getNode().attrs.formulaDisplay as FormulaDisplay | null
  if (!formula?.latex && !formula?.omml) return null
  // an equation without content is not drawn, so it has no button
  const drawn = ommlFragmentsOf(formula.omml ?? '').flatMap((omml, i) =>
    ommlToMathML(omml) ? [i] : [],
  )
  const maths = dom.querySelectorAll('.doc-formula-line > math')
  if (maths.length < 2) {
    const button = formulaEditButton(getNode, getPos, drawn[0] ?? 0)
    ;(dom.querySelector('.doc-formula-wrap') ?? dom).appendChild(button)
    return () => button.remove()
  }
  const buttons = [...maths].map((math, i) => {
    const button = formulaEditButton(getNode, getPos, drawn[i]!)
    button.classList.add('doc-formula-edit-line')
    math.before(button)
    return button
  })
  return () => buttons.forEach((button) => button.remove())
}

/** opens the block's equation number `index` in the equation dialog */
function formulaEditButton(
  getNode: () => PmNode,
  getPos: () => number | undefined,
  index: number,
): HTMLButtonElement {
  const button = notExported(document.createElement('button'))
  button.className = 'doc-formula-edit'
  button.title = t('editorEditFormulaLatex')
  button.textContent = t('editorEdit')
  button.setAttribute('contenteditable', 'false')
  button.addEventListener('mousedown', (e) => {
    e.preventDefault()
    e.stopPropagation()
  })
  button.addEventListener('click', (e) => {
    e.preventDefault()
    e.stopPropagation()
    const pos = getPos()
    // a file's formula has its LaTeX read on click (docs/spec/equations.md, 2)
    const { latex: source, omml } = getNode().attrs.formulaDisplay as FormulaDisplay
    const latex = formulaLatex({ latex: source, omml: ommlFragmentsOf(omml ?? '')[index] })
    if (typeof pos === 'number' && latex) {
      window.dispatchEvent(
        new CustomEvent('ai-docs-edit-inline-math', {
          detail: { pos, latex, kind: 'block', index },
        }),
      )
    }
  })
  return button
}

/** Edit OMML leaf tokens while keeping formula structure outside the editor. */
export function wireFormulaEditing(
  dom: HTMLElement,
  getNode: () => PmNode,
  getPos: () => number | undefined,
  view: EditorView,
): (ProtectedContentEditor & { cleanup(): void }) | null {
  const formula = getNode().attrs.formulaDisplay as FormulaDisplay | null
  if (!formula?.tokens.length) return null
  const targets = Array.from(dom.querySelectorAll<HTMLElement>('.doc-formula-token'))
  if (targets.length !== formula.tokens.length) return null

  return wireProtectedTextEditing(dom, targets, () => {
    const current = getNode()
    const currentFormula = current.attrs.formulaDisplay as FormulaDisplay | null
    if (!currentFormula || currentFormula.tokens.length !== targets.length) return
    const tokens = targets.map(protectedText)
    if (tokens.every((token, i) => token === currentFormula.tokens[i])) return
    const pos = getPos()
    if (typeof pos !== 'number') return
    // re-derive the 2D preview (and, for editor-created formulas, the OOXML
    // to be saved) from the patched OMML source
    const omml = currentFormula.omml ? patchMathTokens(currentFormula.omml, tokens) : undefined
    const nextFormula: FormulaDisplay = omml
      ? { tokens, omml, mathml: ommlToMathML(omml) }
      : { tokens }
    const attrs: Record<string, unknown> = { ...current.attrs, formulaDisplay: nextFormula }
    if (current.attrs.genXml) {
      attrs.genXml = patchMathTokens(String(current.attrs.genXml), tokens)
    }
    view.dispatch(view.state.tr.setNodeMarkup(pos, undefined, attrs))
  })
}

/** node attrs equality ignoring one key (identity per key is enough here) */
export function attrsEqualExcept(
  a: Record<string, unknown>,
  b: Record<string, unknown>,
  skip: string,
): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)])
  for (const key of keys) {
    if (key !== skip && !Object.is(a[key], b[key])) return false
  }
  return true
}

type TextboxPara = TextboxDisplay['paras'][number]

/** ProseMirror doc JSON for one textbox's rich content */
function textboxDocJson(box: TextboxDisplay): Record<string, unknown> {
  const paras = box.paras.map((para) => ({
    type: 'docParagraph',
    attrs: {
      styleId: para.styleId ?? null,
      align: para.align ?? null,
      lineSpacing: para.lineSpacing ?? null,
      lineRule: para.lineRule ?? null,
      lineRawTwips: para.lineRawTwips ?? null,
      snapToGrid: para.snapToGrid ?? null,
      indentLeft: para.indentLeft ?? null,
      indentRight: para.indentRight ?? null,
      indentFirstLine: para.indentFirstLine ?? null,
      spaceBefore: para.spaceBefore ?? null,
      spaceAfter: para.spaceAfter ?? null,
      spaceBeforeAuto: para.spaceBeforeAuto ?? null,
      spaceAfterAuto: para.spaceAfterAuto ?? null,
      shadingFill: para.shadingFill ?? null,
      shadingDisplay: para.shadingDisplay ?? null,
      shadingClear: para.shadingClear ?? null,
      borders: para.borders ?? null,
      bidi: para.bidi ?? null,
      bidiInherited: para.bidiInherited ?? null,
      listMarker: para.listMarker ?? null,
    },
    content: runsToInline(para.runs),
  }))
  // a shape with no w:txbxContent yet gets Word's centered authoring default,
  // so the live preview matches the jc="center" the inject save path writes
  const fresh = box.txbxIndex === undefined && box.shapeId !== undefined && !box.readOnly
  const emptyPara = fresh
    ? { type: 'docParagraph', attrs: { align: 'center' } }
    : { type: 'docParagraph' }
  return { type: 'doc', content: paras.length > 0 ? paras : [emptyPara] }
}

/** TextboxDisplay paragraphs from a sub-editor's current doc */
function subEditorParas(sub: Editor): TextboxPara[] {
  return ((sub.getJSON().content ?? []) as PmJson[]).map((p) => {
    const para: TextboxPara = { runs: inlineToRuns(p.content ?? []) }
    const attrs = p.attrs ?? {}
    const keys = [
      'styleId',
      'align',
      'lineSpacing',
      'lineRule',
      'lineRawTwips',
      'snapToGrid',
      'indentLeft',
      'indentRight',
      'indentFirstLine',
      'spaceBefore',
      'spaceAfter',
      'spaceBeforeAuto',
      'spaceAfterAuto',
      'shadingFill',
      'shadingDisplay',
      'shadingClear',
      'borders',
      'bidi',
      'bidiInherited',
      'listMarker',
    ] as const
    for (const key of keys) {
      const value = attrs[key]
      if (value !== null && value !== undefined) Object.assign(para, { [key]: value })
    }
    return para
  })
}

/**
 * Rich textbox editing: each rendered box hosts a full nested
 * Tiptap editor sharing the main schema's marks, so ribbon formatting (color,
 * bold, size, ...) works inside the box. Content commits back into the node's
 * TextboxDisplay model when focus leaves the block (or before saving); the
 * save path regenerates only the changed paragraphs inside w:txbxContent.
 */
export function mountTextboxEditors(
  dom: HTMLElement,
  getNode: () => PmNode,
  getPos: () => number | undefined,
  view: EditorView,
):
  | (ProtectedContentEditor & {
      cleanup: () => void
      sync: (boxes: TextboxDisplay[] | null) => void
    })
  | null {
  let knownBoxes = getNode().attrs.textboxes as TextboxDisplay[] | null
  if (!knownBoxes || knownBoxes.length === 0) return null

  const editors: Editor[] = []
  const boxEls = Array.from(dom.querySelectorAll('.doc-textbox')) as HTMLElement[]
  const minHeights = knownBoxes.map((box) => box.minHeightPx ?? box.heightPx)
  const measuredHeights = knownBoxes.map((box) => box.heightPx)
  const resizeFrames: Array<number | undefined> = []
  // wrapTopAndBottom band on the wrapper must follow autogrow, or the text
  // below would overlap a box that outgrew its parse-time height
  const refreshBand = () => {
    if (!knownBoxes || !dom.classList.contains('doc-protected-floating')) return
    const bottoms = knownBoxes.map((b, i) => textboxBandBottom(b, measuredHeights[i]))
    const band = Math.max(0, ...bottoms)
    if (band > 0) {
      // the band data drives syncAnchorBands: refresh it too, or the next
      // remeasure would restore the stale parse-time band over the autogrow
      dom.dataset.band = String(Math.round(band))
      dom.dataset.bands = knownBoxes
        .map((b, i) =>
          bottoms[i] > 0
            ? `${Math.max(0, Math.round(textboxBandTop(b, measuredHeights[i])))}:${Math.round(bottoms[i])}`
            : null,
        )
        .filter(Boolean)
        .join(' ')
      // a run-adjusted wrapper keeps its syncAnchorBands layout — writing the
      // own-band value here would break the whole run mid-edit; the next
      // remeasure re-lays the run out from the refreshed band data (page
      // slicing only updates then anyway)
      if (dom.dataset.bandAdj === undefined) dom.style.minHeight = `${band}px`
    }
  }
  const measureBox = (index: number) => {
    const el = boxEls[index]
    const minHeight = minHeights[index]
    if (!el || !minHeight) return
    const borderHeight = el.offsetHeight - el.clientHeight
    el.style.height = 'auto'
    const naturalHeight = Math.ceil(el.scrollHeight + borderHeight)
    const nextHeight = Math.max(minHeight, naturalHeight)
    el.style.height = `${nextHeight}px`
    measuredHeights[index] = nextHeight
    refreshBand()
  }
  const scheduleMeasure = (index: number) => {
    if (resizeFrames[index] !== undefined) cancelAnimationFrame(resizeFrames[index]!)
    resizeFrames[index] = requestAnimationFrame(() => {
      resizeFrames[index] = undefined
      measureBox(index)
    })
  }
  boxEls.forEach((el, i) => {
    const box = knownBoxes![i]
    if (!box) return
    // boxes whose content flattens tables / content controls into display lines
    // keep the static spec: a sub-editor commit would corrupt that structure
    if (box.readOnly) return
    el.replaceChildren() // the static spec children are replaced by the live editor
    const sub: Editor = new Editor({
      // tiptap's stylesheet ships as apps/docs/src/renderer/tiptap.css (Trusted Types)
      injectCSS: false,
      element: el,
      extensions: [...textboxSubExtensions, RunPictureExtension],
      content: textboxDocJson(box),
      editorProps: {
        transformPastedHTML: namePastedMissing,
        attributes: { class: 'doc-textbox-editor', spellcheck: 'false' },
      },
      onFocus: () => setActiveSubEditor(sub),
      onTransaction: ({ transaction }) => {
        notifySubEditorState(transaction.docChanged)
        if (transaction.docChanged) scheduleMeasure(i)
      },
    })
    // TipTap initializes the host element and may clear attributes emitted by
    // the static DOM spec, so reapply the shape geometry after mounting.
    el.setAttribute('style', textboxBoxStyle(box))
    el.classList.toggle('doc-textbox-filled', textboxIsFilled(box))
    editors[i] = sub
  })
  if (editors.length === 0) return null

  const setEditable = (editable: boolean) => {
    for (const sub of editors) {
      if (sub && !sub.isDestroyed) sub.setEditable(editable)
    }
  }

  const commit = () => {
    const current = getNode()
    const model = current.attrs.textboxes as TextboxDisplay[] | null
    if (!model) return
    let changed = false
    const next = model.map((box, i) => {
      const sub = editors[i]
      if (!sub || sub.isDestroyed) return box
      const paras = subEditorParas(sub)
      // the sub-editor of a paras:[] ink box always holds one seeded empty
      // paragraph — without text or pictures that is still "no content", not an edit, and
      // any measured height is a transient of the emptied text: commit nothing
      if (box.paras.length === 0 && boxStillEmpty(paras)) return box
      const same =
        paras.length === box.paras.length &&
        paras.every((p, j) => textboxParaSignature(p) === textboxParaSignature(box.paras[j]))
      const measuredHeight = minHeights[i] ? measuredHeights[i] : box.heightPx
      const sameHeight = measuredHeight === box.heightPx
      if (same && sameHeight) return box
      changed = true
      return { ...box, paras, heightPx: measuredHeight }
    })
    if (!changed) return
    const pos = getPos()
    if (typeof pos !== 'number') return
    knownBoxes = next
    view.dispatch(setPictureAttrs(view.state.tr, pos, current, { textboxes: next }))
  }

  /** external model change (undo of a commit, AI edit): re-feed the sub-editors */
  const sync = (boxes: TextboxDisplay[] | null) => {
    if (!boxes || boxes === knownBoxes) return
    knownBoxes = boxes
    boxes.forEach((box, i) => {
      const sub = editors[i]
      if (sub && !sub.isDestroyed) sub.commands.setContent(textboxDocJson(box))
      const el = boxEls[i]
      if (el) {
        el.setAttribute('style', textboxBoxStyle(box))
        el.classList.toggle('doc-textbox-filled', textboxIsFilled(box))
      }
      // corner resize only rewrites the attrs; without refreshing the minimum
      // the next autofit would shrink the box back below the resized height
      minHeights[i] = box.minHeightPx ?? box.heightPx
      measuredHeights[i] = box.heightPx
    })
    refreshBand()
  }

  dom.addEventListener('focusout', (e) => {
    const next = (e as FocusEvent).relatedTarget as HTMLElement | null
    if (next && dom.contains(next)) return // moving between boxes: not yet
    commit()
  })
  window.addEventListener('ai-docs-commit-tables', commit)
  const cleanup = () => {
    window.removeEventListener('ai-docs-commit-tables', commit)
    for (const frame of resizeFrames) {
      if (frame !== undefined) cancelAnimationFrame(frame)
    }
    for (const sub of editors) {
      if (!sub) continue
      dropActiveSubEditor(sub)
      sub.destroy()
    }
  }
  return { cleanup, sync, setEditable, commit }
}
