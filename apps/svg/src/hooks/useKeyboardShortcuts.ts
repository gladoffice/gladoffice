import { useEffect } from 'react'
import { useDocumentStore } from '../store/document'
import {
  convertSelectionToPath,
  copySelection,
  deleteSelection,
  duplicateSelection,
  groupSelection,
  pasteClipboard,
  ungroupSelection,
} from '../store/editor-actions'
import { toggleMode, useModeStore } from '../store/mode'
import { useNodeEditStore } from '../store/node-edit'
import { useSelectionStore } from '../store/selection'
import { usePlaybackStore } from '../store/playback'
import { useToolStore } from '../store/tool'
import { saveProject, saveProjectAs } from '../utils/file-operations'
import { handleNodeEditKeyDown } from './useNodeEditing'

function isEditableTarget(target: EventTarget | null): boolean {
  return target instanceof HTMLInputElement
    || target instanceof HTMLTextAreaElement
    || target instanceof HTMLSelectElement
    || (target instanceof HTMLElement && target.isContentEditable)
}

function isAnimationSurface(target: EventTarget | null): boolean {
  return target instanceof Element && Boolean(target.closest('.canvas-viewport, .timeline-dock'))
}

export function useKeyboardShortcuts(): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
        event.preventDefault()
        if (event.shiftKey) useDocumentStore.getState().redo()
        else useDocumentStore.getState().undo()
        return
      }
      // Saving stays available while a text field has focus, like every editor.
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault()
        if (event.shiftKey) void saveProjectAs()
        else void saveProject()
        return
      }
      if (isEditableTarget(event.target)) return

      if (event.key === 'Escape') {
        // The Node tool owns Escape: it drops the anchor selection first and
        // only leaves the tool once there is nothing left to deselect.
        if (useToolStore.getState().active === 'node') {
          if (useNodeEditStore.getState().selected.length > 0) useNodeEditStore.getState().clear()
          else useToolStore.getState().setTool('select')
          return
        }
        useSelectionStore.getState().clear()
        return
      }

      // The Node tool edits anchors with Delete, the arrows and Ctrl/Cmd+A.
      if (handleNodeEditKeyDown(event)) return

      const designMode = useModeStore.getState().mode === 'design'
      if (event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey && event.key.toLowerCase() === 'a') {
        event.preventDefault()
        toggleMode()
        return
      }

      // Design mode has no timeline, so the transport keys stay inert there.
      if (!designMode && isAnimationSurface(event.target)) {
        const project = useDocumentStore.getState().project
        const playback = usePlaybackStore.getState()
        if (event.code === 'Space') {
          event.preventDefault()
          if (playback.playing) playback.pause()
          else {
            if (playback.currentTime >= project.duration) playback.seek(0)
            playback.play()
          }
          return
        }
        if (event.key === ',' || event.key === '.') {
          event.preventDefault()
          const direction = event.key === ',' ? -1 : 1
          playback.seek(Math.min(
            project.duration,
            Math.max(0, playback.currentTime + direction * (1000 / Math.max(1, project.fps))),
          ))
          return
        }
        if (event.key === 'Home' || event.key === 'End') {
          event.preventDefault()
          playback.seek(event.key === 'Home' ? 0 : project.duration)
          return
        }
      }

      const modifier = event.ctrlKey || event.metaKey
      if (modifier && event.shiftKey && event.key.toLowerCase() === 'c') {
        event.preventDefault()
        convertSelectionToPath()
        return
      }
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
        v: 'select', n: 'node', r: 'rect', e: 'ellipse', l: 'line',
        g: 'polygon', p: 'pen', t: 'text', h: 'hand',
      } as const
      const tool = shortcuts[toolKey as keyof typeof shortcuts]
      if (tool && !modifier && !event.altKey) useToolStore.getState().setTool(tool)
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])
}
