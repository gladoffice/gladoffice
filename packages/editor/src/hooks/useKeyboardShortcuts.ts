import { useEffect, useRef } from 'react'
import { useEditor } from '../store/editorStore'
import { createLine, createShape, createText } from '../utils/factory'
import { useEditorConfig } from '../components/config'
import { toast } from '../components/ui'
import {
  copyStyleAction,
  deleteWithUndo,
  designScale,
  insertElements,
  pasteStyleAction,
} from '../components/actions'
import { useUi } from '../components/uiState'
import { tr } from '../i18n'

function isTypingTarget(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null
  if (!el) return false
  return (
    el.isContentEditable ||
    el.tagName === 'INPUT' ||
    el.tagName === 'TEXTAREA' ||
    el.tagName === 'SELECT'
  )
}

/** Full Canva-style keyboard map. Mount once in the editor shell. */
export function useKeyboardShortcuts() {
  const config = useEditorConfig()
  const nudging = useRef(false)

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const s = useEditor.getState()
      const mod = e.ctrlKey || e.metaKey

      const ui = useUi.getState()
      // the presenter and open dialogs own the keyboard
      if (ui.presenting || ui.dialog) return

      if (e.key === 'Escape') {
        if (s.editingTextId) s.stopTextEdit()
        else if (s.croppingId) s.stopCrop()
        else s.clearSelection()
        return
      }

      if (isTypingTarget(e.target)) return

      // ── palettes & modes
      if (mod && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        ui.openDialog('commands')
        return
      }
      if (!mod && (e.key === '?' || (e.shiftKey && e.key === '/'))) {
        e.preventDefault()
        ui.openDialog('shortcuts')
        return
      }
      if (mod && e.altKey && e.code === 'KeyP') {
        e.preventDefault()
        ui.setPresenting(true)
        return
      }

      // ── style painter (Ctrl+Alt+C / Ctrl+Alt+V)
      if (mod && e.altKey && e.code === 'KeyC') {
        e.preventDefault()
        copyStyleAction()
        return
      }
      if (mod && e.altKey && e.code === 'KeyV') {
        e.preventDefault()
        pasteStyleAction()
        return
      }

      // ── document
      if (mod && e.key.toLowerCase() === 's') {
        e.preventDefault()
        config.onSave?.(s.doc)
        s.markSaved()
        toast(tr('Saved'))
        return
      }

      // ── history
      if (mod && !e.shiftKey && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        s.undo()
        return
      }
      if (
        (mod && e.shiftKey && e.key.toLowerCase() === 'z') ||
        (mod && e.key.toLowerCase() === 'y')
      ) {
        e.preventDefault()
        s.redo()
        return
      }

      // ── clipboard & duplication
      if (mod && e.key.toLowerCase() === 'c') {
        s.copySelection()
        return
      }
      if (mod && e.key.toLowerCase() === 'x') {
        s.cutSelection()
        return
      }
      if (mod && e.key.toLowerCase() === 'd') {
        e.preventDefault()
        s.duplicateSelection()
        return
      }
      if (mod && e.key.toLowerCase() === 'a') {
        e.preventDefault()
        s.selectAll()
        return
      }

      // ── grouping
      if (mod && !e.shiftKey && e.key.toLowerCase() === 'g') {
        e.preventDefault()
        s.groupSelection()
        return
      }
      if (mod && e.shiftKey && e.key.toLowerCase() === 'g') {
        e.preventDefault()
        s.ungroupSelection()
        return
      }

      // ── z-order
      if (mod && (e.key === ']' || e.key === '}')) {
        e.preventDefault()
        s.reorderElements(s.selection, e.shiftKey ? 'front' : 'forward')
        return
      }
      if (mod && (e.key === '[' || e.key === '{')) {
        e.preventDefault()
        s.reorderElements(s.selection, e.shiftKey ? 'back' : 'backward')
        return
      }

      // ── zoom
      if (mod && (e.key === '=' || e.key === '+')) {
        e.preventDefault()
        s.requestZoom(1.25)
        return
      }
      if (mod && e.key === '-') {
        e.preventDefault()
        s.requestZoom(1 / 1.25)
        return
      }
      if (mod && e.key === '0') {
        e.preventDefault()
        s.requestFit()
        return
      }

      // ── delete
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (s.selection.length) {
          e.preventDefault()
          deleteWithUndo(s.selection)
        }
        return
      }

      // ── nudge (first press = one undo step until keyup)
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
        if (!s.selection.length) return
        e.preventDefault()
        const step = e.shiftKey ? 10 : 1
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0
        if (!nudging.current) {
          s.beginGesture()
          nudging.current = true
        }
        s.updateElements(
          s.selection,
          (el) => {
            el.x += dx
            el.y += dy
          },
          { transient: true },
        )
        return
      }

      // ── quick insert (Canva muscle memory): lands on the visible part of the
      // page, cascades instead of stacking, text opens ready to type
      if (!mod && !e.altKey) {
        const k = designScale()
        const key = e.key.toLowerCase()
        if (key === 't') {
          e.preventDefault()
          const fontSize = Math.round(48 * k)
          insertElements(
            [
              createText({
                text: tr('Add your text'),
                fontSize,
                width: Math.round(Math.min(s.doc.width * 0.7, 640 * k)),
                height: Math.round(fontSize * 1.25),
              }),
            ],
            { edit: true },
          )
        } else if (key === 'r' || key === 'c') {
          const size = Math.round(Math.min(280 * k, s.doc.width * 0.4, s.doc.height * 0.4))
          insertElements([
            createShape({ shapeId: key === 'r' ? 'rect' : 'circle', width: size, height: size }),
          ])
        } else if (key === 'l') {
          const width = Math.round(Math.min(360 * k, s.doc.width * 0.5))
          insertElements([createLine({ width, strokeWidth: Math.max(2, Math.round(3 * k)) })])
        }
      }
    }

    const onKeyUp = (e: KeyboardEvent) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key) && nudging.current) {
        nudging.current = false
        useEditor.getState().endGesture()
      }
    }

    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
    }
  }, [config])
}
