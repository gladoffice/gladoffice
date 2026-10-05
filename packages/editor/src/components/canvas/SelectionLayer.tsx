import type React from 'react'
import { useState } from 'react'
import { useEditor, useSelectedElements } from '../../store/editorStore'
import type { CanvasElement, TextElement } from '../../types'
import {
  angleFrom,
  normalizeDeg,
  rectCenter,
  resizeRotatedRect,
  unionRects,
  aabbOf,
  type Rect,
} from '../../utils/geometry'
import { pagePlacement, type Placement } from '../../utils/transform'
import { startDrag } from '../../hooks/usePointerDrag'

const HANDLE = 11 // screen px
const ROTATE_OFFSET = 28

type HandleId = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w'

function handlesFor(el: CanvasElement, nested: boolean): HandleId[] {
  if (nested) return []
  switch (el.type) {
    case 'text':
      return el.autoHeight === false
        ? ['nw', 'ne', 'se', 'sw', 'e', 'w', 'n', 's']
        : ['nw', 'ne', 'se', 'sw', 'e', 'w']
    case 'line':
      return ['e', 'w']
    case 'group':
      return ['nw', 'ne', 'se', 'sw']
    default:
      return ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']
  }
}

function keepAspectFor(el: CanvasElement, handle: HandleId, shift: boolean): boolean {
  const corner = handle.length === 2
  if (el.type === 'text') return corner // corners scale the type size
  if (corner) return !shift
  return shift
}

const cursorFor: Record<HandleId, string> = {
  n: 'ns-resize',
  s: 'ns-resize',
  e: 'ew-resize',
  w: 'ew-resize',
  nw: 'nwse-resize',
  se: 'nwse-resize',
  ne: 'nesw-resize',
  sw: 'nesw-resize',
}

