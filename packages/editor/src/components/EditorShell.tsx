import { useEffect } from 'react'
import { useEditor } from '../store/editorStore'
import { useKeyboardShortcuts } from '../hooks/useKeyboardShortcuts'
import { useNarrow } from '../hooks/useNarrow'
import { ensureDocumentFonts } from '../fonts/loader'
import { fontAvailability } from '../fonts/catalog'
import { TopBar } from './toolbar/TopBar'
import { ContextToolbar } from './toolbar/ContextToolbar'
import { PanelRail, PanelSheet, PanelTabs } from './panels/PanelRail'
import { PagesBar } from './panels/PagesBar'
import { StatusBar } from './panels/StatusBar'
import { CanvasViewport } from './canvas/CanvasViewport'
import { OverlayHost } from './overlays'
import { ExportDialog } from './dialogs/ExportDialog'
import { ResizeDialog } from './dialogs/ResizeDialog'
import { CommandPalette, ShortcutsDialog } from './dialogs/CommandPalette'
import { PresentMode } from './dialogs/PresentMode'
import { BulkCreateDialog } from './dialogs/BulkCreateDialog'
import { useUi } from './uiState'

/** Full editor layout. Expects a document already loaded into the store. */
export function EditorShell() {
  useKeyboardShortcuts()
  const docId = useEditor((s) => s.doc.id)
  const narrow = useNarrow()
  const pagesCollapsed = useUi((s) => s.pagesCollapsed)

  // request every font the document references as soon as it opens
  useEffect(() => {
    ensureDocumentFonts(useEditor.getState().doc, fontAvailability)
  }, [docId])

  // phones open on the design, not on a sheet covering it
  useEffect(() => {
    if (narrow) useEditor.getState().setActivePanel(null)
  }, [narrow])

  return (
    <div className="oab-root flex h-full min-h-0 flex-col bg-ink-50 text-ink-900">
      <TopBar />
      <ContextToolbar />
      <div className="relative flex min-h-0 flex-1">
        {!narrow && <PanelRail />}
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="min-h-0 flex-1">
            <CanvasViewport />
          </div>
          {!pagesCollapsed && <PagesBar />}
          <StatusBar />
        </div>
        {narrow && <PanelSheet />}
      </div>
      {narrow && <PanelTabs />}

      <ExportDialog />
      <ResizeDialog />
      <BulkCreateDialog />
      <CommandPalette />
      <ShortcutsDialog />
      <PresentMode />
      <OverlayHost />
    </div>
  )
}
