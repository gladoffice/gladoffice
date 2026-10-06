import { useEffect, useRef } from 'react'
import './i18n/dicts'
import type { ArtboardDocument } from './types'
import { useEditor } from './store/editorStore'
import { createAutosave, type Autosave } from './store/autosave'
import { EditorShell } from './components/EditorShell'
import { EditorConfigContext, type EditorConfig } from './components/config'

export interface ArtboardProps {
  /** document to edit; the editor takes a copy into its store */
  document: ArtboardDocument
  /** host integration: templates, save, navigation */
  config?: EditorConfig
  /** autosave debounce in ms; 0 disables autosave (default 1500) */
  autosaveMs?: number
}

/**
 * The Artboard editor as an embeddable React component.
 *
 * ```tsx
 * import { Artboard, createDocument } from '@artboard/editor'
 * import '@artboard/editor/styles.css'
 *
 * <Artboard document={createDocument({ width: 1080, height: 1080 })} />
 * ```
 */
export function Artboard({ document: doc, config = {}, autosaveMs = 1500 }: ArtboardProps) {
  const loadDoc = useEditor((s) => s.loadDoc)
  const autosave = useRef<Autosave | null>(null)

  // autosave coordinator: debounced saves that never drop the last edit.
  // dispose() (unmount) + visibilitychange/pagehide both flush a pending save.
  useEffect(() => {
    if (!autosaveMs || !config.onSave) return
    const a = createAutosave(useEditor, config.onSave, autosaveMs)
    autosave.current = a
    const flushOnHide = () => {
      if (window.document.visibilityState === 'hidden') a.flush()
    }
    window.document.addEventListener('visibilitychange', flushOnHide)
    window.addEventListener('pagehide', a.flush)
    return () => {
      window.document.removeEventListener('visibilitychange', flushOnHide)
      window.removeEventListener('pagehide', a.flush)
      a.dispose()
      autosave.current = null
    }
  }, [autosaveMs, config])

  // switching documents: flush the outgoing doc's pending save before loading
  // the new one (its debounce timer would otherwise be abandoned)
  useEffect(() => {
    if (useEditor.getState().doc.id !== doc.id) {
      autosave.current?.flush()
      loadDoc(doc)
    }
  }, [doc.id])

  // load immediately on first render (before paint) so the shell never sees a stale doc
  if (useEditor.getState().doc.id !== doc.id) loadDoc(doc)

  return (
    <EditorConfigContext.Provider value={config}>
      <EditorShell />
    </EditorConfigContext.Provider>
  )
}
