// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { useSyncExternalStore, useState, useRef, useEffect } from 'react'
import { blobToDataUrl, bytesToDataUrl } from '@gladoffice/platform/base64'
import { BooleanNumber } from '@univerjs/core'
import { pastePlainText } from '@gladoffice/ui/pasted-html'
import { openRemoveBackground } from '@gladoffice/cutout'
import { t, getLang } from '../i18n/locale'
import { linkHost } from '../link-host'
import { VisualDeleteButton } from '../VisualDeleteButton'
import { shouldShowVisualDeleteButton } from '../visual-delete-button'
import type { WorkbookVisualObject } from '../../shared/desktop-api'
import type { StructuralJournalOp } from '../edit-journal'
import { shapeTextScaleStyle } from '../shape-text-scale'
import {
  subscribeVisualSelection,
  isSelectedVisual,
  type AnchorMarker,
  trackVisualDrag,
  keptSizes,
  type KeptSize,
  markerFrom,
  walkMarker,
  EMU_PER_PIXEL,
  selectVisual,
  clearVisualSelection,
} from '../visual-state'
import {
  type VisualHost,
  type ChartEditing,
  type UniverWorksheet,
  type ShapeEditChanges,
  shapeTextKeyAction,
} from './install'
import { ImageVisual, OleVisual, SlicerVisual, ShapeVisual } from './shape-image'
import { ChartDates1904 } from './chart-numbers'
import { ChartVisual } from './chart-visual'

/// Anchor-frame pixel size at install time — the shape renderer needs the
/// aspect ratio for preset geometry and Excel's rotated-anchor un-swap.
export interface ShapeFrame {
  readonly width: number
  readonly height: number
}

function WorkbookChart({
  file,
  ...props
}: React.ComponentProps<typeof ChartVisual> & { readonly file: VisualHost }): React.JSX.Element {
  return (
    <ChartDates1904.Provider value={file.date1904 === true}>
      <ChartVisual {...props} />
    </ChartDates1904.Provider>
  )
}

export function WorkbookVisual({
  file,
  visual,
  chartEditing,
  frame,
}: {
  readonly file: VisualHost
  readonly visual: WorkbookVisualObject
  readonly chartEditing?: ChartEditing | undefined
  readonly frame?: ShapeFrame | undefined
}): React.JSX.Element {
  if (visual.kind === 'chart' && visual.chart) {
    return (
      <WorkbookChart
        file={file}
        chart={visual.chart}
        visualId={visual.id}
        chartPath={visual.chartPath}
        chartEditing={chartEditing}
        frame={frame}
      />
    )
  }
  if (visual.kind === 'image') {
    return <ImageVisual file={file} visual={visual} />
  }
  if (visual.kind === 'ole') {
    return <OleVisual file={file} visual={visual} />
  }
  if (visual.kind === 'slicer') {
    return <SlicerVisual visual={visual} />
  }
  return <ShapeVisual file={file} visual={visual} frame={frame} />
}

/// A drag commit tears down and re-registers every float DOM, dropping the
/// browser focus that doubles as the selection state — this hands it back
/// to the moved visual when its replacement mounts.
let pendingFocusId: string | null = null

/// A move commit reinstalls the float ~100ms later; removing the body-level
/// ghost on pointerup would flash the visual back at its old anchor for that
/// window. The ghost is parked here and removed once the replacement mounts;
/// the timer covers rejected edits, where no reinstall ever comes.
let dropGhost: { id: string; ghost: HTMLElement; host: HTMLElement; timer: number } | null = null

function discardDropGhost(): void {
  if (!dropGhost) return
  const { ghost, host, timer } = dropGhost
  dropGhost = null
  clearTimeout(timer)
  ghost.remove()
  host.style.visibility = ''
}

function parkDropGhost(id: string, ghost: HTMLElement, host: HTMLElement): void {
  discardDropGhost()
  dropGhost = { id, ghost, host, timer: window.setTimeout(discardDropGhost, 1200) }
}

function claimDropGhost(id: string, node: HTMLElement): void {
  if (dropGhost?.id !== id) return
  const { ghost, timer } = dropGhost
  dropGhost = null
  clearTimeout(timer)
  // The float container may attach/lay out late (see tryFocus below): keep
  // the preview until the replacement actually paints at the new anchor.
  const settle = (attempts: number): void => {
    if (attempts > 0 && (!node.isConnected || node.getBoundingClientRect().width === 0)) {
      setTimeout(() => settle(attempts - 1), 80)
      return
    }
    requestAnimationFrame(() => requestAnimationFrame(() => ghost.remove()))
  }
  settle(12)
}

