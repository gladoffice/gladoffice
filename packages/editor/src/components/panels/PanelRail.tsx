import { ImageUp, Layers, LayoutTemplate, Shapes, Type, X } from 'lucide-react'
import { useEditor, type PanelId } from '../../store/editorStore'
import { useT } from '../../i18n'
import { TemplatesPanel } from './TemplatesPanel'
import { ElementsPanel } from './ElementsPanel'
import { TextPanel } from './TextPanel'
import { UploadsPanel } from './UploadsPanel'
import { LayersPanel } from './LayersPanel'

/** Left edge: icon rail + the active panel drawer next to it. */

const TABS: { id: PanelId; label: string; Icon: typeof Shapes }[] = [
  { id: 'templates', label: 'Templates', Icon: LayoutTemplate },
  { id: 'elements', label: 'Elements', Icon: Shapes },
  { id: 'text', label: 'Text', Icon: Type },
  { id: 'uploads', label: 'Uploads', Icon: ImageUp },
  { id: 'layers', label: 'Layers', Icon: Layers },
]

const TITLES: Record<PanelId, string> = {
  templates: 'Templates',
  elements: 'Elements',
  text: 'Text',
  uploads: 'Uploads',
  layers: 'Layers',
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
          <div className="flex items-center justify-between p-3 pb-2">
            <h2 className="text-sm font-bold text-ink-900">{t(TITLES[activePanel])}</h2>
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
          <div className="oab-scroll min-h-0 flex-1 overflow-y-auto">
            {activePanel === 'templates' && <TemplatesPanel />}
            {activePanel === 'elements' && <ElementsPanel />}
            {activePanel === 'text' && <TextPanel />}
            {activePanel === 'uploads' && <UploadsPanel />}
            {activePanel === 'layers' && <LayersPanel />}
          </div>
        </div>
      )}
    </div>
  )
}
