// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
import { tick } from 'svelte'
import { IS_MAC } from '@gladoffice/i18n'
import { isEditableTarget } from '@gladoffice/ui/editable-target'
import { isComposing } from '@gladoffice/ui/composing'
import { zoomKey } from '@gladoffice/ui/zoom-keys'
import { letterKey } from '@gladoffice/ui/letter-key'
import { inModal } from '@gladoffice/ui/modal'
import { editor } from '../store/editorStore.svelte'
import { cellId } from '../utils/table'
import { escapeTarget, firstChild, moveTargets } from '../utils/deep-select'
import { diagramNode } from '../smartart/find'
import { createLine, createShape, createText } from '../utils/factory'
import type { TextToggle } from './canvas/bridge'
import type { EditorConfig } from './config'
import {
  copyStyleAction,
  deleteWithUndo,
  saysLocked,
  designScale,
  fitCanvas,
  insertElements,
  newPageAfter,
  nextPlaceholder,
  pasteStyleAction,
  startPresenter,
  startShow,
  textBoxWidth,
  textSize,
  typeInShape,
} from './actions'
import { stepFont, toggleText } from './toolbar/textStyle'
import { resolveKind } from '../export/html/kind'
import { ui } from './uiState.svelte'
import { preview } from './responsive/preview.svelte'
import { addAutoLayoutToSelection, moveInLayout, selectedInAutoLayout } from './responsive/actions'
import { t } from '../i18n'
import { annotate } from '@gladoffice/annotate/state'

const STYLE_KEYS: Partial<Record<string, TextToggle>> = { b: 'bold', i: 'italic', u: 'underline' }
const ARROWS = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']

/**
 * Keys aimed at the editor: it is on screen, and the key was not typed into the host
 * page around it (a host menu, a tab strip). Keys on `body` still count, so shortcuts
 * work after a click on empty canvas.
 */
function aimedAt(root: HTMLElement, e: KeyboardEvent): boolean {
  if (!root.isConnected) return false
  // a host that hides the editor (another tab in front) keeps its keys
  if (typeof root.checkVisibility === 'function' && !root.checkVisibility()) return false
  const target = e.target
  // a modal dialog (Edit data, Insert table, the template library) owns its keys
  if (inModal(e)) return false
  return !(target instanceof Node) || target === document.body || root.contains(target)
}

/** Full Canva-style keyboard map on window; returns the cleanup. `mac` picks PowerPoint
 *  for Mac's keys over PowerPoint for Windows' where they differ. */
