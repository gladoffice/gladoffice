import type { ToolName } from '../../store/tool'
import { useToolStore } from '../../store/tool'

const tools = [
  { name: 'select', label: 'Select', glyph: '↖', shortcut: 'V' },
  { name: 'rect', label: 'Rectangle', glyph: '□', shortcut: 'R' },
  { name: 'ellipse', label: 'Ellipse', glyph: '○', shortcut: 'E' },
  { name: 'line', label: 'Line', glyph: '╱', shortcut: 'L' },
  { name: 'polygon', label: 'Polygon', glyph: '⬠', shortcut: '' },
  { name: 'pen', label: 'Pen', glyph: '⌁', shortcut: 'P' },
  { name: 'text', label: 'Text', glyph: 'T', shortcut: 'T' },
  { name: 'hand', label: 'Pan', glyph: '↔', shortcut: 'H' },
] satisfies Array<{ name: ToolName; label: string; glyph: string; shortcut: string }>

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
          title={`${tool.label}${tool.shortcut ? ` (${tool.shortcut})` : ''}`}
          onClick={() => setTool(tool.name)}
          key={tool.label}
        >
          <span aria-hidden="true">{tool.glyph}</span>
        </button>
      ))}
    </aside>
  )
}