function useIsSelected(visualId: string): boolean {
  return useSyncExternalStore(subscribeVisualSelection, () => isSelectedVisual(visualId))
}

const RESIZE_CORNERS = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as const
type ResizeCorner = (typeof RESIZE_CORNERS)[number]

/// RTL mirrors the x-axis: a screen-space handle grabs the opposite logical
/// edge (pair with negating the screen dx).
export const mirrorCornerX = (corner: ResizeCorner): ResizeCorner =>
  (({ nw: 'ne', n: 'n', ne: 'nw', e: 'w', se: 'sw', s: 's', sw: 'se', w: 'e' }) as const)[corner]

const cornerEast = (corner: ResizeCorner): boolean =>
  corner === 'ne' || corner === 'e' || corner === 'se'
const cornerWest = (corner: ResizeCorner): boolean =>
  corner === 'nw' || corner === 'w' || corner === 'sw'
const cornerNorth = (corner: ResizeCorner): boolean =>
  corner === 'nw' || corner === 'n' || corner === 'ne'
const cornerSouth = (corner: ResizeCorner): boolean =>
  corner === 'sw' || corner === 's' || corner === 'se'

/// A picture's corner scales it, as in Excel; an edge stretches it.
export function inProportion(
  corner: ResizeCorner,
  dx: number,
  dy: number,
  { width, height }: ShapeFrame,
): { dx: number; dy: number } {
  if (corner.length < 2) return { dx, dy }
  const east = cornerEast(corner) ? 1 : -1
  const south = cornerSouth(corner) ? 1 : -1
  const byWidth = (east * dx) / width
  const byHeight = (south * dy) / height
  const grown = Math.max(
    Math.abs(byWidth) > Math.abs(byHeight) ? byWidth : byHeight,
    MIN_FRAME_PIXELS / Math.min(width, height) - 1,
  )
  return { dx: east * grown * width, dy: south * grown * height }
}

interface FloatDomLayout {
  readonly width: number
  readonly height: number
  readonly marginX: number
  readonly marginY: number
}

/// Univer's float DOM shaves 2px off every side of the rect it is given
/// (wrapper = rect - 2, inner box = rect - 4 hugging the far corner), so a
/// frame-sized rect draws its content 4px short and `object-fit: contain`
/// shrinks small pictures on both axes. Grow the rect by that inset so the
/// inner box lands exactly on the anchor frame. The inset is CSS px while
/// the layout is sheet px: exact at 100% zoom, within 4px elsewhere.
const FLOAT_DOM_INSET = 2

export function floatDomLayout(frame: FloatDomLayout): FloatDomLayout {
  return {
    width: frame.width + 2 * FLOAT_DOM_INSET,
    height: frame.height + 2 * FLOAT_DOM_INSET,
    marginX: frame.marginX - FLOAT_DOM_INSET,
    marginY: frame.marginY - FLOAT_DOM_INSET,
  }
}
/// Frames smaller than this collapse resize handles into each other.
const MIN_FRAME_PIXELS = 24
/// xlsx sheet limits: drags may leave the data-sized lazy grid (install
/// grows it to the anchor), but never the real spreadsheet bounds.
const XLSX_MAX_COLUMN = 16383
const XLSX_MAX_ROW = 1048575

type Anchor = WorkbookVisualObject['anchor']

/// The corner of the sheet.
export const CORNER: AnchorMarker = { index: 0, offset: 0 }

/// The px of a line; `upTo`: of all lines before one, added up once.
type LineSize = ((index: number) => number) & { readonly upTo: (index: number) => number }
type LineSizes = Record<'row' | 'column', LineSize>

function lineSize(ask: (index: number) => number): LineSize {
  const known: number[] = []
  const sums = [0]
  const size = (index: number) => (known[index] ??= ask(index))
  const upTo = (index: number) => {
    while (sums.length <= index) sums.push(sums.at(-1)! + size(sums.length - 1))
    return sums[index]!
  }
  return Object.assign(size, { upTo })
}

