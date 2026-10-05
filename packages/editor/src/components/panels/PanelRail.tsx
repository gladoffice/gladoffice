import { useEffect, useRef } from 'react'
import { ImageUp, Layers, LayoutTemplate, Shapes, Sparkles, Type, X } from 'lucide-react'
import { useEditor, type PanelId } from '../../store/editorStore'
import { useT } from '../../i18n'
import { TemplatesPanel } from './TemplatesPanel'
import { ElementsPanel } from './ElementsPanel'
import { TextPanel } from './TextPanel'
import { UploadsPanel } from './UploadsPanel'
import { LayersPanel } from './LayersPanel'
import { AnimatePanel } from './AnimatePanel'

/** Left edge: icon rail + the active panel drawer next to it (phones: bottom tabs + sheet). */

const TABS: { id: PanelId; label: string; Icon: typeof Shapes }[] = [
  { id: 'templates', label: 'Templates', Icon: LayoutTemplate },
  { id: 'elements', label: 'Elements', Icon: Shapes },
  { id: 'text', label: 'Text', Icon: Type },
  { id: 'uploads', label: 'Uploads', Icon: ImageUp },
  { id: 'animate', label: 'Animate', Icon: Sparkles },
  { id: 'layers', label: 'Layers', Icon: Layers },
]

function PanelContent({ id }: { id: PanelId }) {
  return (
    <>
      {id === 'templates' && <TemplatesPanel />}
      {id === 'elements' && <ElementsPanel />}
      {id === 'text' && <TextPanel />}
      {id === 'uploads' && <UploadsPanel />}
      {id === 'animate' && <AnimatePanel />}
      {id === 'layers' && <LayersPanel />}
    </>
  )
}

function PanelHeader({ id }: { id: PanelId }) {
  const t = useT()
  const setActivePanel = useEditor((s) => s.setActivePanel)
  const label = TABS.find((tab) => tab.id === id)?.label ?? id
  return (
    <div className="flex items-center justify-between p-3 pb-2">
      <h2 className="text-sm font-bold text-ink-900">{t(label)}</h2>
      <button
        type="button"
        title={t('Close panel')}
        aria-label={t('Close panel')}
        onClick={() => setActivePanel(null)}
        className="flex h-6 w-6 items-center justify-center rounded-md text-ink-400 transition-colors hover:bg-ink-100 hover:text-ink-700"
      >
        <X size={14} />
      </button>
    </div>
  )
}

export function PanelRail() {
  const t = useT()
  const activePanel = useEditor((s) => s.activePanel)
  const setActivePanel = useEditor((s) => s.setActivePanel)

  return (
    <div className="flex h-full min-h-0 shrink-0">
      <div className="flex w-[68px] flex-col items-center gap-1 border-r border-ink-100 bg-white py-2">
        {TABS.map(({ id, label, Icon }) => {
          const active = activePanel === id
          return (
            <button
              key={id}
              type="button"
              title={t(label)}
              aria-pressed={active}
              onClick={() => setActivePanel(active ? null : id)}
              className={`flex w-14 flex-col items-center gap-1 rounded-xl py-2 text-[10px] font-semibold transition-colors ${
                active ? 'bg-brand-50 text-brand-600' : 'text-ink-500 hover:bg-ink-50'
              }`}
            >
              <Icon size={16} />
              {t(label)}
            </button>
          )
        })}
      </div>

      {activePanel && (
        <div className="flex w-[300px] min-h-0 flex-col border-r border-ink-100 bg-white">
          <PanelHeader id={activePanel} />
          <div className="oab-scroll min-h-0 flex-1 overflow-y-auto">
            <PanelContent id={activePanel} />
          </div>
        </div>
      )}
    </div>
  )
}

/** Phones: the active panel as a bottom sheet over the canvas. */
export function PanelSheet() {
  const activePanel = useEditor((s) => s.activePanel)
  const setActivePanel = useEditor((s) => s.setActivePanel)
  // a real edit (not derived syncs like text auto-height) bumps updatedAt
  const version = useEditor((s) => `${s.doc.id}:${s.doc.updatedAt}:${s.pageIndex}`)
  const lastVersion = useRef(version)

  // anything the sheet added or applied is shown right away: close on change
  useEffect(() => {
    if (lastVersion.current !== version && activePanel && activePanel !== 'layers')
      setActivePanel(null)
    lastVersion.current = version
  }, [version])

  if (!activePanel) return null
  return (
    <>
      <div
        className="absolute inset-0 z-30 bg-ink-950/20"
        onPointerDown={() => setActivePanel(null)}
        aria-hidden
      />
      <div className="oab-sheet absolute inset-x-0 bottom-0 z-40 flex max-h-[62%] min-h-[45%] flex-col rounded-t-2xl bg-white shadow-[0_-12px_40px_-12px_rgba(31,35,45,0.35)]">
        <div className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-full bg-ink-200" aria-hidden />
        <PanelHeader id={activePanel} />
        <div className="oab-scroll min-h-0 flex-1 overflow-y-auto">
          <PanelContent id={activePanel} />
        </div>
      </div>
    </>
  )
}

/** Phones: panel switcher along the bottom edge. */
export function PanelTabs() {
  const t = useT()
  const activePanel = useEditor((s) => s.activePanel)
  const setActivePanel = useEditor((s) => s.setActivePanel)
  return (
    <nav className="flex shrink-0 items-stretch justify-around border-t border-ink-100 bg-white pb-[env(safe-area-inset-bottom)]">
      {TABS.map(({ id, label, Icon }) => {
        const active = activePanel === id
        return (
          <button
            key={id}
            type="button"
            aria-pressed={active}
            onClick={() => setActivePanel(active ? null : id)}
            className={`flex flex-1 flex-col items-center gap-0.5 py-2 text-[10px] font-semibold ${
              active ? 'text-brand-600' : 'text-ink-500'
            }`}
          >
            <Icon size={18} />
            {t(label)}
          </button>
        )
      })}
    </nav>
  )
}
