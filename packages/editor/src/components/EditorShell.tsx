import React, { useEffect } from 'react'
import { useEditor } from '../store/editorStore'
import { useKeyboardShortcuts } from '../hooks/useKeyboardShortcuts'
import { ensureDocumentFonts } from '../fonts/loader'
import { fontAvailability } from '../fonts/catalog'
import { TopBar } from './toolbar/TopBar'
import { ContextToolbar } from './toolbar/ContextToolbar'
import { PanelRail } from './panels/PanelRail'
import { PagesBar } from './panels/PagesBar'
import { StatusBar } from './panels/StatusBar'
import { CanvasViewport } from './canvas/CanvasViewport'
import { ToastHost } from './ui'

/** Full editor layout. Expects a document already loaded into the store. */
export function EditorShell() {
  useKeyboardShortcuts()
  const docId = useEditor((s) => s.doc.id)

  // request every font the document references as soon as it opens
  useEffect(() => {
    ensureDocumentFonts(useEditor.getState().doc, fontAvailability)
  }, [docId])

  return (
    <div className="flex h-full min-h-0 flex-col bg-ink-50 text-ink-900">
      <TopBar />
      <ContextToolbar />
      <div className="flex min-h-0 flex-1">
        <PanelRail />
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="min-h-0 flex-1">
            <CanvasViewport />
          </div>
          <PagesBar />
          <StatusBar />
        </div>
      </div>
      <ToastHost />
    </div>
  )
}
