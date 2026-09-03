import { useEffect, useMemo, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import { EASING_PRESETS } from '../../engine/easing'
import { t } from '../../i18n'
import type { Easing, EasingPresetName, Vec2 } from '../../model/types'
import { useDocumentStore } from '../../store/document'
import { SetKeyframeEasingCommand } from '../../store/track-commands'
import { Icon } from '../Icons'

const PRESET_NAMES = Object.keys(EASING_PRESETS) as EasingPresetName[]
const GRAPH = { left: 16, top: 12, width: 188, height: 120, minY: -0.6, maxY: 1.6 }
let easingEditSequence = 0

function presetLabel(name: EasingPresetName): string {
  return t(`easing.${name}`)
}

function easingHandles(easing: Easing | undefined): { p1: Vec2; p2: Vec2 } {
  if (easing?.kind === 'bezier') return { p1: { ...easing.p1 }, p2: { ...easing.p2 } }
  if (easing?.kind === 'preset') return EASING_PRESETS[easing.name]
  return { p1: { x: 0.25, y: 0.25 }, p2: { x: 0.75, y: 0.75 } }
}

function graphPoint(point: Vec2): Vec2 {
  return {
    x: GRAPH.left + point.x * GRAPH.width,
    y: GRAPH.top + ((GRAPH.maxY - point.y) / (GRAPH.maxY - GRAPH.minY)) * GRAPH.height,
  }
}

function curvePath(p1: Vec2, p2: Vec2): string {
  const start = graphPoint({ x: 0, y: 0 })
  const end = graphPoint({ x: 1, y: 1 })
  const first = graphPoint(p1)
  const second = graphPoint(p2)
  return `M ${start.x} ${start.y} C ${first.x} ${first.y} ${second.x} ${second.y} ${end.x} ${end.y}`
}

function selectedEasing(ids: string[]): Easing | undefined {
  const selected = new Set(ids)
  for (const track of useDocumentStore.getState().project.tracks) {
    const keyframe = track.keyframes.find((candidate) => selected.has(candidate.id))
    if (keyframe) return keyframe.easing
  }
  return undefined
}

export function EasingEditor({
  keyframeIds,
  position,
  onClose,
}: {
  keyframeIds: string[]
  position: { x: number; y: number }
  onClose(): void
}) {
  const project = useDocumentStore((state) => state.project)
  const editorRef = useRef<HTMLDivElement>(null)
  const graphRef = useRef<SVGSVGElement>(null)
  const dragging = useRef<'p1' | 'p2' | null>(null)
  const mergeKey = useRef('')
  const initial = useMemo(() => easingHandles(selectedEasing(keyframeIds)), [keyframeIds, project])
  const [handles, setHandles] = useState(initial)

  useEffect(() => setHandles(initial), [initial])
  useEffect(() => {
    const close = (event: PointerEvent) => {
      if (!editorRef.current?.contains(event.target as Node)) onClose()
    }
    window.addEventListener('pointerdown', close)
    return () => window.removeEventListener('pointerdown', close)
  }, [onClose])

  const beginEdit = () => {
    easingEditSequence += 1
    mergeKey.current = `easing-custom-${easingEditSequence}`
  }
  const apply = (easing: Easing, commandMergeKey?: string) => {
    const command = SetKeyframeEasingCommand(keyframeIds, easing)
    command.mergeKey = commandMergeKey
    useDocumentStore.getState().execute(command)
    setHandles(easingHandles(easing))
  }
  const applyHandles = (next: { p1: Vec2; p2: Vec2 }) => {
    setHandles(next)
    apply({ kind: 'bezier', p1: next.p1, p2: next.p2 }, mergeKey.current)
  }
  const updateFromPointer = (event: ReactPointerEvent<SVGSVGElement>) => {
    const handle = dragging.current
    const bounds = graphRef.current?.getBoundingClientRect()
    if (!handle || !bounds) return
    const graphX = ((event.clientX - bounds.left) / bounds.width) * 220
    const graphY = ((event.clientY - bounds.top) / bounds.height) * 144
    const x = Math.min(1, Math.max(0, (graphX - GRAPH.left) / GRAPH.width))
    const normalizedY = (graphY - GRAPH.top) / GRAPH.height
    const y = Math.min(2, Math.max(-1, GRAPH.maxY - normalizedY * (GRAPH.maxY - GRAPH.minY)))
    applyHandles({ ...handles, [handle]: { x, y } })
  }
  const updateNumber = (handle: 'p1' | 'p2', axis: 'x' | 'y', value: number) => {
    if (!Number.isFinite(value)) return
    if (!mergeKey.current) beginEdit()
    const next = {
      ...handles,
      [handle]: {
        ...handles[handle],
        [axis]: axis === 'x'
          ? Math.min(1, Math.max(0, value))
          : Math.min(2, Math.max(-1, value)),
      },
    }
    applyHandles(next)
  }
  const p1 = graphPoint(handles.p1)
  const p2 = graphPoint(handles.p2)
  const start = graphPoint({ x: 0, y: 0 })
  const end = graphPoint({ x: 1, y: 1 })
  const safeLeft = Math.max(8, Math.min(position.x, window.innerWidth - 304))
  const safeTop = Math.max(48, Math.min(position.y, window.innerHeight - 530))

  return (
    <div
      className="easing-editor"
      ref={editorRef}
      role="dialog"
      aria-label={t('easing.editor')}
      style={{
        left: safeLeft,
        top: safeTop,
        maxHeight: window.innerHeight - safeTop - 8,
      }}
    >
      <header>
        <div>
          <strong>{t('easing.custom')}</strong>
          <span>{t(keyframeIds.length === 1 ? 'easing.keyframeCount.one' : 'easing.keyframeCount.other', { count: keyframeIds.length })}</span>
        </div>
        <button type="button" aria-label={t('easing.close')} title={t('easing.close')} onClick={onClose}><Icon name="close" /></button>
      </header>

      <svg
        className="easing-curve"
        ref={graphRef}
        viewBox="0 0 220 144"
        aria-label={t('easing.curve')}
        onPointerMove={updateFromPointer}
        onPointerUp={(event) => {
          dragging.current = null
          if (event.currentTarget.hasPointerCapture(event.pointerId)) {
            event.currentTarget.releasePointerCapture(event.pointerId)
          }
        }}
        onPointerCancel={() => { dragging.current = null }}
      >
        <line className="easing-axis" x1={GRAPH.left} y1={start.y} x2={GRAPH.left + GRAPH.width} y2={start.y} />
        <line className="easing-axis" x1={GRAPH.left} y1={end.y} x2={GRAPH.left + GRAPH.width} y2={end.y} />
        <line className="easing-handle-line" x1={start.x} y1={start.y} x2={p1.x} y2={p1.y} />
        <line className="easing-handle-line" x1={end.x} y1={end.y} x2={p2.x} y2={p2.y} />
        <path className="easing-curve-path" d={curvePath(handles.p1, handles.p2)} />
        {(['p1', 'p2'] as const).map((handle) => {
          const point = handle === 'p1' ? p1 : p2
          return (
            <circle
              className="easing-handle"
              key={handle}
              cx={point.x}
              cy={point.y}
              r={5}
              tabIndex={0}
              aria-label={t('easing.dragHandle', { handle: handle.toUpperCase() })}
              onPointerDown={(event) => {
                beginEdit()
                dragging.current = handle
                event.currentTarget.ownerSVGElement?.setPointerCapture(event.pointerId)
                event.stopPropagation()
              }}
            />
          )
        })}
      </svg>

      <div className="easing-values">
        {(['p1', 'p2'] as const).map((handle) => (
          <fieldset key={handle}>
            <legend>{handle.toUpperCase()}</legend>
            {(['x', 'y'] as const).map((axis) => (
              <label key={axis}>
                <span>{axis.toUpperCase()}</span>
                <input
                  type="number"
                  min={axis === 'x' ? 0 : -1}
                  max={axis === 'x' ? 1 : 2}
                  step="0.01"
                  value={Number(handles[handle][axis].toFixed(3))}
                  onFocus={beginEdit}
                  onChange={(event) => updateNumber(handle, axis, Number(event.target.value))}
                />
              </label>
            ))}
          </fieldset>
        ))}
      </div>

      <div className="easing-presets" aria-label={t('timeline.easingPresets')}>
        <button type="button" onClick={() => apply({ kind: 'linear' })}>{t('easing.linear')}</button>
        <button type="button" onClick={() => apply({ kind: 'hold' })}>{t('easing.hold')}</button>
        {PRESET_NAMES.map((name) => (
          <button type="button" key={name} onClick={() => apply({ kind: 'preset', name })}>
            {presetLabel(name)}
          </button>
        ))}
      </div>
    </div>
  )
}
