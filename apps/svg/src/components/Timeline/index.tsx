import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type {
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent,
  WheelEvent as ReactWheelEvent,
} from 'react'
import { EASING_PRESETS } from '../../engine/easing'
import type { AnimTrack, Easing, EasingPresetName, NodeId, Project, SceneNode } from '../../model/types'
import { useDocumentStore } from '../../store/document'
import { usePlaybackStore } from '../../store/playback'
import { useSelectionStore } from '../../store/selection'
import { useTimelineStore } from '../../store/timeline'
import { PasteKeyframesCommand } from '../../store/timeline-commands'
import type { KeyframeClipboardItem } from '../../store/timeline-commands'
import {
  MoveKeyframesCommand,
  RemoveKeyframesCommand,
  SetKeyframeEasingCommand,
} from '../../store/track-commands'
import { EasingEditor } from '../EasingEditor'
import { findKeyframe, getTimelineTickSpacing, snapKeyframeDelta } from './helpers'
import { TimeRuler } from './TimeRuler'
import { TransportBar } from './TransportBar'

const LABEL_WIDTH = 190
const RULER_HEIGHT = 28
const ROW_HEIGHT = 27
const MIN_PIXELS_PER_SECOND = 40
const MAX_PIXELS_PER_SECOND = 1200
const PRESET_NAMES = Object.keys(EASING_PRESETS) as EasingPresetName[]

const NODE_ICONS: Record<SceneNode['type'], string> = {
  group: '◇', rect: '□', ellipse: '○', line: '╱', polygon: '⬠',
  path: '⌁', text: 'T', image: '▧',
}

const PROPERTY_LABELS: Record<AnimTrack['property'], string> = {
  x: 'Position X',
  y: 'Position Y',
  rotation: 'Rotation',
  scaleX: 'Scale X',
  scaleY: 'Scale Y',
  opacity: 'Opacity',
  fillColor: 'Fill color',
  strokeColor: 'Stroke color',
  strokeWidth: 'Stroke width',
  pathD: 'Path data',
  dashOffset: 'Dash offset',
}

interface LayerEntry {
  node: SceneNode
  depth: number
}

type TimelineRow =
  | { kind: 'layer'; node: SceneNode; depth: number }
  | { kind: 'track'; node: SceneNode; depth: number; track: AnimTrack }

interface MarqueeState {
  pointerId: number
  start: { x: number; y: number }
  current: { x: number; y: number }
  additive: boolean
}

interface ContextMenuState {
  x: number
  y: number
  keyframeId: string
}

interface DragState {
  pointerId: number
  startClientX: number
  ids: string[]
  selectedTimes: number[]
  otherTimes: number[]
  minTime: number
  maxTime: number
  lastDelta: number
  moved: boolean
  collapseOnClick: boolean
  clickedId: string
  mergeKey: string
}

let keyframeDragSequence = 0

function isEditableTarget(target: EventTarget | null): boolean {
  return target instanceof HTMLInputElement
    || target instanceof HTMLTextAreaElement
    || target instanceof HTMLSelectElement
    || (target instanceof HTMLElement && target.isContentEditable)
}

function layerEntries(project: Project): LayerEntry[] {
  const entries: LayerEntry[] = []
  const visit = (id: NodeId, depth: number, ancestors: Set<NodeId>) => {
    const node = project.nodes[id]
    if (!node || ancestors.has(id)) return
    entries.push({ node, depth })
    if (node.type !== 'group') return
    const nextAncestors = new Set(ancestors).add(id)
    ;[...node.children].reverse().forEach((childId) => visit(childId, depth + 1, nextAncestors))
  }
  ;[...project.rootIds].reverse().forEach((id) => visit(id, 0, new Set()))
  return entries
}

function presetLabel(name: EasingPresetName): string {
  return name.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (letter) => letter.toUpperCase())
}

