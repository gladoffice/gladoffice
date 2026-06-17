import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useEditor, findElement } from '../../store/editorStore'
import { PageRenderer, RenderBridgeContext, type RenderBridge } from './renderers'
import { SelectionLayer } from './SelectionLayer'
import { CropOverlay } from './CropOverlay'
import { createImage, createText, cloneElement, createShape } from '../../utils/factory'
import { elementAabb, rectsIntersect, unionRects, clamp, type Rect } from '../../utils/geometry'
import { collectSnapCandidates, snapRect } from '../../utils/snapping'
import { pagePlacement, deltaToLocal, topLevelAncestorId } from '../../utils/transform'
import { startDrag } from '../../hooks/usePointerDrag'
import { importImageFile } from '../../export/images'
import type { CanvasElement } from '../../types'

const FIT_MARGIN = 56
const SNAP_THRESHOLD = 6 // screen px

export function CanvasViewport() {
  const ref = useRef<HTMLDivElement>(null)
  const doc = useEditor((s) => s.doc)
  const pageIndex = useEditor((s) => s.pageIndex)
  const page = doc.pages[pageIndex]
  const zoom = useEditor((s) => s.zoom)
  const pan = useEditor((s) => s.pan)
  const editingTextId = useEditor((s) => s.editingTextId)
  const snapLines = useEditor((s) => s.snapLines)

  const [marquee, setMarquee] = useState<Rect | null>(null)
  const [hoverId, setHoverId] = useState<string | null>(null)
  const [spaceDown, setSpaceDown] = useState(false)
  const [panning, setPanning] = useState(false)
  const enteredGroup = useRef<string | null>(null)

  const toPagePoint = useCallback((clientX: number, clientY: number) => {
    const rect = ref.current!.getBoundingClientRect()
    const s = useEditor.getState()
    return {
      x: (clientX - rect.left - s.pan.x) / s.zoom,
      y: (clientY - rect.top - s.pan.y) / s.zoom,
    }
  }, [])

  // ───────────────────────── fit & center on doc/page-size change

  const fit = useCallback(() => {
    const node = ref.current
    if (!node) return
    const s = useEditor.getState()
    const { width, height } = s.doc
    const vw = node.clientWidth
    const vh = node.clientHeight
    const z = clamp(
      Math.min((vw - FIT_MARGIN * 2) / width, (vh - FIT_MARGIN * 2) / height),
      0.05,
      2,
    )
    s.setViewport(z, { x: (vw - width * z) / 2, y: (vh - height * z) / 2 })
  }, [])

  const fitRequest = useEditor((s) => s.fitRequest)
  const zoomRequest = useEditor((s) => s.zoomRequest)

  useEffect(() => {
    fit()
  }, [doc.id, doc.width, doc.height, fit, fitRequest])

  // zoom about the viewport center (status bar ± buttons)
  useEffect(() => {
    if (!zoomRequest.seq) return
    const node = ref.current
    if (!node) return
    const s = useEditor.getState()
    const cx = node.clientWidth / 2
    const cy = node.clientHeight / 2
    const nz = clamp(s.zoom * zoomRequest.factor, 0.1, 5)
    const k = nz / s.zoom
    s.setViewport(nz, { x: cx - (cx - s.pan.x) * k, y: cy - (cy - s.pan.y) * k })
  }, [zoomRequest.seq])

  // re-fit when the panel drawer opens/closes and resizes the viewport
  useEffect(() => {
    const node = ref.current
    if (!node) return
    let prev = node.clientWidth
    const ro = new ResizeObserver(() => {
      const s = useEditor.getState()
      const next = node.clientWidth
      // keep the page horizontally centered as the viewport resizes
      s.setPan({ x: s.pan.x + (next - prev) / 2, y: s.pan.y })
      prev = next
    })
    ro.observe(node)
    return () => ro.disconnect()
  }, [])

  // ───────────────────────── zoom / pan

  useEffect(() => {
    const node = ref.current
    if (!node) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const s = useEditor.getState()
      if (e.ctrlKey || e.metaKey) {
        const rect = node.getBoundingClientRect()
        const mx = e.clientX - rect.left
        const my = e.clientY - rect.top
        const factor = Math.exp(-e.deltaY * 0.0022)
        const nz = clamp(s.zoom * factor, 0.1, 5)
        const k = nz / s.zoom
        s.setViewport(nz, {
          x: mx - (mx - s.pan.x) * k,
          y: my - (my - s.pan.y) * k,
        })
      } else {
        const dx = e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX
        const dy = e.shiftKey && !e.deltaX ? 0 : e.deltaY
        s.setPan({ x: s.pan.x - dx, y: s.pan.y - dy })
      }
    }
    node.addEventListener('wheel', onWheel, { passive: false })
    return () => node.removeEventListener('wheel', onWheel)
  }, [])

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return
      const t = e.target as HTMLElement
      if (t.isContentEditable || t.tagName === 'INPUT' || t.tagName === 'TEXTAREA') return
      e.preventDefault()
      setSpaceDown(true)
    }
    const up = (e: KeyboardEvent) => {
      if (e.code === 'Space') setSpaceDown(false)
    }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
    }
  }, [])

  // ───────────────────────── selection & movement

  /** id the click should select: top-level unless we've drilled into a group */
  const resolveTarget = (rawId: string): string => {
    const s = useEditor.getState()
    const pg = s.doc.pages[s.pageIndex]
    const top = topLevelAncestorId(pg, rawId)
    if (!top) return rawId
    if (enteredGroup.current === top && rawId !== top) {
      // inside the entered group: select the direct child that contains rawId
      const group = findElement(pg, top)
      if (group?.type === 'group') {
        const containing = group.children.find((c) => {
          const holds = (el: CanvasElement): boolean =>
            el.id === rawId || (el.type === 'group' && el.children.some(holds))
          return holds(c)
        })
        if (containing) return containing.id
      }
    }
    return top
  }

  const beginMove = (e: React.PointerEvent, targetId: string) => {
    const store = useEditor.getState()
    let ids = store.selection.includes(targetId) ? store.selection : [targetId]
    let duplicated = false
    const startPositions = new Map<string, { x: number; y: number }>()
    let snapCandidates: ReturnType<typeof collectSnapCandidates> | null = null
    let startBox: Rect | null = null
    let ancestorRotation = 0

    startDrag(e.nativeEvent, {
      onStart: (ev) => {
        store.beginGesture()
        if (ev.altKey) {
          // alt-drag duplicates and moves the copies
          const pg = store.doc.pages[store.pageIndex]
          const copies = ids
            .map((id) => findElement(pg, id))
            .filter((el): el is CanvasElement => !!el && !el.locked)
            .map((el) => cloneElement(el, 0))
          if (copies.length) {
            store.addElements(copies)
            ids = copies.map((c) => c.id)
            duplicated = true
          }
        }
        const pg = store.doc.pages[store.pageIndex]
        const rects: Rect[] = []
        for (const id of ids) {
          const el = findElement(pg, id)
          if (!el || el.locked) continue
          startPositions.set(id, { x: el.x, y: el.y })
          const place = pagePlacement(pg, id)
          if (place) {
            rects.push(elementAabb({ ...el, x: place.x, y: place.y } as CanvasElement))
            ancestorRotation = place.ancestorRotation
          }
        }
        if (rects.length) startBox = unionRects(rects)
        snapCandidates = collectSnapCandidates(pg, store.doc.width, store.doc.height, new Set(ids))
      },
      onMove: (dx, dy, ev) => {
        if (!startPositions.size) return
        const s = useEditor.getState()
        let pdx = dx / s.zoom
        let pdy = dy / s.zoom
        if (ev.shiftKey) {
          // constrain to dominant axis
          if (Math.abs(pdx) > Math.abs(pdy)) pdy = 0
          else pdx = 0
        }
        if (snapCandidates && startBox && !ev.metaKey) {
          const moved = { ...startBox, x: startBox.x + pdx, y: startBox.y + pdy }
          const snap = snapRect(moved, snapCandidates, SNAP_THRESHOLD / s.zoom)
          pdx += snap.dx
          pdy += snap.dy
          s.setSnapLines(snap.lines)
        }
        const local = deltaToLocal(pdx, pdy, ancestorRotation)
        s.updateElements(
          [...startPositions.keys()],
          (draft) => {
            const sp = startPositions.get(draft.id)
            if (!sp) return
            draft.x = sp.x + local.dx
            draft.y = sp.y + local.dy
          },
          { transient: true },
        )
      },
      onEnd: (moved) => {
        store.endGesture()
        if (!moved && !duplicated) {
          // plain click — selection already handled on pointerdown
        }
      },
    })
  }

  const beginMarquee = (e: React.PointerEvent) => {
    const additive = e.shiftKey
    const store = useEditor.getState()
    const startClient = { x: e.clientX, y: e.clientY }
    const baseSelection = additive ? store.selection : []
    if (!additive) store.clearSelection()
    enteredGroup.current = null

    startDrag(e.nativeEvent, {
      onMove: (_dx, _dy, ev) => {
        const rect = {
          x: Math.min(startClient.x, ev.clientX),
          y: Math.min(startClient.y, ev.clientY),
          width: Math.abs(ev.clientX - startClient.x),
          height: Math.abs(ev.clientY - startClient.y),
        }
        setMarquee(rect)
        const p1 = toPagePoint(rect.x, rect.y)
        const p2 = toPagePoint(rect.x + rect.width, rect.y + rect.height)
        const pageRect = { x: p1.x, y: p1.y, width: p2.x - p1.x, height: p2.y - p1.y }
        const s = useEditor.getState()
        const pg = s.doc.pages[s.pageIndex]
        const hit = pg.elements
          .filter((el) => !el.hidden && !el.locked && rectsIntersect(pageRect, elementAabb(el)))
          .map((el) => el.id)
        s.select([...new Set([...baseSelection, ...hit])])
      },
      onEnd: () => setMarquee(null),
    })
  }

  const beginPan = (e: React.PointerEvent) => {
    const s = useEditor.getState()
    const start = { ...s.pan }
    setPanning(true)
    startDrag(e.nativeEvent, {
      threshold: 0,
      onMove: (dx, dy) => useEditor.getState().setPan({ x: start.x + dx, y: start.y + dy }),
      onEnd: () => setPanning(false),
    })
  }

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button === 1 || (e.button === 0 && spaceDown)) {
      e.preventDefault()
      beginPan(e)
      return
    }
    if (e.button !== 0) return

    const store = useEditor.getState()
    const target = (e.target as HTMLElement).closest('[data-el-id]') as HTMLElement | null

    // commit any text edit session when clicking elsewhere
    if (editingTextId && (!target || target.dataset.elId !== editingTextId)) {
      store.stopTextEdit()
    }
    if (store.croppingId && (!target || target.dataset.elId !== store.croppingId)) {
      store.stopCrop()
      return
    }

    if (!target) {
      beginMarquee(e)
      return
    }

    const id = resolveTarget(target.dataset.elId!)
    const el = findElement(store.doc.pages[store.pageIndex], id)
    if (!el) return

    if (e.shiftKey) {
      store.select([id], { additive: true })
      return
    }
    if (!store.selection.includes(id)) {
      store.select([id])
      if (topLevelAncestorId(store.doc.pages[store.pageIndex], id) === id) {
        enteredGroup.current = null
      }
    }
    if (!el.locked && editingTextId !== id) beginMove(e, id)
  }

  const onDoubleClick = (e: React.MouseEvent) => {
    const store = useEditor.getState()
    const target = (e.target as HTMLElement).closest('[data-el-id]') as HTMLElement | null
    if (!target) return
    const rawId = target.dataset.elId!
    const pg = store.doc.pages[store.pageIndex]
    const topId = topLevelAncestorId(pg, rawId)
    const selectedId = resolveTarget(rawId)
    const el = findElement(pg, selectedId)
    if (!el || el.locked) return

    if (el.type === 'text') {
      store.startTextEdit(el.id)
    } else if (el.type === 'image' && el.src) {
      store.startCrop(el.id)
    } else if (el.type === 'group' && topId === el.id) {
      // drill into the group and select the child under the cursor
      enteredGroup.current = el.id
      const childId = resolveTarget(rawId)
      if (childId !== el.id) store.select([childId])
      else {
        const group = el
        const inner = group.children.find((c) => {
          const holds = (x: CanvasElement): boolean =>
            x.id === rawId || (x.type === 'group' && x.children.some(holds))
          return holds(c)
        })
        if (inner) store.select([inner.id])
      }
    }
  }

  const onHover = (e: React.PointerEvent) => {
    const target = (e.target as HTMLElement).closest('[data-el-id]') as HTMLElement | null
    const id = target ? resolveTarget(target.dataset.elId!) : null
    setHoverId((prev) => (prev === id ? prev : id))
  }

  // ───────────────────────── drop & paste

  const onDrop = async (e: React.DragEvent) => {
    e.preventDefault()
    const store = useEditor.getState()
    const point = toPagePoint(e.clientX, e.clientY)

    const payload = e.dataTransfer.getData('application/x-artboard')
    if (payload) {
      try {
        const data = JSON.parse(payload)
        if (data.kind === 'shape') {
          store.addElements([
            createShape({ shapeId: data.shapeId, x: point.x - 100, y: point.y - 100 }),
          ])
        } else if (data.kind === 'text') {
          store.addElements([createText({ ...data.props, x: point.x - 150, y: point.y - 20 })])
        } else if (data.kind === 'image') {
          store.addElements([
            createImage({
              src: data.src,
              naturalAspect: data.aspect,
              x: point.x - 200,
              y: point.y - 150,
            }),
          ])
        }
        return
      } catch {
        // fall through to file handling
      }
    }

    const files = [...e.dataTransfer.files].filter((f) => f.type.startsWith('image/'))
    for (const file of files) {
      const { src, aspect } = await importImageFile(file)
      const width = 480
      store.addElements([
        createImage({
          src,
          naturalAspect: aspect,
          x: point.x - width / 2,
          y: point.y - width / aspect / 2,
          width,
          height: width / aspect,
        }),
      ])
    }
  }

  useEffect(() => {
    const onPaste = async (e: ClipboardEvent) => {
      const t = e.target as HTMLElement
      if (t.isContentEditable || t.tagName === 'INPUT' || t.tagName === 'TEXTAREA') return
      const store = useEditor.getState()
      const items = e.clipboardData?.items ?? []
      for (const item of items) {
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile()
          if (file) {
            const { src, aspect } = await importImageFile(file)
            const width = 480
            store.addElements([
              createImage({
                src,
                naturalAspect: aspect,
                width,
                height: width / aspect,
                x: 120,
                y: 120,
              }),
            ])
            e.preventDefault()
            return
          }
        }
      }
      // priority: image file (handled above) > internal clipboard > plain text
      if (store.paste()) {
        e.preventDefault()
        return
      }
      const text = e.clipboardData?.getData('text/plain')
      if (text) {
        store.addElements([createText({ text, x: 120, y: 120, width: 420 })])
        e.preventDefault()
      }
    }
    document.addEventListener('paste', onPaste)
    return () => document.removeEventListener('paste', onPaste)
  }, [])

  // ───────────────────────── render bridge (model sync from pure renderers)

  const bridge = useMemo<RenderBridge>(
    () => ({
      editingTextId,
      onTextHeight: (id, height) =>
        useEditor.getState().updateElements([id], { height }, { noHistory: true }),
      onImageAspect: (id, aspect) =>
        useEditor
          .getState()
          .updateElements([id], { naturalAspect: aspect } as Partial<CanvasElement>, {
            noHistory: true,
          }),
      onTextInput: (id, text) =>
        useEditor
          .getState()
          .updateElements([id], { text } as Partial<CanvasElement>, { transient: true }),
    }),
    [editingTextId],
  )

  const hoverPlace = hoverId && !panning ? pagePlacement(page, hoverId) : null
  const showHover =
    hoverPlace && !useEditor.getState().selection.includes(hoverId!) && !marquee && !editingTextId

  const cursor = spaceDown || panning ? (panning ? 'grabbing' : 'grab') : undefined

  return (
    <div
      ref={ref}
      className="oab-viewport"
      style={{ cursor }}
      onPointerDown={onPointerDown}
      onDoubleClick={onDoubleClick}
      onPointerMove={onHover}
      onPointerLeave={() => setHoverId(null)}
      onDragOver={(e) => e.preventDefault()}
      onDrop={onDrop}
    >
      <div
        className="oab-world"
        style={{
          position: 'absolute',
          left: pan.x,
          top: pan.y,
          transform: `scale(${zoom})`,
          transformOrigin: '0 0',
        }}
      >
        <RenderBridgeContext.Provider value={bridge}>
          <div className="oab-page-shell">
            <PageRenderer page={page} width={doc.width} height={doc.height} />
          </div>
        </RenderBridgeContext.Provider>
        {/* snap guides live in page space */}
        {snapLines.map((line, i) => (
          <div
            key={i}
            className="oab-snapline"
            style={
              line.orientation === 'v'
                ? {
                    left: line.position,
                    top: 0,
                    width: 0,
                    height: doc.height,
                    borderLeftWidth: 1.25 / zoom,
                  }
                : {
                    top: line.position,
                    left: 0,
                    height: 0,
                    width: doc.width,
                    borderTopWidth: 1.25 / zoom,
                  }
            }
          />
        ))}
      </div>

      {showHover && hoverPlace && (
        <div
          className="oab-hover-outline"
          style={{
            position: 'absolute',
            left: pan.x + hoverPlace.x * zoom,
            top: pan.y + hoverPlace.y * zoom,
            width: hoverPlace.width * zoom,
            height: hoverPlace.height * zoom,
            transform: hoverPlace.rotation ? `rotate(${hoverPlace.rotation}deg)` : undefined,
          }}
        />
      )}

      <SelectionLayer toPagePoint={toPagePoint} />
      <CropOverlay toPagePoint={toPagePoint} />

      {marquee && (
        <div
          className="oab-marquee"
          style={{
            position: 'fixed',
            left: marquee.x,
            top: marquee.y,
            width: marquee.width,
            height: marquee.height,
          }}
        />
      )}
    </div>
  )
}
