import type { LineElement } from '../../types'
import { useEditor } from '../../store/editorStore'
import { useT } from '../../i18n'
import { SHAPES, SHAPE_GROUPS } from '../../data/shapes'
import { createLine, createShape } from '../../utils/factory'

/** Shape + line library. Click to insert, drag onto the canvas to place. */

const DRAG_MIME = 'application/x-artboard'

interface LinePreset {
  id: string
  name: string
  partial: Partial<LineElement>
}

const LINE_PRESETS: LinePreset[] = [
  { id: 'plain', name: 'Line', partial: {} },
  { id: 'arrow', name: 'Arrow', partial: { endCap: 'arrow' } },
  { id: 'arrow-both', name: 'Double-ended arrow', partial: { startCap: 'arrow', endCap: 'arrow' } },
  { id: 'dotted', name: 'Dotted line', partial: { strokeStyle: 'dotted' } },
]

function LinePreview({ preset }: { preset: LinePreset }) {
  const { startCap, endCap, strokeStyle } = preset.partial
  const x1 = startCap === 'arrow' ? 8 : 4
  const x2 = endCap === 'arrow' ? 24 : 28
  return (
    <svg viewBox="0 0 32 32" className="h-full w-full" preserveAspectRatio="xMidYMid meet">
      <line
        x1={x1}
        y1={16}
        x2={x2}
        y2={16}
        stroke="currentColor"
        strokeWidth={2.5}
        strokeLinecap="round"
        strokeDasharray={strokeStyle === 'dotted' ? '0.1 5' : undefined}
      />
      {startCap === 'arrow' && (
        <path
          d="M9,11 L4,16 L9,21"
          fill="none"
          stroke="currentColor"
          strokeWidth={2.5}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
      {endCap === 'arrow' && (
        <path
          d="M23,11 L28,16 L23,21"
          fill="none"
          stroke="currentColor"
          strokeWidth={2.5}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
    </svg>
  )
}

function SectionLabel({ children }: { children: string }) {
  return (
    <div className="px-3 pt-3 pb-1 text-[11px] font-semibold uppercase tracking-wide text-ink-400">
      {children}
    </div>
  )
}

export function ElementsPanel() {
  const t = useT()
  const addElements = useEditor((s) => s.addElements)

  const addLine = (preset: LinePreset) => {
    const { doc } = useEditor.getState()
    const width = Math.round(Math.min(400, doc.width * 0.6))
    addElements([
      createLine({
        ...preset.partial,
        width,
        x: Math.round((doc.width - width) / 2),
        y: Math.round(doc.height / 2 - 12),
      }),
    ])
  }

  const addShape = (shapeId: string) => {
    const { doc } = useEditor.getState()
    const size = Math.round(Math.min(300, doc.width * 0.4, doc.height * 0.8))
    addElements([
      createShape({
        shapeId,
        width: size,
        height: size,
        x: Math.round((doc.width - size) / 2),
        y: Math.round((doc.height - size) / 2),
      }),
    ])
  }

  return (
    <div className="pb-4">
      <SectionLabel>{t('Lines')}</SectionLabel>
      <div className="grid grid-cols-4 gap-1 px-3">
        {LINE_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            title={t(preset.name)}
            draggable
            onDragStart={(e) => {
              e.dataTransfer.setData(
                DRAG_MIME,
                JSON.stringify({ kind: 'line', props: preset.partial }),
              )
              e.dataTransfer.effectAllowed = 'copy'
            }}
            onClick={() => addLine(preset)}
            className="group aspect-square rounded-lg p-1.5 text-ink-400 transition-colors hover:bg-brand-50 hover:text-brand-600"
          >
            <LinePreview preset={preset} />
          </button>
        ))}
      </div>

      {SHAPE_GROUPS.map((group) => {
        const shapes = SHAPES.filter((s) => s.group === group.id)
        if (!shapes.length) return null
        return (
          <div key={group.id}>
            <SectionLabel>{t(group.label)}</SectionLabel>
            <div className="grid grid-cols-4 gap-1 px-3">
              {shapes.map((def) => (
                <button
                  key={def.id}
                  type="button"
                  title={t(def.name)}
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.setData(
                      DRAG_MIME,
                      JSON.stringify({ kind: 'shape', shapeId: def.id }),
                    )
                    e.dataTransfer.effectAllowed = 'copy'
                  }}
                  onClick={() => addShape(def.id)}
                  className="group aspect-square rounded-lg p-1.5 transition-colors hover:bg-brand-50"
                >
                  <svg
                    viewBox="0 0 100 100"
                    preserveAspectRatio="xMidYMid meet"
                    className="h-full w-full text-ink-400 transition-colors group-hover:text-brand-600"
                  >
                    {def.pathFor ? (
                      // aspect-aware shapes preview in a wide box, where their curves differ
                      <svg
                        y={22}
                        width={100}
                        height={56}
                        viewBox="0 0 100 100"
                        preserveAspectRatio="none"
                      >
                        <path
                          d={def.pathFor(100, 56)}
                          fill="currentColor"
                          fillRule={def.fillRule}
                        />
                      </svg>
                    ) : (
                      <path d={def.path} fill="currentColor" fillRule={def.fillRule} />
                    )}
                  </svg>
                </button>
              ))}
            </div>
          </div>
        )
      })}
    </div>
  )
}