function normalizedBox(marquee: MarqueeState) {
  return {
    x: Math.min(marquee.start.x, marquee.current.x),
    y: Math.min(marquee.start.y, marquee.current.y),
    width: Math.abs(marquee.current.x - marquee.start.x),
    height: Math.abs(marquee.current.y - marquee.start.y),
  }
}

function intersects(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
): boolean {
  return a.x <= b.x + b.width
    && a.x + a.width >= b.x
    && a.y <= b.y + b.height
    && a.y + a.height >= b.y
}

export function Timeline() {
  const project = useDocumentStore((state) => state.project)
  const currentTime = usePlaybackStore((state) => state.currentTime)
  const selectedNodeIds = useSelectionStore((state) => state.selectedIds)
  const selectedKeyframeIds = useTimelineStore((state) => state.selectedKeyframeIds)
  const expandedNodeIds = useTimelineStore((state) => state.expandedNodeIds)
  const rootRef = useRef<HTMLElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const contextMenuRef = useRef<HTMLDivElement>(null)
  const clipboard = useRef<KeyframeClipboardItem[]>([])
  const drag = useRef<DragState | null>(null)
  const [pixelsPerSecond, setPixelsPerSecond] = useState(240)
  const [viewportWidth, setViewportWidth] = useState(0)
  const [scrollLeft, setScrollLeft] = useState(0)
  const [marquee, setMarquee] = useState<MarqueeState | null>(null)
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null)
  const [easingSubmenuOpen, setEasingSubmenuOpen] = useState(false)
  const [easingEditor, setEasingEditor] = useState<{ ids: string[]; x: number; y: number } | null>(null)

  const entries = useMemo(() => layerEntries(project), [project])
  const rows = useMemo<TimelineRow[]>(() => entries.flatMap(({ node, depth }) => {
    const result: TimelineRow[] = [{ kind: 'layer', node, depth }]
    if (!expandedNodeIds.includes(node.id)) return result
    return [
      ...result,
      ...project.tracks
        .filter((track) => track.nodeId === node.id)
        .map((track): TimelineRow => ({ kind: 'track', node, depth: depth + 1, track })),
    ]
  }), [entries, expandedNodeIds, project.tracks])
  const timeViewportWidth = Math.max(0, viewportWidth - LABEL_WIDTH)
  const timeWidth = Math.max(timeViewportWidth, project.duration * pixelsPerSecond / 1000)
  const effectivePixelsPerSecond = project.duration > 0
    ? Math.max(pixelsPerSecond, timeWidth * 1000 / project.duration)
    : pixelsPerSecond
  const contentWidth = LABEL_WIDTH + timeWidth
  const contentHeight = RULER_HEIGHT + rows.length * ROW_HEIGHT
  const minorTickPixels = getTimelineTickSpacing(effectivePixelsPerSecond).minorMs
    * effectivePixelsPerSecond / 1000

  useEffect(() => {
    const scroll = scrollRef.current
    if (!scroll) return
    const update = () => setViewportWidth(scroll.clientWidth)
    update()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(update)
    observer.observe(scroll)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const validIds = new Set(project.tracks.flatMap((track) => track.keyframes.map((keyframe) => keyframe.id)))
    const next = selectedKeyframeIds.filter((id) => validIds.has(id))
    if (next.length !== selectedKeyframeIds.length) useTimelineStore.getState().selectKeyframes(next)
  }, [project.tracks, selectedKeyframeIds])

  useEffect(() => {
    if (!contextMenu) return
    const close = (event: PointerEvent) => {
      if (!contextMenuRef.current?.contains(event.target as Node)) {
        setContextMenu(null)
        setEasingSubmenuOpen(false)
      }
    }
    window.addEventListener('pointerdown', close)
    return () => window.removeEventListener('pointerdown', close)
  }, [contextMenu])

  const pointInRows = useCallback((event: ReactPointerEvent): { x: number; y: number } => {
    const bounds = contentRef.current?.getBoundingClientRect()
    if (!bounds) return { x: 0, y: 0 }
    return {
      x: event.clientX - bounds.left - LABEL_WIDTH,
      y: event.clientY - bounds.top - RULER_HEIGHT,
    }
  }, [])
  const closeEasingEditor = useCallback(() => setEasingEditor(null), [])

  const selectLayer = (nodeId: NodeId, additive: boolean) => {
    const selection = useSelectionStore.getState()
    if (!additive) selection.select([nodeId])
    else if (selection.selectedIds.includes(nodeId)) {
      selection.select(selection.selectedIds.filter((id) => id !== nodeId))
    } else selection.select([...selection.selectedIds, nodeId])
  }

  const deleteKeyframes = (ids: string[]) => {
    if (ids.length === 0) return
    useDocumentStore.getState().execute(RemoveKeyframesCommand(ids))
    useTimelineStore.getState().clearKeyframes()
    setContextMenu(null)
  }

  const applyEasing = (ids: string[], easing: Easing) => {
    if (ids.length === 0) return
    useDocumentStore.getState().execute(SetKeyframeEasingCommand(ids, easing))
    setContextMenu(null)
    setEasingSubmenuOpen(false)
  }

  const contextTargets = contextMenu
    ? selectedKeyframeIds.includes(contextMenu.keyframeId) ? selectedKeyframeIds : [contextMenu.keyframeId]
    : []

  const beginKeyframeDrag = (event: ReactPointerEvent<HTMLButtonElement>, keyframeId: string) => {
    if (event.button !== 0) return
    event.preventDefault()
    event.stopPropagation()
    const currentSelection = useTimelineStore.getState().selectedKeyframeIds
    const nextSelection = event.shiftKey
      ? [...new Set([...currentSelection, keyframeId])]
      : currentSelection.includes(keyframeId) ? currentSelection : [keyframeId]
    useTimelineStore.getState().selectKeyframes(nextSelection)
    const timesById = new Map(project.tracks.flatMap((track) => (
      track.keyframes.map((keyframe) => [keyframe.id, keyframe.time] as const)
    )))
    const selectedTimes = nextSelection.flatMap((id) => {
      const time = timesById.get(id)
      return time === undefined ? [] : [time]
    })
    if (selectedTimes.length === 0) return
    const ids = nextSelection.filter((id) => timesById.has(id))
    const selected = new Set(ids)
    keyframeDragSequence += 1
    drag.current = {
      pointerId: event.pointerId,
      startClientX: event.clientX,
      ids,
      selectedTimes,
      otherTimes: [...timesById.entries()].flatMap(([id, time]) => selected.has(id) ? [] : [time]),
      minTime: Math.min(...selectedTimes),
      maxTime: Math.max(...selectedTimes),
      lastDelta: 0,
      moved: false,
      collapseOnClick: !event.shiftKey && currentSelection.length > 1 && currentSelection.includes(keyframeId),
      clickedId: keyframeId,
      mergeKey: `timeline-keyframe-drag-${keyframeDragSequence}`,
    }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  const moveKeyframeDrag = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const current = drag.current
    if (!current || current.pointerId !== event.pointerId) return
    const clientDelta = event.clientX - current.startClientX
    if (!current.moved && Math.abs(clientDelta) < 2) return
    current.moved = true
    let desiredDelta = (clientDelta / effectivePixelsPerSecond) * 1000
    desiredDelta = Math.min(project.duration - current.maxTime, Math.max(-current.minTime, desiredDelta))
    if (!event.altKey) {
      desiredDelta = snapKeyframeDelta(
        current.selectedTimes,
        desiredDelta,
        project.fps,
        current.otherTimes,
        (8 / effectivePixelsPerSecond) * 1000,
      )
      desiredDelta = Math.min(project.duration - current.maxTime, Math.max(-current.minTime, desiredDelta))
    }
    const incrementalDelta = desiredDelta - current.lastDelta
    if (Math.abs(incrementalDelta) < 1e-7) return
    const command = MoveKeyframesCommand(current.ids, incrementalDelta)
    command.mergeKey = current.mergeKey
    useDocumentStore.getState().execute(command)
    current.lastDelta = desiredDelta
  }

  const endKeyframeDrag = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const current = drag.current
    if (current?.pointerId !== event.pointerId) return
    if (!current.moved && current.collapseOnClick) {
      useTimelineStore.getState().selectKeyframes([current.clickedId])
    }
    drag.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
  }

  const finishMarquee = (state: MarqueeState) => {
    const box = normalizedBox(state)
    const matches: string[] = []
    rows.forEach((row, rowIndex) => {
      if (row.kind !== 'track') return
      for (const keyframe of row.track.keyframes) {
        const keyframeBox = {
          x: keyframe.time * effectivePixelsPerSecond / 1000 - 6,
          y: rowIndex * ROW_HEIGHT + ROW_HEIGHT / 2 - 6,
          width: 12,
          height: 12,
        }
        if (intersects(box, keyframeBox)) matches.push(keyframe.id)
      }
    })
    useTimelineStore.getState().selectKeyframes(matches, state.additive)
  }

  const handleTimelineKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (isEditableTarget(event.target)) return
    const modifier = event.ctrlKey || event.metaKey
    if (modifier && event.key.toLowerCase() === 'c') {
      event.preventDefault()
      event.stopPropagation()
      clipboard.current = selectedKeyframeIds.flatMap((id) => {
        const match = findKeyframe(project, id)
        return match ? [{
          nodeId: match.track.nodeId,
          property: match.track.property,
          time: match.keyframe.time,
          value: match.keyframe.value,
          easing: match.keyframe.easing,
        }] : []
      })
      return
    }
    if (modifier && event.key.toLowerCase() === 'v') {
      event.preventDefault()
      event.stopPropagation()
      if (clipboard.current.length === 0) return
      const command = PasteKeyframesCommand(clipboard.current, currentTime)
      useDocumentStore.getState().execute(command)
      useTimelineStore.getState().selectKeyframes(command.pastedIds)
      clipboard.current.forEach((item) => useTimelineStore.getState().revealNode(item.nodeId))
      return
    }
    if (event.key === 'Delete' || event.key === 'Backspace') {
      if (selectedKeyframeIds.length === 0) return
      event.preventDefault()
      event.stopPropagation()
      deleteKeyframes(selectedKeyframeIds)
      return
    }
    if (event.key === 'Escape') {
      useTimelineStore.getState().clearKeyframes()
      setContextMenu(null)
      setEasingEditor(null)
    }
  }

  const handleWheel = (event: ReactWheelEvent<HTMLDivElement>) => {
    const scroll = scrollRef.current
    if (!scroll) return
    if (event.ctrlKey) {
      event.preventDefault()
      const bounds = scroll.getBoundingClientRect()
      const pointerX = Math.max(0, event.clientX - bounds.left - LABEL_WIDTH)
      const timeAtPointer = ((scroll.scrollLeft + pointerX) / effectivePixelsPerSecond) * 1000
      const next = Math.min(
        MAX_PIXELS_PER_SECOND,
        Math.max(MIN_PIXELS_PER_SECOND, pixelsPerSecond * Math.exp(-event.deltaY * 0.002)),
      )
      setPixelsPerSecond(next)
      requestAnimationFrame(() => {
        const nextEffective = project.duration > 0
          ? Math.max(next, Math.max(0, scroll.clientWidth - LABEL_WIDTH) * 1000 / project.duration)
          : next
        scroll.scrollLeft = Math.max(0, timeAtPointer * nextEffective / 1000 - pointerX)
      })
      return
    }
    if (event.shiftKey && Math.abs(event.deltaY) > Math.abs(event.deltaX)) {
      event.preventDefault()
      scroll.scrollLeft += event.deltaY
    }
  }

  const marqueeBox = marquee ? normalizedBox(marquee) : null

  return (
    <section
      className="timeline-dock"
      ref={rootRef}
      aria-label="Timeline"
      tabIndex={0}
      onKeyDown={handleTimelineKeyDown}
      onPointerDownCapture={(event) => {
        if (!isEditableTarget(event.target)) rootRef.current?.focus({ preventScroll: true })
      }}
    >
      <TransportBar />
      <div
        className="timeline-scroll"
        ref={scrollRef}
        onScroll={(event) => setScrollLeft(event.currentTarget.scrollLeft)}
        onWheel={handleWheel}
      >
        <div
          className="timeline-content"
          ref={contentRef}
          style={{
            width: contentWidth,
            minHeight: Math.max(contentHeight, 1),
            '--timeline-minor-px': `${minorTickPixels}px`,
          } as React.CSSProperties}
          onPointerDown={(event) => {
            if (event.button !== 0) return
            const target = event.target instanceof Element ? event.target : null
            if (!target?.closest('.timeline-time-cell') || target.closest('[data-keyframe-id]')) return
            const point = pointInRows(event)
            const next = {
              pointerId: event.pointerId,
              start: point,
              current: point,
              additive: event.shiftKey,
            }
            if (!event.shiftKey) useTimelineStore.getState().clearKeyframes()
            setMarquee(next)
            event.currentTarget.setPointerCapture(event.pointerId)
          }}
          onPointerMove={(event) => {
            if (!marquee || marquee.pointerId !== event.pointerId) return
            setMarquee({ ...marquee, current: pointInRows(event) })
          }}
          onPointerUp={(event) => {
            if (!marquee || marquee.pointerId !== event.pointerId) return
            const finalState = { ...marquee, current: pointInRows(event) }
            finishMarquee(finalState)
            setMarquee(null)
            if (event.currentTarget.hasPointerCapture(event.pointerId)) {
              event.currentTarget.releasePointerCapture(event.pointerId)
            }
          }}
          onPointerCancel={() => setMarquee(null)}
        >
          <div className="timeline-header">
            <div className="timeline-corner">
              <span>Layers</span>
              <span>{Math.round(effectivePixelsPerSecond)} px/s</span>
            </div>
            <TimeRuler
              duration={project.duration}
              pixelsPerSecond={effectivePixelsPerSecond}
              scrollLeft={scrollLeft}
              viewportWidth={timeViewportWidth}
            />
          </div>

          <div className="timeline-rows">
            {rows.map((row) => {
              if (row.kind === 'layer') {
                const tracks = project.tracks.filter((track) => track.nodeId === row.node.id)
                const expanded = expandedNodeIds.includes(row.node.id)
                const selected = selectedNodeIds.includes(row.node.id)
                return (
                  <div className="timeline-row is-layer" key={`node-${row.node.id}`}>
                    <div
                      className={`timeline-row-label${selected ? ' is-selected' : ''}`}
                      style={{ '--timeline-depth': row.depth } as React.CSSProperties}
                      onClick={(event) => selectLayer(row.node.id, event.shiftKey)}
                    >
                      {tracks.length > 0 ? (
                        <button
                          className="timeline-disclosure"
                          type="button"
                          aria-label={`${expanded ? 'Collapse' : 'Expand'} ${row.node.name} animation tracks`}
                          onClick={(event) => {
                            event.stopPropagation()
                            useTimelineStore.getState().toggleNode(row.node.id)
                          }}
                        >
                          {expanded ? '⌄' : '›'}
                        </button>
                      ) : <span className="timeline-disclosure" />}
                      <span className="timeline-layer-icon" aria-hidden="true">{NODE_ICONS[row.node.type]}</span>
                      <span className="timeline-layer-name">{row.node.name}</span>
                      {tracks.length > 0 && <span className="timeline-track-count">{tracks.length}</span>}
                    </div>
                    <div className="timeline-time-cell is-layer-time" />
                  </div>
                )
              }

              return (
                <div className="timeline-row is-property" key={`track-${row.track.id}`}>
                  <div
                    className="timeline-row-label"
                    style={{ '--timeline-depth': row.depth } as React.CSSProperties}
                    onClick={(event) => selectLayer(row.node.id, event.shiftKey)}
                  >
                    <span className="timeline-property-diamond" aria-hidden="true" />
                    <span className="timeline-property-name">{PROPERTY_LABELS[row.track.property]}</span>
                  </div>
                  <div className="timeline-time-cell">
                    {row.track.keyframes.map((keyframe) => {
                      const selected = selectedKeyframeIds.includes(keyframe.id)
                      return (
                        <button
                          className={`timeline-keyframe${selected ? ' is-selected' : ''}`}
                          data-keyframe-id={keyframe.id}
                          type="button"
                          key={keyframe.id}
                          aria-label={`${PROPERTY_LABELS[row.track.property]} keyframe at ${keyframe.time} milliseconds`}
                          aria-pressed={selected}
                          title={`${PROPERTY_LABELS[row.track.property]} · ${Math.round(keyframe.time)} ms`}
                          style={{ left: keyframe.time * effectivePixelsPerSecond / 1000 }}
                          onPointerDown={(event) => beginKeyframeDrag(event, keyframe.id)}
                          onPointerMove={moveKeyframeDrag}
                          onPointerUp={endKeyframeDrag}
                          onPointerCancel={endKeyframeDrag}
                          onContextMenu={(event) => {
                            event.preventDefault()
                            event.stopPropagation()
                            if (!selectedKeyframeIds.includes(keyframe.id)) {
                              useTimelineStore.getState().selectKeyframes([keyframe.id])
                            }
                            setContextMenu({ x: event.clientX, y: event.clientY, keyframeId: keyframe.id })
                            setEasingSubmenuOpen(false)
                          }}
                        />
                      )
                    })}
                  </div>
                </div>
              )
            })}
          </div>

          <div
            className="timeline-playhead"
            style={{ left: LABEL_WIDTH + currentTime * effectivePixelsPerSecond / 1000 }}
            aria-hidden="true"
          />
          {marqueeBox && (
            <div
              className="timeline-marquee"
              style={{
                left: LABEL_WIDTH + marqueeBox.x,
                top: RULER_HEIGHT + marqueeBox.y,
                width: marqueeBox.width,
                height: marqueeBox.height,
              }}
              aria-hidden="true"
            />
          )}
        </div>
      </div>

      {contextMenu && (
        <div
          className="timeline-context-menu"
          ref={contextMenuRef}
          role="menu"
          style={{ left: contextMenu.x, top: contextMenu.y }}
          onContextMenu={(event) => event.preventDefault()}
        >
          <button type="button" role="menuitem" onClick={() => deleteKeyframes(contextTargets)}>Delete</button>
          <div role="separator" />
          <div
            className="timeline-submenu-wrap"
            onPointerEnter={() => setEasingSubmenuOpen(true)}
          >
            <button type="button" role="menuitem" onClick={() => setEasingSubmenuOpen(true)}>
              <span>Easing</span><span>›</span>
            </button>
            {easingSubmenuOpen && (
              <div
                className={`timeline-easing-submenu${contextMenu.x > window.innerWidth - 440 ? ' is-left' : ''}`}
                role="menu"
                aria-label="Easing presets"
              >
                <button type="button" role="menuitem" onClick={() => applyEasing(contextTargets, { kind: 'linear' })}>Linear</button>
                <button type="button" role="menuitem" onClick={() => applyEasing(contextTargets, { kind: 'hold' })}>Hold</button>
                <div role="separator" />
                {PRESET_NAMES.map((name) => (
                  <button
                    type="button"
                    role="menuitem"
                    key={name}
                    onClick={() => applyEasing(contextTargets, { kind: 'preset', name })}
                  >
                    {presetLabel(name)}
                  </button>
                ))}
                <div role="separator" />
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setEasingEditor({ ids: contextTargets, x: contextMenu.x + 8, y: Math.max(48, contextMenu.y - 170) })
                    setContextMenu(null)
                  }}
                >
                  Custom…
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {easingEditor && (
        <EasingEditor
          keyframeIds={easingEditor.ids}
          position={{ x: easingEditor.x, y: easingEditor.y }}
          onClose={closeEasingEditor}
        />
      )}
    </section>
  )
}