export function bindShortcuts(
  config: Pick<EditorConfig, 'request'>,
  root: HTMLElement,
  mac = IS_MAC,
): () => void {
  // first arrow press opens one undo step, closed on keyup
  let nudging = false

  const onKeyDown = (e: KeyboardEvent) => {
    if (isComposing(e) || !aimedAt(root, e)) return
    // a Select's open list owns its keys, as a native select's does (type-ahead uses letters)
    if ((e.target as Element | null)?.closest?.('[role="listbox"]')) return
    const mod = e.ctrlKey || e.metaKey
    const key = letterKey(e)

    // the show, presenter view and open dialogs own the keyboard
    if (ui.presenting || ui.presenter || ui.dialog) return

    if (e.key === 'Escape') {
      if (annotate.active) annotate.close()
      else if (ui.painter) ui.painter = null
      else if (ui.drawShape || ui.pen) ui.putToolsDown()
      else if (editor.editingTextId) {
        editor.stopTextEdit()
        // the text box goes away: the canvas, whose element stays selected, takes the keys
        root.querySelector<HTMLElement>('.artboard-viewport')?.focus({ preventScroll: true })
      } else if (editor.croppingId) editor.stopCrop()
      else if (editor.pointsId) editor.stopEditPoints()
      // up one level: a text being edited stays selected, a selection selects its group
      else editor.select(escapeTarget(editor.page, editor.selection))
      return
    }

    // ── Print (Ctrl/⌘+P) wherever focus is, a text box or a field included: the browser
    // must never print the app page
    if (mod && !e.shiftKey && !e.altKey && key === 'p') {
      e.preventDefault()
      ui.dialog = 'print'
      return
    }

    // annotate mode (docs/spec/editors.md, Annotate for AI): the canvas neither selects
    // nor edits; saving and zoom still work
    if (annotate.active) {
      if (!mod || e.altKey || isEditableTarget(e.target)) return
      if (!['s', '=', '+', '-', '0'].includes(key)) return
    }

    // ── Slide Show › Start, as PowerPoint: F5 from the beginning, Shift+F5 from here
    // (Ctrl too, as PowerPoint for the web); on a Mac ⌘Return and ⌘⇧Return below
    const deck = resolveKind(editor.doc) === 'deck'
    // Alt+F5: the presenter view (a deck's), as PowerPoint
    if (deck && e.key === 'F5' && e.altKey) {
      e.preventDefault()
      startPresenter()
      return
    }
    if (deck && e.key === 'F5' && !e.altKey) {
      e.preventDefault()
      startShow(e.shiftKey ? 'current' : 'beginning')
      return
    }

    // a Select keeps the focus after a pick and has no text of its own: Undo takes the pick back
    const history =
      mod &&
      !e.altKey &&
      (key === 'z' || key === 'y') &&
      (e.target as Element | null)?.closest?.('button[role="combobox"]')
    if (!history && isEditableTarget(e.target)) return
    // the canvas (or the page body) has the focus: not the rail, the outline view or a panel
    const target = e.target
    const onCanvas =
      !(target instanceof Element) ||
      target === document.body ||
      !!target.closest('.artboard-viewport')

    // ── New page after the current one (PowerPoint's Ctrl/⌘+M), from the canvas or the rail
    if (mod && !e.altKey && !e.shiftKey && key === 'm') {
      e.preventDefault()
      newPageAfter()
      return
    }
    // ── Page Down and Page Up on the canvas: the next and previous page
    if (onCanvas && !mod && !e.altKey && (e.key === 'PageDown' || e.key === 'PageUp')) {
      e.preventDefault()
      editor.setPageIndex(editor.pageIndex + (e.key === 'PageDown' ? 1 : -1))
      return
    }

    // PowerPoint for Mac: ⌘Return from the current slide, ⌘⇧Return from the beginning.
    // PowerPoint for Windows: Ctrl+Enter goes to the next placeholder (while a text box
    // is edited, on every system, TextBody does the same)
    if (deck && !e.altKey && e.key === 'Enter') {
      if (mac && e.metaKey) {
        e.preventDefault()
        startShow(e.shiftKey ? 'beginning' : 'current')
        return
      }
      if (!mac && e.ctrlKey && !e.shiftKey && nextPlaceholder()) {
        e.preventDefault()
        return
      }
    }

    // ── Grow and shrink font (Ctrl/⌘+Shift+> and <) on the selected text boxes
    const grow = e.key === '>' || (e.shiftKey && e.code === 'Period')
    const shrink = e.key === '<' || (e.shiftKey && e.code === 'Comma')
    if (mod && !e.altKey && (grow || shrink)) {
      const texts = editor.selectedElements.filter((el) => el.type === 'text').map((el) => el.id)
      if (texts.length) {
        e.preventDefault()
        stepFont(texts, grow ? 1 : -1)
        return
      }
    }

    // ── Bold, italic, underline of the selected text boxes, as their toolbar buttons
    const style = STYLE_KEYS[key]
    if (mod && !e.altKey && !e.shiftKey && style) {
      const texts = editor.selectedElements.filter((el) => el.type === 'text')
      if (texts.length) {
        e.preventDefault()
        toggleText(
          texts.map((el) => el.id),
          texts[0]!,
          style,
        )
        return
      }
    }

    if (e.key === 'Enter' && editor.pointsId) {
      e.preventDefault()
      editor.stopEditPoints()
      return
    }

    // ── command search & modes: Ctrl/⌘K opens the search as its quick-access button does
    // (docs/spec/command-search.md, Keys)
    if (mod && key === 'k') {
      e.preventDefault()
      root.querySelector<HTMLButtonElement>('[data-command="quick.search"]')?.click()
      return
    }
    if (!mod && (e.key === '?' || (e.shiftKey && e.key === '/'))) {
      e.preventDefault()
      ui.dialog = 'shortcuts'
      return
    }
    if (mod && e.altKey && key === 'p') {
      e.preventDefault()
      ui.presenting = true
      return
    }
    const zoom = e.altKey && e.shiftKey ? undefined : zoomKey(e)
    if (zoom) {
      e.preventDefault()
      if (zoom === 'fitWidth') fitCanvas('width')
      else if (zoom === 'fit') fitCanvas('page')
      else if (zoom === 'actual') editor.zoomTo(1)
      else editor.zoomBy(zoom === 'in' ? 1.25 : 1 / 1.25)
      return
    }
    if (mod && e.altKey && !e.shiftKey && e.code === 'Digit2' && preview.offered) {
      e.preventDefault()
      fitCanvas('viewport')
      return
    }

    // ── style painter (PowerPoint's Ctrl+Shift+C / Ctrl+Shift+V; Ctrl+Alt too)
    if (mod && (e.altKey || e.shiftKey) && key === 'c') {
      e.preventDefault()
      copyStyleAction()
      return
    }
    if (mod && (e.altKey || e.shiftKey) && key === 'v') {
      e.preventDefault()
      pasteStyleAction()
      return
    }

    // ── document
    if (mod && key === 's') {
      // the host owns saving; without a handler the key reaches the host untouched
      if (!config.request) return
      e.preventDefault()
      config.request(e.shiftKey ? 'save-as' : 'save')
      return
    }

    // ── Find (Ctrl/⌘+F) and Replace (Ctrl/⌘+H)
    if (mod && !e.shiftKey && !e.altKey && (key === 'f' || key === 'h')) {
      e.preventDefault()
      ui.find = key === 'h' ? 'replace' : 'find'
      return
    }

    // ── history
    if (mod && !e.shiftKey && key === 'z') {
      e.preventDefault()
      editor.undo()
      return
    }
    if ((mod && e.shiftKey && key === 'z') || (mod && key === 'y')) {
      e.preventDefault()
      editor.redo()
      return
    }

    // ── clipboard & duplication
    if (mod && key === 'c') {
      editor.copySelection()
      return
    }
    if (mod && key === 'x') {
      if (!saysLocked(editor.selection)) editor.cutSelection()
      return
    }
    if (mod && key === 'd') {
      e.preventDefault()
      editor.duplicateSelection()
      return
    }
    if (mod && key === 'a') {
      e.preventDefault()
      editor.selectAll()
      return
    }

    // ── grouping
    if (mod && !e.shiftKey && key === 'g') {
      e.preventDefault()
      editor.groupSelection()
      return
    }
    if (mod && e.shiftKey && key === 'g') {
      e.preventDefault()
      editor.ungroupSelection()
      return
    }

    // ── Ctrl/⌘+] and [ with only text boxes selected: 1 pt larger or smaller (PowerPoint);
    // with anything else selected the layer order below
    const texts = editor.selectedElements
    if (
      mod &&
      !e.shiftKey &&
      !e.altKey &&
      (e.key === ']' || e.key === '[') &&
      texts.length &&
      texts.every((el) => el.type === 'text')
    ) {
      e.preventDefault()
      stepFont(editor.selection, e.key === ']' ? 1 : -1, true)
      return
    }

    // ── z-order
    if (mod && !e.altKey && (e.key === ']' || e.key === '}')) {
      e.preventDefault()
      editor.reorderElements(editor.selection, e.shiftKey ? 'front' : 'forward')
      return
    }
    if (mod && !e.altKey && (e.key === '[' || e.key === '{')) {
      e.preventDefault()
      editor.reorderElements(editor.selection, e.shiftKey ? 'back' : 'backward')
      return
    }

    // ── a mind map's or a flowchart's node: Tab, Enter, F2, Delete and Alt+arrows
    if (onCanvas && editor.selection.length === 1 && diagramNode.key?.(editor.selection[0]!, e)) {
      e.preventDefault()
      return
    }

    // ── delete
    if (e.key === 'Delete' || e.key === 'Backspace') {
      if (editor.selection.length) {
        e.preventDefault()
        deleteWithUndo(editor.selection)
      }
      return
    }

    // ── auto layout on a website (docs/spec/editors.md, Auto layout and breakpoints):
    // Shift+A adds it to the selection; arrows move a child earlier or later inside it
    if (preview.offered && !mod && !e.altKey) {
      if (e.shiftKey && key === 'a' && addAutoLayoutToSelection()) {
        e.preventDefault()
        return
      }
      const inside = ARROWS.includes(e.key) ? selectedInAutoLayout() : null
      if (inside) {
        e.preventDefault()
        moveInLayout(inside, e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1)
        return
      }
    }

    // ── nudge (first press = one undo step until keyup)
    if (ARROWS.includes(e.key)) {
      if (!editor.selection.length) return
      e.preventDefault()
      const step = e.shiftKey ? 10 : 1
      const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0
      const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0
      if (!nudging) {
        editor.beginGesture()
        nudging = true
      }
      editor.updateElements(
        moveTargets(editor.page, editor.selection, editor.selection[0]!),
        (el) => {
          el.x += dx
          el.y += dy
        },
      )
      return
    }

    // ── Tab and Shift+Tab step through the page's elements in z-order (PowerPoint),
    // only while the canvas has the focus, wrapping past either end (F6 leaves the
    // canvas); a page with nothing on it, and anywhere else, Tab moves the focus as usual
    const inViewport = target instanceof Element && !!target.closest('.artboard-viewport')
    if (e.key === 'Tab' && !mod && !e.altKey && inViewport) {
      const els = editor.page.elements.filter((el) => !el.hidden)
      const at = els.findIndex((el) => el.id === editor.selection.at(-1))
      const n = els.length
      const next = at < 0 ? (e.shiftKey ? n - 1 : 0) : (at + (e.shiftKey ? n - 1 : 1)) % n
      if (!els[next]) return
      e.preventDefault()
      editor.select([els[next].id])
      return
    }

    // ── V, the select tool (Figma, Canva): puts an armed tool down; with none armed a
    // typed V still reaches a selected text box below
    if (!mod && !e.altKey && key === 'v' && (ui.pen || ui.drawShape || ui.painter)) {
      e.preventDefault()
      ui.painter = null
      ui.putToolsDown()
      return
    }

    // ── Enter or F2 on a shape types in it (PowerPoint): its text, else a new one grouped
    // with it (docs/spec/editors/design-editing.md, Typing in a shape)
    if (
      onCanvas &&
      !mod &&
      !e.altKey &&
      !e.shiftKey &&
      (e.key === 'Enter' || e.key === 'F2') &&
      editor.selection.length === 1 &&
      typeInShape(editor.selection[0]!)
    ) {
      e.preventDefault()
      return
    }

    // ── Figma: Enter selects a group's first child, Shift+Enter the selection's group
    if (e.key === 'Enter' && !mod && !e.altKey && editor.selection.length) {
      const into = e.shiftKey ? null : firstChild(editor.page, editor.selection)
      const up = e.shiftKey ? escapeTarget(editor.page, editor.selection) : []
      if (into || up.length) {
        e.preventDefault()
        editor.select(into ? [into] : up)
        return
      }
    }

    // ── a selected text box or table, as PowerPoint: Enter or F2 edits it, and typing
    // replaces a text box's text
    const only = editor.selection.length === 1 ? editor.selectedElements[0] : undefined
    // a calculated result's text is its formula's value, never typed
    const editable = only?.type === 'text' && !only.field && !only.calc
    // letters, Enter and F2 below act from the canvas only: never from the outline view,
    // the notes, the rail or a panel's button
    if (!onCanvas) return
    if (only && !only.locked && (editable || only.type === 'table')) {
      const target =
        only.type === 'text'
          ? only.id
          : cellId(
              only.id,
              editor.tableCell?.tableId === only.id ? editor.tableCell.row : 0,
              editor.tableCell?.tableId === only.id ? editor.tableCell.col : 0,
            )
      if (!mod && !e.altKey && (e.key === 'Enter' || e.key === 'F2')) {
        e.preventDefault()
        editor.startTextEdit(target)
        return
      }
      if (only.type === 'text' && !mod && !e.altKey && e.key.length === 1) {
        e.preventDefault()
        const typed = e.key
        editor.startTextEdit(target)
        // the edit box selects all its text as it opens: the key replaces it
        void tick().then(() => document.execCommand('insertText', false, typed))
        return
      }
    }

    // ── quick insert (Canva muscle memory): lands on the visible part of the
    // page, cascades instead of stacking, text opens ready to type
    if (!mod && !e.altKey) {
      const k = designScale()
      if (key === 't') {
        e.preventDefault()
        const fontSize = textSize(48, 96)
        insertElements(
          [
            createText({
              text: t('Add your text'),
              fontSize,
              width: textBoxWidth(640),
              height: Math.round(fontSize * 1.25),
            }),
          ],
          { edit: true },
        )
      } else if (key === 'r' || key === 'c') {
        const size = Math.round(Math.min(280 * k, editor.doc.width * 0.4, editor.doc.height * 0.4))
        insertElements([
          createShape({ shapeId: key === 'r' ? 'rect' : 'circle', width: size, height: size }),
        ])
      } else if (key === 'l') {
        const width = Math.round(Math.min(360 * k, editor.doc.width * 0.5))
        insertElements([createLine({ width, strokeWidth: Math.max(2, Math.round(3 * k)) })])
      }
    }
  }

  const onKeyUp = (e: KeyboardEvent) => {
    if (ARROWS.includes(e.key) && nudging) {
      nudging = false
      editor.endGesture()
    }
  }

  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('keyup', onKeyUp)
  return () => {
    window.removeEventListener('keydown', onKeyDown)
    window.removeEventListener('keyup', onKeyUp)
  }
}
