import type { ToolName } from '../../store/tool'
import { useToolStore } from '../../store/tool'
import { Icon } from '../Icons'
import type { IconName } from '../Icons'
import { t } from '../../i18n'

const tools = [
  { name: 'select', labelKey: 'tool.select', icon: 'select', shortcutKey: 'shortcuts.keys.select' },
  { name: 'node', labelKey: 'tool.node', icon: 'node', shortcutKey: 'shortcuts.keys.node' },
  { name: 'rect', labelKey: 'tool.rectangle', icon: 'rect', shortcutKey: 'shortcuts.keys.rectangle' },
  { name: 'ellipse', labelKey: 'tool.ellipse', icon: 'ellipse', shortcutKey: 'shortcuts.keys.ellipse' },
  { name: 'line', labelKey: 'tool.line', icon: 'line', shortcutKey: 'shortcuts.keys.line' },
  { name: 'polygon', labelKey: 'tool.polygon', icon: 'polygon', shortcutKey: 'shortcuts.keys.polygon' },
  { name: 'pen', labelKey: 'tool.pen', icon: 'pen', shortcutKey: 'shortcuts.keys.pen' },
  { name: 'text', labelKey: 'tool.text', icon: 'text', shortcutKey: 'shortcuts.keys.text' },
  { name: 'hand', labelKey: 'tool.pan', icon: 'hand', shortcutKey: 'shortcuts.keys.hand' },
] satisfies Array<{ name: ToolName; labelKey: string; icon: IconName; shortcutKey: string }>

export function Toolbar() {
  const active = useToolStore((state) => state.active)
  const setTool = useToolStore((state) => state.setTool)

  return (
    <aside className="toolbar" aria-label={t('toolbar.label')}>
      {tools.map((tool, index) => (
        <div className={index === tools.length - 1 ? 'tool-separator-wrap' : undefined} key={tool.name}>
          <button
            className={`tool-button${active === tool.name ? ' is-active' : ''}`}
            type="button"
            aria-label={t(tool.labelKey)}
            title={t('tool.tooltip', { tool: t(tool.labelKey), shortcut: t(tool.shortcutKey) })}
            onClick={() => setTool(tool.name)}
          >
            <Icon name={tool.icon} />
            <span className="tool-shortcut" aria-hidden="true">{t(tool.shortcutKey)}</span>
          </button>
        </div>
      ))}
    </aside>
  )
}
