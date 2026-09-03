import { CanvasStage } from './components/CanvasStage'
import { MenuBar } from './components/MenuBar'
import { SidePanel } from './components/SidePanel'
import { TimelineDock } from './components/TimelineDock'
import { Toasts } from './components/Toasts'
import { Toolbar } from './components/Toolbar'
import { useAutosave } from './hooks/useAutosave'
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts'
import { usePlayback } from './hooks/usePlayback'

function App() {
  useKeyboardShortcuts()
  usePlayback()
  const autosave = useAutosave()

  return (
    <div className="app-shell">
      <MenuBar />
      <Toolbar />
      <CanvasStage />
      <SidePanel />
      <TimelineDock />
      {autosave.restoreAvailable && (
        <aside className="autosave-restore" role="status">
          <span><strong>Unsaved work found.</strong> Restore the last autosave?</span>
          <button type="button" className="is-primary" onClick={autosave.restore}>Restore</button>
          <button type="button" className="is-danger" onClick={autosave.discard}>Discard</button>
        </aside>
      )}
      <Toasts />
    </div>
  )
}

export default App
