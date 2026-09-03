import { CanvasStage } from './components/CanvasStage'
import { MenuBar } from './components/MenuBar'
import { SidePanel } from './components/SidePanel'
import { TimelineDock } from './components/TimelineDock'
import { Toolbar } from './components/Toolbar'
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts'

function App() {
  useKeyboardShortcuts()

  return (
    <div className="app-shell">
      <MenuBar />
      <Toolbar />
      <CanvasStage />
      <SidePanel />
      <TimelineDock />
    </div>
  )
}

export default App
