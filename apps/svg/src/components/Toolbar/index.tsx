const tools = [
  { label: 'Select', glyph: '↖' },
  { label: 'Rectangle', glyph: '□' },
  { label: 'Ellipse', glyph: '○' },
  { label: 'Line', glyph: '╱' },
  { label: 'Pen', glyph: '⌁' },
  { label: 'Text', glyph: 'T' },
  { label: 'Pan', glyph: '↔' },
]

export function Toolbar() {
  return (
    <aside className="toolbar" aria-label="Drawing tools">
      {tools.map((tool, index) => (
        <button
          className={`tool-button${index === 0 ? ' is-active' : ''}`}
          type="button"
          aria-label={tool.label}
          title={tool.label}
          key={tool.label}
        >
          <span aria-hidden="true">{tool.glyph}</span>
        </button>
      ))}
    </aside>
  )
}

