import { useEffect } from 'react'
import { useDocumentStore } from '../store/document'
import {
  copySelection,
  deleteSelection,
  duplicateSelection,
  groupSelection,
  pasteClipboard,
  ungroupSelection,
} from '../store/editor-actions'
import { useSelectionStore } from '../store/selection'
import { useToolStore } from '../store/tool'

function isEditableTarget(target: EventTarget | null): boolean {
  return target instanceof HTMLInputElement
    || target instanceof HTMLTextAreaElement
    || target instanceof HTMLSelectElement
    || (target instanceof HTMLElement && target.isContentEditable)
}

export function useKeyboardShortcuts(): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        useSelectionStore.getState().clear()
        return
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
        event.preventDefault()
        if (event.shiftKey) useDocumentStore.getState().redo()
        else useDocumentStore.getState().undo()
        return
      }
      if (isEditableTarget(event.target)) return

      const modifier = event.ctrlKey || event.metaKey
      if (modifier && event.key.toLowerCase() === 'c') {
        event.preventDefault()
        copySelection()
        return
      }
      if (modifier && event.key.toLowerCase() === 'v') {
        event.preventDefault()
        pasteClipboard()
        return
      }
      if (modifier && event.key.toLowerCase() === 'd') {
        event.preventDefault()
        duplicateSelection()
        return
      }
      if (modifier && event.key.toLowerCase() === 'g') {
        event.preventDefault()
        if (event.shiftKey) ungroupSelection()
        else groupSelection()
        return
      }
      if (event.key === 'Delete' || event.key === 'Backspace') {
        event.preventDefault()
        deleteSelection()
        return
      }

      const toolKey = event.key.toLowerCase()
      const shortcuts = {
        v: 'select', r: 'rect', e: 'ellipse', l: 'line',
        p: 'pen', t: 'text', h: 'hand',
      } as const
      const tool = shortcuts[toolKey as keyof typeof shortcuts]
      if (tool && !modifier && !event.altKey) useToolStore.getState().setTool(tool)
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])
}
