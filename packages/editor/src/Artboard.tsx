import React, { useEffect } from 'react'
import './i18n/dicts'
import type { ArtboardDocument } from './types'
import { useEditor } from './store/editorStore'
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
 * import { Artboard, createDocument } from 'artboard'
 * import 'artboard/styles.css'
 *
 * <Artboard document={createDocument({ width: 1080, height: 1080 })} />
 * ```
 */
export function Artboard({ document: doc, config = {}, autosaveMs = 1500 }: ArtboardProps) {
  const loadDoc = useEditor((s) => s.loadDoc)

  useEffect(() => {
    // only reload when a different document is handed in
    if (useEditor.getState().doc.id !== doc.id) loadDoc(doc)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc.id])

  // load immediately on first render (before paint) so the shell never sees a stale doc
  if (useEditor.getState().doc.id !== doc.id) loadDoc(doc)

  // autosave: debounced on dirty
  useEffect(() => {
    if (!autosaveMs || !config.onSave) return
    let timer: ReturnType<typeof setTimeout> | null = null
    const unsub = useEditor.subscribe((s, prev) => {
      if (!s.dirty || s.doc === prev.doc) return
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => {
        const state = useEditor.getState()
        if (state.dirty) {
          void config.onSave!(state.doc)
          state.markSaved()
        }
      }, autosaveMs)
    })
    return () => {
      unsub()
      if (timer) clearTimeout(timer)
    }
  }, [autosaveMs, config])

  return (
    <EditorConfigContext.Provider value={config}>
      <EditorShell />
    </EditorConfigContext.Provider>
  )
}