/// What the lines count, each asked once: under a filter Univer takes its time over it.
export function lineSizes(worksheet: UniverWorksheet): Record<'shown' | 'all', LineSizes> {
  const sheet = worksheet.getSheet()
  const all = {
    row: lineSize((index) => Math.max(worksheet.getRowHeight(index), 1)),
    column: lineSize((index) => Math.max(worksheet.getColumnWidth(index), 1)),
  }
  return {
    all,
    shown: {
      row: lineSize((index) => (sheet.getRowVisible(index) ? all.row(index) : 0)),
      column: lineSize((index) => (sheet.getColVisible(index) ? all.column(index) : 0)),
    },
  }
}

/// An anchor's markers and the px each line counts between them: past the data-sized grid's
/// edge the sheet's default, and nothing for a hidden one, as in Excel; only a made-up `to`
/// marker, which holds a size, counts it. An object that does not size or move with its cells
/// ends and starts where its kept size and place do.
export function anchorMarkers(
  worksheet: UniverWorksheet,
  anchor: Anchor,
  sizes: ReturnType<typeof lineSizes> = lineSizes(worksheet),
  /** null: where its own ends are */
  kept: KeptSize | null | undefined = keptSizes.get(anchor),
) {
  const { editAs, explicitTo = false } = anchor
  const { row: rowHeight, column: columnWidth } =
    sizes[explicitTo || editAs !== undefined ? 'shown' : 'all']
  const end = (from: AnchorMarker, own: AnchorMarker, px: typeof rowHeight, size?: number) => {
    const to = clampExplicitTo(own, explicitTo, px)
    if (size === undefined || Math.abs(markerSpan(from, to, px) - size) < 0.5) return to
    return walkMarker(from, size, px, px === rowHeight ? XLSX_MAX_ROW : XLSX_MAX_COLUMN)
  }
  // an offset in a hidden line is nothing either, in both markers of Excel's own files
  const start = (index: number, offset: number, px: typeof rowHeight, place?: number) => {
    const from = clampExplicitTo(markerFrom(index, Math.max(0, offset)), explicitTo, px)
    if (place === undefined || Math.abs(markerSpan(CORNER, from, px) - place) < 0.5) return from
    return walkMarker(CORNER, place, px, px === rowHeight ? XLSX_MAX_ROW : XLSX_MAX_COLUMN)
  }
  const fromX = start(anchor.fromColumn, anchor.fromColumnOffset, columnWidth, kept?.left)
  const fromY = start(anchor.fromRow, anchor.fromRowOffset, rowHeight, kept?.top)
  const ownX = markerFrom(anchor.toColumn, anchor.toColumnOffset)
  const ownY = markerFrom(anchor.toRow, anchor.toRowOffset)
  const toX = end(fromX, ownX, columnWidth, kept?.width)
  const toY = end(fromY, ownY, rowHeight, kept?.height)
  return { columnWidth, rowHeight, fromX, fromY, toX, toY }
}

/// The anchor a save writes for an object whose kept size its own no longer gives, else null.
export function keptAnchor(
  worksheet: UniverWorksheet,
  anchor: Anchor,
  /** what changed the sheet's lines; without it anything may have */
  ops?: readonly StructuralJournalOp[],
): Anchor | null {
  if (!keptSizes.has(anchor) || ops?.every((op) => !reaches(op, anchor))) return null
  const sizes = lineSizes(worksheet)
  const [now, own] = [keptSizes.get(anchor), null].map((kept) => {
    const { fromX, fromY, toX, toY } = anchorMarkers(worksheet, anchor, sizes, kept)
    return { fromX, fromY, toX, toY }
  })
  // its own ends still give the size, also one that the file has past its line
  return JSON.stringify(now) === JSON.stringify(own) ? null : movedAnchor(now!, anchor)
}

/** Whether an operation can change what the lines under an object count, or before a fixed one. */
function reaches(op: StructuralJournalOp, anchor: Anchor): boolean {
  if ('index' in op) return true
  if (!('start' in op)) return false
  const isRow = /row/.test(op.kind)
  const first = isRow ? anchor.fromRow : anchor.fromColumn
  const last = isRow ? anchor.toRow : anchor.toColumn
  return op.start <= last && (anchor.editAs === 'absolute' || op.end >= first)
}

