import { useEffect, useSyncExternalStore } from 'react'
import { CanvasStage } from './components/CanvasStage'
import { MenuBar } from './components/MenuBar'
import { PanelErrorBoundary } from './components/PanelErrorBoundary'
import { SidePanel } from './components/SidePanel'
import { TimelineDock } from './components/TimelineDock'
import { Toasts } from './components/Toasts'
import { Toolbar } from './components/Toolbar'
import { UnsavedChangesDialog } from './components/UnsavedChangesDialog'
import { useAutosave } from './hooks/useAutosave'
import { useCloseGuard } from './hooks/useCloseGuard'
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts'
import { usePlayback } from './hooks/usePlayback'
import { useWindowTitle } from './hooks/useWindowTitle'
import { getLocale, subscribeLocale, t } from './i18n'
import { useDocumentStore } from './store/document'
import { useModeStore } from './store/mode'

function App() {
  const locale = useSyncExternalStore(subscribeLocale, getLocale, getLocale)
  const documentName = useDocumentStore((state) => state.project.name)
  const mode = useModeStore((state) => state.mode)
  useKeyboardShortcuts()
  usePlayback()
  useWindowTitle()
  const autosave = useAutosave()
  const closeGuard = useCloseGuard()

  useEffect(() => {
    document.documentElement.lang = locale
  }, [locale])

  return (
    <div className={`app-shell${mode === 'design' ? ' is-design-mode' : ''}`}>
      <MenuBar />
      <Toolbar />
      <PanelErrorBoundary panelKey="panel.canvas" fallbackClassName="canvas-stage">
        <CanvasStage />
      </PanelErrorBoundary>
      <PanelErrorBoundary panelKey="panel.inspector" fallbackClassName="side-panel">
        <SidePanel />
      </PanelErrorBoundary>
      {mode === 'animate' && (
        <PanelErrorBoundary panelKey="panel.timeline" fallbackClassName="timeline-dock">
          <TimelineDock />
        </PanelErrorBoundary>
      )}
      {autosave.restoreAvailable && (
        <aside className="autosave-restore" role="status">
          <span><strong>{t('autosave.found')}</strong> {t('autosave.restoreQuestion')}</span>
          <button type="button" className="is-primary" onClick={autosave.restore}>{t('autosave.restore')}</button>
          <button type="button" className="is-danger" onClick={autosave.discard}>{t('autosave.discard')}</button>
        </aside>
      )}
      {closeGuard.prompting && (
        <UnsavedChangesDialog
          documentName={documentName}
          onSave={closeGuard.save}
          onDiscard={closeGuard.discard}
          onCancel={closeGuard.cancel}
        />
      )}
      <Toasts />
    </div>
  )
}

export default App
