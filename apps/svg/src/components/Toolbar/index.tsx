import type { ToolName } from '../../store/tool'
import { useToolStore } from '../../store/tool'
import { Icon } from '../Icons'
import type { IconName } from '../Icons'

const tools = [
  { name: 'select', label: 'Select', icon: 'select', shortcut: 'V' },
  { name: 'rect', label: 'Rectangle', icon: 'rect', shortcut: 'R' },
  { name: 'ellipse', label: 'Ellipse', icon: 'ellipse', shortcut: 'E' },
  { name: 'line', label: 'Line', icon: 'line', shortcut: 'L' },
  { name: 'polygon', label: 'Polygon', icon: 'polygon', shortcut: 'G' },
  { name: 'pen', label: 'Pen', icon: 'pen', shortcut: 'P' },
  { name: 'text', label: 'Text', icon: 'text', shortcut: 'T' },
  { name: 'hand', label: 'Pan', icon: 'hand', shortcut: 'H' },
] satisfies Array<{ name: ToolName; label: string; icon: IconName; shortcut: string }>

export function Toolbar() {
  const active = useToolStore((state) => state.active)
  const setTool = useToolStore((state) => state.setTool)

  return (
    <aside className="toolbar" aria-label="Drawing tools">
      {tools.map((tool, index) => (
        <div className={index === tools.length - 1 ? 'tool-separator-wrap' : undefined} key={tool.label}>
          <button
            className={`tool-button${active === tool.name ? ' is-active' : ''}`}
            type="button"
            aria-label={tool.label}
            title={`${tool.label}${tool.shortcut ? ` (${tool.shortcut})` : ''}`}
            onClick={() => setTool(tool.name)}
          >
            <Icon name={tool.icon} />
            {tool.shortcut && <span className="tool-shortcut" aria-hidden="true">{tool.shortcut}</span>}
          </button>
        </div>
      ))}
    </aside>
  )
}