/// The anchor at these markers in place of `was`; null when it is the same.
function movedAnchor(
  { fromX, fromY, toX, toY }: Record<'fromX' | 'fromY' | 'toX' | 'toY', AnchorMarker>,
  was: Anchor,
): Anchor | null {
  const next: Anchor = {
    fromRow: fromY.index,
    fromColumn: fromX.index,
    fromRowOffset: Math.round(fromY.offset * EMU_PER_PIXEL),
    fromColumnOffset: Math.round(fromX.offset * EMU_PER_PIXEL),
    toRow: toY.index,
    toColumn: toX.index,
    toRowOffset: Math.round(toY.offset * EMU_PER_PIXEL),
    toColumnOffset: Math.round(toX.offset * EMU_PER_PIXEL),
    ...(was.editAs ? { editAs: was.editAs } : {}),
  }
  const moved = (Object.keys(next) as (keyof Anchor)[]).some((key) => next[key] !== was[key])
  return moved ? { ...next, explicitTo: true } : null
}

/// A real `<xdr:to>` marker never reaches past its own cell: Excel clamps
/// the offset at the cell edge (broken writers store the picture's full
/// size there, e.g. ClosedXML). Synthesized to markers (oneCellAnchor ext,
/// absoluteAnchor, group children) encode sizes as offsets past the edge
/// and must keep walking, so only explicit-to anchors clamp.
export function clampExplicitTo(
  to: AnchorMarker,
  explicitTo: boolean,
  sizeOf: (index: number) => number,
): AnchorMarker {
  if (!explicitTo || to.offset <= sizeOf(to.index)) return to
  return { index: to.index, offset: sizeOf(to.index) }
}

/// Pixel distance between two markers (negative when `to` sits before `from`).
export function markerSpan(
  from: AnchorMarker,
  to: AnchorMarker,
  sizeOf: (index: number) => number,
): number {
  const span = to.offset - from.offset
  const low = Math.min(from.index, to.index)
  const high = Math.max(from.index, to.index)
  if (low === 0 && 'upTo' in sizeOf) {
    const before = (sizeOf as LineSize).upTo(high)
    return span + (from.index <= to.index ? before : -before)
  }
  let cells = 0
  for (let index = low; index < high; index += 1) cells += sizeOf(index)
  return span + (from.index <= to.index ? cells : -cells)
}

