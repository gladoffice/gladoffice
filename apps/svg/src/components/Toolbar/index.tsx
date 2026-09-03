import type { ToolName } from '../../store/tool'
import { useToolStore } from '../../store/tool'

const tools = [
  { name: 'select', label: 'Select', glyph: '↖', enabled: true },
  { name: 'rect', label: 'Rectangle', glyph: '□', enabled: false },
  { name: 'ellipse', label: 'Ellipse', glyph: '○', enabled: false },
  { name: 'line', label: 'Line', glyph: '╱', enabled: false },
  { name: 'polygon', label: 'Polygon', glyph: '⬠', enabled: false },
  { name: 'pen', label: 'Pen', glyph: '⌁', enabled: false },
  { name: 'text', label: 'Text', glyph: 'T', enabled: false },
  { name: 'hand', label: 'Pan', glyph: '↔', enabled: true },
] satisfies Array<{ name: ToolName; label: string; glyph: string; enabled: boolean }>

export function Toolbar() {
  const active = useToolStore((state) => state.active)
  const setTool = useToolStore((state) => state.setTool)

  return (
    <aside className="toolbar" aria-label="Drawing tools">
      {tools.map((tool) => (
        <button
          className={`tool-button${active === tool.name ? ' is-active' : ''}`}
          type="button"
          aria-label={tool.label}
          title={tool.enabled ? tool.label : `${tool.label} (coming next)`}
          disabled={!tool.enabled}
          onClick={() => setTool(tool.name)}
          key={tool.label}
        >
          <span aria-hidden="true">{tool.glyph}</span>
        </button>
      ))}
    </aside>
  )
}
