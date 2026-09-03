import { useEffect, useSyncExternalStore } from 'react'
import { CanvasStage } from './components/CanvasStage'
import { MenuBar } from './components/MenuBar'
import { PanelErrorBoundary } from './components/PanelErrorBoundary'
import { SidePanel } from './components/SidePanel'
import { TimelineDock } from './components/TimelineDock'
import { Toasts } from './components/Toasts'
import { Toolbar } from './components/Toolbar'
import { useAutosave } from './hooks/useAutosave'
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts'
import { usePlayback } from './hooks/usePlayback'
import { getLocale, subscribeLocale, t } from './i18n'

function App() {
  const locale = useSyncExternalStore(subscribeLocale, getLocale, getLocale)
  useKeyboardShortcuts()
  usePlayback()
  const autosave = useAutosave()

  useEffect(() => {
    document.documentElement.lang = locale
  }, [locale])

  return (
    <div className="app-shell">
      <MenuBar />
      <Toolbar />
      <PanelErrorBoundary panelKey="panel.canvas" fallbackClassName="canvas-stage">
        <CanvasStage />
      </PanelErrorBoundary>
      <PanelErrorBoundary panelKey="panel.inspector" fallbackClassName="side-panel">
        <SidePanel />
      </PanelErrorBoundary>
      <PanelErrorBoundary panelKey="panel.timeline" fallbackClassName="timeline-dock">
        <TimelineDock />
      </PanelErrorBoundary>
      {autosave.restoreAvailable && (
        <aside className="autosave-restore" role="status">
          <span><strong>{t('autosave.found')}</strong> {t('autosave.restoreQuestion')}</span>
          <button type="button" className="is-primary" onClick={autosave.restore}>{t('autosave.restore')}</button>
          <button type="button" className="is-danger" onClick={autosave.discard}>{t('autosave.discard')}</button>
        </aside>
      )}
      <Toasts />
    </div>
  )
}

export default App