export function EditableShapeVisual({
  file,
  visual,
  worksheet,
  allowText,
  chartEditing,
  onEdit,
  frame,
}: {
  readonly file: VisualHost
  readonly visual: WorkbookVisualObject
  readonly worksheet: UniverWorksheet
  readonly allowText: boolean
  readonly chartEditing?: ChartEditing | undefined
  readonly onEdit: (visualId: string, changes: ShapeEditChanges) => boolean | void
  readonly frame?: ShapeFrame | undefined
}): React.JSX.Element {
  const [drag, setDrag] = useState<{
    mode: 'move' | 'resize'
    corner: ResizeCorner
    startX: number
    startY: number
    dx: number
    dy: number
  } | null>(null)
  const [textEditing, setTextEditing] = useState(false)
  const [chartEditRequest, setChartEditRequest] = useState(0)
  const editorRef = useRef<HTMLDivElement | null>(null)
  const cutoutAbort = useRef<AbortController | null>(null)
  useEffect(() => () => cutoutAbort.current?.abort(), [visual])
  // Remove Background and Edit picture: a modal on the picture, its result one undoable edit
  // Edit picture in a new tab (docs/spec/image-editor.md, Linked tab): the picture, or
  // the modal's with its changes, in a linked tab whose Save replaces it by its id
  const openInTab = (src: string, from?: { blob: Blob; unsaved?: boolean }) => {
    const openLinked = linkHost.openLinked
    if (!openLinked) return
    const id = visual.id
    void import('@gladoffice/ui/linked-picture').then(({ openLinkedPicture }) =>
      openLinkedPicture({
        openLinked,
        src,
        name: t('appPicture'),
        ...(from ? { from } : {}),
        save: async (saved) =>
          onEdit(id, {
            imageDataUrl: bytesToDataUrl(saved.bytes, saved.mimeType || 'image/png'),
          }) === true
            ? 'saved'
            : 'gone',
      }),
    )
  }
  const replacePicture = (
    src: string,
    open: (options: {
      src: string
      lang: () => string
      signal: AbortSignal
    }) => Promise<{ dataUrl: string } | null>,
  ) => {
    cutoutAbort.current?.abort()
    const closed = new AbortController()
    cutoutAbort.current = closed
    void open({ src, lang: getLang, signal: closed.signal }).then((result) => {
      if (result && !closed.signal.aborted) onEdit(visual.id, { imageDataUrl: result.dataUrl })
    })
  }
  // Move previews render as a clone on <body>: the Univer float container is
  // overflow-hidden and pinned to the old anchor, so translating the visual
  // inside it clips everything that leaves the original box.
  const ghostRef = useRef<HTMLDivElement | null>(null)
  const moveDeltaRef = useRef({ dx: 0, dy: 0 })
  const isSelected = useIsSelected(visual.id)
  const isChart = visual.kind === 'chart' && visual.chart !== undefined

  const dragActiveRef = useRef(false)
  const setDragActive = (active: boolean): void => {
    if (dragActiveRef.current === active) return
    dragActiveRef.current = active
    trackVisualDrag(active)
  }

  const removeGhost = (host: HTMLElement | null): void => {
    ghostRef.current?.remove()
    ghostRef.current = null
    if (host) host.style.visibility = ''
  }

  const hostNodeRef = useRef<HTMLElement | null>(null)

  useEffect(() => {
    if (hostNodeRef.current) claimDropGhost(visual.id, hostNodeRef.current)
    return () => {
      ghostRef.current?.remove()
      ghostRef.current = null
      setDragActive(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const commitDrag = (
    mode: 'move' | 'resize',
    screenCorner: ResizeCorner,
    dxRaw: number,
    dyRaw: number,
  ): boolean => {
    const zoom = worksheet.getZoom() || 1
    const config = worksheet.getSheet().getConfig()
    const maxColumn = XLSX_MAX_COLUMN
    const maxRow = XLSX_MAX_ROW
    // Drag from the clamped geometry the user sees, not the raw overflowing
    // offsets — otherwise walkMarker re-expands an explicit-to anchor to its
    // walked size on commit.
    const { columnWidth, rowHeight, ...markers } = anchorMarkers(worksheet, visual.anchor)
    let { fromX, fromY, toX, toY } = markers
    // RTL sheets render mirrored geometry from logical anchors, so a screen
    // drag maps to the opposite logical x-shift and the opposite logical edge.
    const rtl = config.rightToLeft === BooleanNumber.TRUE
    const corner = rtl ? mirrorCornerX(screenCorner) : screenCorner
    const dx = (rtl ? -dxRaw : dxRaw) / zoom
    const dy = dyRaw / zoom
    if (mode === 'move') {
      // Free placement: keep the frame size. The grid edge caps
      // the shift — walk the leading marker first and apply the distance it
      // actually covered to both markers, so a clamped drag cannot shrink
      // the frame.
      const effectiveShift = (
        delta: number,
        from: AnchorMarker,
        to: AnchorMarker,
        sizeOf: (index: number) => number,
        maxIndex: number,
      ): number => {
        if (delta === 0) return 0
        const leading = delta > 0 ? to : from
        return markerSpan(leading, walkMarker(leading, delta, sizeOf, maxIndex), sizeOf)
      }
      const shiftX = effectiveShift(dx, fromX, toX, columnWidth, maxColumn)
      const shiftY = effectiveShift(dy, fromY, toY, rowHeight, maxRow)
      fromX = walkMarker(fromX, shiftX, columnWidth, maxColumn)
      fromY = walkMarker(fromY, shiftY, rowHeight, maxRow)
      toX = walkMarker(toX, shiftX, columnWidth, maxColumn)
      toY = walkMarker(toY, shiftY, rowHeight, maxRow)
    } else {
      // Resize handles: each edge moves its own anchor marker,
      // never past the opposite edge minus the minimum frame.
      if (cornerEast(corner)) {
        toX = walkMarker(toX, dx, columnWidth, maxColumn)
        if (markerSpan(fromX, toX, columnWidth) < MIN_FRAME_PIXELS) {
          toX = walkMarker(fromX, MIN_FRAME_PIXELS, columnWidth, maxColumn)
        }
      } else if (cornerWest(corner)) {
        fromX = walkMarker(fromX, dx, columnWidth, maxColumn)
        if (markerSpan(fromX, toX, columnWidth) < MIN_FRAME_PIXELS) {
          fromX = walkMarker(toX, -MIN_FRAME_PIXELS, columnWidth, maxColumn)
        }
      }
      if (cornerSouth(corner)) {
        toY = walkMarker(toY, dy, rowHeight, maxRow)
        if (markerSpan(fromY, toY, rowHeight) < MIN_FRAME_PIXELS) {
          toY = walkMarker(fromY, MIN_FRAME_PIXELS, rowHeight, maxRow)
        }
      } else if (cornerNorth(corner)) {
        fromY = walkMarker(fromY, dy, rowHeight, maxRow)
        if (markerSpan(fromY, toY, rowHeight) < MIN_FRAME_PIXELS) {
          fromY = walkMarker(toY, -MIN_FRAME_PIXELS, rowHeight, maxRow)
        }
      }
    }
    let frameSize: { width: number; height: number } | undefined
    if (mode === 'resize' && !visual.rotation && visual.frameWidth && visual.frameHeight) {
      // LibreOffice draws a picture that does not size with the cells by its ext, not its anchor
      frameSize = {
        width: Math.max(1, Math.round(markerSpan(fromX, toX, columnWidth) * EMU_PER_PIXEL)),
        height: Math.max(1, Math.round(markerSpan(fromY, toY, rowHeight) * EMU_PER_PIXEL)),
      }
    } else if (mode === 'resize' && visual.rotation && visual.frameWidth && visual.frameHeight) {
      // The dragged box is the shape's new rotated AABB; the file's true
      // frame (xfrm ext) must change with it or the next install re-centers
      // the old AABB and the resize snaps back. Solve the ext whose rotated
      // AABB is the box; near 45° the system is singular, so scale the old
      // ext uniformly to the box's half-perimeter instead.
      const boxWidth = markerSpan(fromX, toX, columnWidth)
      const boxHeight = markerSpan(fromY, toY, rowHeight)
      const radians = (visual.rotation * Math.PI) / 180
      const cos = Math.abs(Math.cos(radians))
      const sin = Math.abs(Math.sin(radians))
      const det = cos * cos - sin * sin
      let extWidth = Math.abs(det) > 0.1 ? (cos * boxWidth - sin * boxHeight) / det : 0
      let extHeight = Math.abs(det) > 0.1 ? (cos * boxHeight - sin * boxWidth) / det : 0
      if (extWidth < MIN_FRAME_PIXELS || extHeight < MIN_FRAME_PIXELS) {
        const oldWidth = visual.frameWidth / EMU_PER_PIXEL
        const oldHeight = visual.frameHeight / EMU_PER_PIXEL
        const scale = Math.max(
          (boxWidth + boxHeight) / ((cos + sin) * (oldWidth + oldHeight)),
          MIN_FRAME_PIXELS / Math.min(oldWidth, oldHeight),
        )
        extWidth = oldWidth * scale
        extHeight = oldHeight * scale
      }
      // Keep the file invariant (anchor = the ext's rotated AABB, shared
      // center): re-derive the markers from the box center.
      const aabbWidth = cos * extWidth + sin * extHeight
      const aabbHeight = sin * extWidth + cos * extHeight
      fromX = walkMarker(fromX, (boxWidth - aabbWidth) / 2, columnWidth, maxColumn)
      fromY = walkMarker(fromY, (boxHeight - aabbHeight) / 2, rowHeight, maxRow)
      toX = walkMarker(fromX, aabbWidth, columnWidth, maxColumn)
      toY = walkMarker(fromY, aabbHeight, rowHeight, maxRow)
      frameSize = {
        width: Math.max(1, Math.round(extWidth * EMU_PER_PIXEL)),
        height: Math.max(1, Math.round(extHeight * EMU_PER_PIXEL)),
      }
    }
    const anchor = movedAnchor({ fromX, fromY, toX, toY }, visual.anchor)
    if (!anchor) return false
    pendingFocusId = visual.id
    onEdit(visual.id, { anchor, ...(frameSize ? { frameSize } : {}) })
    return true
  }

  return (
    <div
      className={`shape-editable${isSelected ? ' selected' : ''}`}
      tabIndex={0}
      ref={(node) => {
        hostNodeRef.current = node
        if (!node || pendingFocusId !== visual.id) return
        pendingFocusId = null
        // The float container may not be attached/laid out yet; retry until
        // focus actually lands. preventScroll: a scroll-into-view here would
        // shift the sheet under the just-dropped visual.
        const tryFocus = (attempts: number): void => {
          node.focus({ preventScroll: true })
          if (document.activeElement !== node && attempts > 0) {
            setTimeout(() => tryFocus(attempts - 1), 80)
          }
        }
        tryFocus(12)
      }}
      onPointerDown={(event) => {
        if (textEditing || event.button !== 0) return
        // Chart editor buttons/inputs keep their own interactions, and so does its colour
        // palette, whose body portal React still bubbles here.
        if (
          (event.target as HTMLElement).closest('button, .chart-editor, .sheets-color-pop-portal')
        )
          return
        const handleCorner = (event.target as HTMLElement).dataset['corner'] as
          ResizeCorner | undefined
        const mode = handleCorner ? ('resize' as const) : ('move' as const)
        event.currentTarget.setPointerCapture(event.pointerId)
        setDragActive(true)
        moveDeltaRef.current = { dx: 0, dy: 0 }
        setDrag({
          mode,
          corner: handleCorner ?? 'se',
          startX: event.clientX,
          startY: event.clientY,
          dx: 0,
          dy: 0,
        })
        event.preventDefault()
        event.stopPropagation()
        // preventScroll: grabbing a half-visible visual must not scroll it
        // into view mid-drag — the sheet would shift under the pointer.
        event.currentTarget.focus({ preventScroll: true })
      }}
      onFocus={() => selectVisual(visual)}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return
        if (event.key === 'Delete' || event.key === 'Backspace') {
          event.preventDefault()
          event.stopPropagation()
          onEdit(visual.id, { remove: true })
          clearVisualSelection(visual.id)
        } else if (event.key === 'Escape') {
          event.preventDefault()
          event.currentTarget.blur()
          clearVisualSelection(visual.id)
        }
      }}
      onPointerMove={(event) => {
        if (!drag) return
        const dx = event.clientX - drag.startX
        const dy = event.clientY - drag.startY
        if (drag.mode === 'resize') {
          const { offsetWidth: width, offsetHeight: height } = event.currentTarget
          setDrag({
            ...drag,
            ...(visual.kind === 'image'
              ? inProportion(drag.corner, dx, dy, { width, height })
              : { dx, dy }),
          })
          return
        }
        // Move: drive the body-level ghost directly, no re-render per event.
        moveDeltaRef.current = { dx, dy }
        const host = event.currentTarget
        if (!ghostRef.current && (Math.abs(dx) > 2 || Math.abs(dy) > 2)) {
          const rect = host.getBoundingClientRect()
          const container = document.createElement('div')
          container.className = 'shape-drag-ghost'
          container.style.left = `${rect.left}px`
          container.style.top = `${rect.top}px`
          container.style.width = `${rect.width}px`
          container.style.height = `${rect.height}px`
          container.appendChild(host.cloneNode(true))
          document.body.appendChild(container)
          // Pointer capture keeps delivering events to the hidden host.
          host.style.visibility = 'hidden'
          ghostRef.current = container
        }
        if (ghostRef.current) {
          ghostRef.current.style.transform = `translate(${dx}px, ${dy}px)`
        }
      }}
      onPointerUp={(event) => {
        if (!drag) return
        const { mode, corner } = drag
        const { dx, dy } = mode === 'move' ? moveDeltaRef.current : drag
        setDrag(null)
        setDragActive(false)
        const committed = (Math.abs(dx) > 2 || Math.abs(dy) > 2) && commitDrag(mode, corner, dx, dy)
        if (committed && ghostRef.current) {
          parkDropGhost(visual.id, ghostRef.current, event.currentTarget)
          ghostRef.current = null
        } else {
          removeGhost(event.currentTarget)
        }
      }}
      onPointerCancel={(event) => {
        removeGhost(event.currentTarget)
        setDrag(null)
        setDragActive(false)
      }}
      onDoubleClick={
        allowText
          ? () => setTextEditing(true)
          : isChart
            ? (event) => {
                if ((event.target as HTMLElement).closest('button, .chart-editor')) return
                setChartEditRequest((count) => count + 1)
              }
            : undefined
      }
      data-tip={
        textEditing
          ? undefined
          : allowText
            ? t('appVisualHintText')
            : isChart
              ? t('appVisualHintEdit')
              : t('appVisualHint')
      }
    >
      {visual.kind === 'chart' && visual.chart ? (
        <WorkbookChart
          file={file}
          chart={visual.chart}
          visualId={visual.id}
          chartPath={visual.chartPath}
          chartEditing={chartEditing}
          frame={frame}
          onRemove={() => {
            onEdit(visual.id, { remove: true })
            clearVisualSelection(visual.id)
          }}
          openEditorSignal={chartEditRequest}
        />
      ) : visual.kind === 'image' ? (
        <ImageVisual
          file={file}
          visual={visual}
          onRemoveBackground={(src) => replacePicture(src, openRemoveBackground)}
          onEditPicture={(src) =>
            replacePicture(src, async (options) => {
              const { openImageEditor } = await import('@gladoffice/image-editor')
              const result = await openImageEditor(
                linkHost.openLinked ? { ...options, openInTab: t('appOpenInNewTab') } : options,
              )
              if (result?.newTab) {
                openInTab(src, result)
                return null
              }
              return result && { dataUrl: await blobToDataUrl(result.blob) }
            })
          }
          onPlaceInCell={(url) => {
            const { fromRow: row, fromColumn: column } = visual.anchor
            onEdit(visual.id, { intoCell: { sheetId: visual.sheetId, row, column, url } })
          }}
          {...(linkHost.openLinked ? { onEditPictureInTab: (src: string) => openInTab(src) } : {})}
        />
      ) : (
        <ShapeVisual
          file={file}
          visual={textEditing ? { ...visual, text: '' } : visual}
          frame={frame}
        />
      )}
      {shouldShowVisualDeleteButton({ selected: isSelected, textEditing }) && (
        <VisualDeleteButton
          hostRef={hostNodeRef}
          worksheet={worksheet}
          label={t('appDeleteVisualTitle')}
          onDelete={() => onEdit(visual.id, { remove: true })}
        />
      )}
      {textEditing && (
        <div
          className="shape-text-editor"
          style={shapeTextScaleStyle(frame?.width)}
          contentEditable
          suppressContentEditableWarning
          role="textbox"
          // the text only: the browser's own paste would put the clipboard's HTML,
          // remote pictures included, into the page
          onPaste={(event) => pastePlainText(event.nativeEvent)}
          ref={(node) => {
            if (!node || editorRef.current === node) return
            editorRef.current = node
            node.textContent = visual.text ?? ''
            node.focus()
            const selection = window.getSelection()
            const range = document.createRange()
            range.selectNodeContents(node)
            selection?.removeAllRanges()
            selection?.addRange(range)
          }}
          onBlur={() => {
            const next = editorRef.current?.textContent ?? ''
            editorRef.current = null
            setTextEditing(false)
            if (next !== (visual.text ?? '')) onEdit(visual.id, { text: next })
          }}
          onKeyDown={(event) => {
            const action = shapeTextKeyAction(event.nativeEvent)
            if (!action) return
            event.preventDefault()
            if (action === 'cancel' && editorRef.current)
              editorRef.current.textContent = visual.text ?? ''
            event.currentTarget.blur()
          }}
        />
      )}
      {drag?.mode === 'resize' && (
        <div
          className="shape-resize-outline"
          style={{
            left: cornerWest(drag.corner) ? drag.dx : 0,
            top: cornerNorth(drag.corner) ? drag.dy : 0,
            width: cornerEast(drag.corner)
              ? `calc(100% + ${drag.dx}px)`
              : cornerWest(drag.corner)
                ? `calc(100% - ${drag.dx}px)`
                : '100%',
            height: cornerSouth(drag.corner)
              ? `calc(100% + ${drag.dy}px)`
              : cornerNorth(drag.corner)
                ? `calc(100% - ${drag.dy}px)`
                : '100%',
          }}
        />
      )}
      {!textEditing &&
        RESIZE_CORNERS.map((corner) => (
          <span
            key={corner}
            className={`shape-handle handle-${corner}${corner === 'se' ? ' shape-resize-handle' : ''}`}
            data-handle="resize"
            data-corner={corner}
          />
        ))}
    </div>
  )
}
