import { useEffect, useRef } from 'react'
import { useEditor } from '../store/editorStore'
import { createLine, createShape, createText } from '../utils/factory'
import { useEditorConfig } from '../components/config'
import { toast } from '../components/ui'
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

      if (e.key === 'Escape') {
        if (s.editingTextId) s.stopTextEdit()
        else if (s.croppingId) s.stopCrop()
        else s.clearSelection()
        return
      }

      if (isTypingTarget(e.target)) return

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
          s.deleteElements(s.selection)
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

      // ── quick insert (Canva muscle memory)
      if (!mod && !e.altKey) {
        const d = s.doc
        const cx = d.width / 2
        const cy = d.height / 2
        const key = e.key.toLowerCase()
        if (key === 't') {
          const width = Math.min(480, d.width * 0.6)
          s.addElements([
            createText({
              text: 'Add your text',
              fontSize: 32,
              x: cx - width / 2,
              y: cy - 24,
              width,
            }),
          ])
        } else if (key === 'r') {
          const size = Math.min(280, d.width * 0.4)
          s.addElements([
            createShape({
              shapeId: 'rect',
              x: cx - size / 2,
              y: cy - size / 2,
              width: size,
              height: size,
            }),
          ])
        } else if (key === 'c') {
          const size = Math.min(280, d.width * 0.4)
          s.addElements([
            createShape({
              shapeId: 'circle',
              x: cx - size / 2,
              y: cy - size / 2,
              width: size,
              height: size,
            }),
          ])
        } else if (key === 'l') {
          const width = Math.min(360, d.width * 0.5)
          s.addElements([createLine({ x: cx - width / 2, y: cy, width })])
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