export function SelectionLayer({
  toPagePoint,
}: {
  toPagePoint: (clientX: number, clientY: number) => { x: number; y: number }
}) {
  const zoom = useEditor((s) => s.zoom)
  const pan = useEditor((s) => s.pan)
  const selection = useEditor((s) => s.selection)
  const page = useEditor((s) => s.doc.pages[s.pageIndex])
  const editingTextId = useEditor((s) => s.editingTextId)
  const croppingId = useEditor((s) => s.croppingId)
  const selected = useSelectedElements()
  const [rotatingAngle, setRotatingAngle] = useState<number | null>(null)
  const [liveSize, setLiveSize] = useState<{ width: number; height: number } | null>(null)

  if (!selection.length || croppingId) return null

  const placements = selection
    .map((id) => ({ id, p: pagePlacement(page, id) }))
    .filter((x): x is { id: string; p: Placement } => !!x.p)
  if (!placements.length) return null

  const single = placements.length === 1 ? placements[0] : null
  const singleEl = single ? selected.find((e) => e.id === single.id) : null

  const toScreen = (r: Rect) => ({
    left: pan.x + r.x * zoom,
    top: pan.y + r.y * zoom,
    width: r.width * zoom,
    height: r.height * zoom,
  })

  // ─────────────────────────── single-element transforms

  const beginResize = (handle: HandleId, e: React.PointerEvent) => {
    if (!single || !singleEl) return
    e.stopPropagation()
    const store = useEditor.getState()
    const el = singleEl
    const start = { x: el.x, y: el.y, width: el.width, height: el.height, rotation: el.rotation }
    const startFont = el.type === 'text' ? el.fontSize : 0
    const startChildren = el.type === 'group' ? JSON.parse(JSON.stringify(el.children)) : null

    startDrag(e.nativeEvent, {
      onStart: () => store.beginGesture(),
      onMove: (_dx, _dy, ev) => {
        const pointer = toPagePoint(ev.clientX, ev.clientY)
        const keepAspect = keepAspectFor(el, handle, ev.shiftKey)
        const next = resizeRotatedRect(start, handle, pointer, {
          keepAspect,
          minW: el.type === 'line' ? 12 : 4,
        })
        const f = next.width / start.width
        setLiveSize({ width: next.width, height: next.height })
        store.updateElements(
          [el.id],
          (draft) => {
            draft.x = next.x
            draft.y = next.y
            draft.width = next.width
            if (draft.type === 'text') {
              if (handle.length === 2) {
                draft.fontSize = Math.max(2, startFont * f)
                draft.height = next.height
              }
              // e/w: width changed, auto-height re-syncs
            } else {
              draft.height = next.height
            }
            if (draft.type === 'group' && startChildren) {
              const fy = next.height / start.height
              draft.children = JSON.parse(JSON.stringify(startChildren))
              const scaleEl = (c: CanvasElement, sx: number, sy: number) => {
                c.x *= sx
                c.y *= sy
                c.width *= sx
                c.height *= sy
                if (c.type === 'text') c.fontSize = Math.max(2, c.fontSize * sx)
                if (c.type === 'group') c.children.forEach((g) => scaleEl(g, sx, sy))
              }
              draft.children.forEach((c) => scaleEl(c, f, fy))
            }
          },
          { transient: true },
        )
      },
      onEnd: () => {
        setLiveSize(null)
        store.endGesture()
      },
    })
  }

  // ─────────────────────────── multi-selection scale (corners, uniform)

  const beginMultiResize = (handle: HandleId, e: React.PointerEvent) => {
    e.stopPropagation()
    const store = useEditor.getState()
    const startBox = unionRects(placements.map(({ p }) => aabbOf(p)))
    const startEls = new Map(
      selected.map((el) => [el.id, JSON.parse(JSON.stringify(el)) as CanvasElement]),
    )
    const anchor = {
      x: handle.includes('w') ? startBox.x + startBox.width : startBox.x,
      y: handle.includes('n') ? startBox.y + startBox.height : startBox.y,
    }

    startDrag(e.nativeEvent, {
      onStart: () => store.beginGesture(),
      onMove: (_dx, _dy, ev) => {
        const pointer = toPagePoint(ev.clientX, ev.clientY)
        const fx = Math.abs(pointer.x - anchor.x) / Math.max(startBox.width, 1)
        const fy = Math.abs(pointer.y - anchor.y) / Math.max(startBox.height, 1)
        const f = Math.max(0.02, Math.max(fx, fy))
        store.updateElements(
          [...startEls.keys()],
          (draft) => {
            const s = startEls.get(draft.id)
            if (!s) return
            const scaleEl = (d: CanvasElement, src: CanvasElement) => {
              d.width = src.width * f
              d.height = src.height * f
              if (d.type === 'text' && src.type === 'text') {
                d.fontSize = Math.max(2, src.fontSize * f)
              }
              if (d.type === 'group' && src.type === 'group') {
                d.children.forEach((c, i) => {
                  const sc = src.children[i]
                  c.x = sc.x * f
                  c.y = sc.y * f
                  scaleEl(c, sc)
                })
              }
            }
            const cx = s.x + s.width / 2
            const cy = s.y + s.height / 2
            const ncx = anchor.x + (cx - anchor.x) * f
            const ncy = anchor.y + (cy - anchor.y) * f
            scaleEl(draft, s)
            draft.x = ncx - draft.width / 2
            draft.y = ncy - draft.height / 2
          },
          { transient: true },
        )
      },
      onEnd: () => store.endGesture(),
    })
  }

  // ─────────────────────────── rotation

  const beginRotate = (e: React.PointerEvent) => {
    if (!single || !singleEl) return
    e.stopPropagation()
    const store = useEditor.getState()
    const el = singleEl
    const center = rectCenter({ x: el.x, y: el.y, width: el.width, height: el.height })
    const startPointer = toPagePoint(e.clientX, e.clientY)
    const startAngle = angleFrom(center, startPointer)
    const startRotation = el.rotation

    startDrag(e.nativeEvent, {
      onStart: () => store.beginGesture(),
      onMove: (_dx, _dy, ev) => {
        const p = toPagePoint(ev.clientX, ev.clientY)
        let next = normalizeDeg(startRotation + angleFrom(center, p) - startAngle)
        if (!ev.shiftKey) {
          // soft-snap to 15° stops
          const snapped = Math.round(next / 15) * 15
          if (Math.abs(next - snapped) < 3) next = normalizeDeg(snapped)
        }
        setRotatingAngle(Math.round(next))
        store.updateElements([el.id], { rotation: next }, { transient: true })
      },
      onEnd: () => {
        setRotatingAngle(null)
        store.endGesture()
      },
    })
  }

  // ─────────────────────────── render

  const renderHandles = (
    handles: HandleId[],
    onDown: (h: HandleId, e: React.PointerEvent) => void,
  ) =>
    handles.map((h) => {
      const pos: React.CSSProperties = {}
      if (h.includes('n')) pos.top = -HANDLE / 2
      if (h.includes('s')) pos.bottom = -HANDLE / 2
      if (h.includes('w')) pos.left = -HANDLE / 2
      if (h.includes('e')) pos.right = -HANDLE / 2
      if (h === 'n' || h === 's') {
        pos.left = '50%'
        pos.marginLeft = -HANDLE * 1.1
        pos.width = HANDLE * 2.2
        pos.height = HANDLE * 0.7
        if (h === 'n') pos.top = -HANDLE * 0.35
        else pos.bottom = -HANDLE * 0.35
      } else if (h === 'e' || h === 'w') {
        pos.top = '50%'
        pos.marginTop = -HANDLE * 1.1
        pos.height = HANDLE * 2.2
        pos.width = HANDLE * 0.7
        if (h === 'w') pos.left = -HANDLE * 0.35
        else pos.right = -HANDLE * 0.35
      } else {
        pos.width = HANDLE
        pos.height = HANDLE
      }
      return (
        <div
          key={h}
          className="oab-handle"
          style={{ ...pos, cursor: cursorFor[h], position: 'absolute' }}
          onPointerDown={(e) => onDown(h, e)}
        />
      )
    })

  if (single && singleEl) {
    if (editingTextId === single.id) {
      // thin frame only while editing text
      const s = toScreen(single.p)
      return (
        <div
          className="oab-selection-frame editing"
          style={{
            ...frameStyle(s, single.p.rotation),
          }}
        />
      )
    }
    const s = toScreen(single.p)
    const showRotate = !single.p.nested && singleEl.type !== 'line'
    const locked = singleEl.locked
    return (
      <div className="oab-selection-frame" style={frameStyle(s, single.p.rotation)}>
        {!locked && renderHandles(handlesFor(singleEl, single.p.nested), beginResize)}
        {!locked && singleEl.type === 'line' && (
          <div
            className="oab-rotate-handle"
            style={{ right: -ROTATE_OFFSET, top: '50%', marginTop: -9 }}
            onPointerDown={beginRotate}
            title="Rotate"
          />
        )}
        {!locked && showRotate && (
          <div
            className="oab-rotate-handle"
            style={{ left: '50%', marginLeft: -9, bottom: -ROTATE_OFFSET }}
            onPointerDown={beginRotate}
            title="Rotate"
          />
        )}
        {rotatingAngle !== null && (
          <div className="oab-angle-badge" style={{ left: '50%', bottom: -ROTATE_OFFSET - 26 }}>
            {rotatingAngle}°
          </div>
        )}
        {liveSize && (
          <div className="oab-size-badge" style={{ top: -30 }}>
            {Math.round(liveSize.width)} × {Math.round(liveSize.height)}
          </div>
        )}
        {locked && <div className="oab-lock-hint">🔒</div>}
      </div>
    )
  }

  // multi-selection
  const box = unionRects(placements.map(({ p }) => aabbOf(p)))
  const s = toScreen(box)
  return (
    <>
      {placements.map(({ id, p }) => (
        <div
          key={id}
          className="oab-selection-outline"
          style={frameStyle(toScreen(p), p.rotation)}
        />
      ))}
      <div className="oab-selection-frame multi" style={frameStyle(s, 0)}>
        {renderHandles(['nw', 'ne', 'se', 'sw'], beginMultiResize)}
      </div>
    </>
  )
}

function frameStyle(
  s: { left: number; top: number; width: number; height: number },
  rotation: number,
): React.CSSProperties {
  return {
    position: 'absolute',
    left: s.left,
    top: s.top,
    width: s.width,
    height: s.height,
    transform: rotation ? `rotate(${rotation}deg)` : undefined,
    pointerEvents: 'none',
  }
}
