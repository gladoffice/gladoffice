// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * Word-parity shape draw mode: picking a shape in the ribbon gallery arms a
 * crosshair on the document instead of inserting immediately. A single click
 * inserts Word's predefined 1x1 inch shape at the click point; a drag draws a
 * custom-size one (holding Shift constrains it to a square, releasing Shift
 * frees it again, Esc cancels). The shape lands where it was drawn through the
 * same floating-object posOffset attrs the move handle uses.
 */
import type { Editor } from '@tiptap/core'
import { listenForShapeDraw, shapeClipCss, type DrawRectPx } from '@gladoffice/ui/shape-clip'
import { LINE_KINDS } from '@gladoffice/docx-engine'
import { isStraightLineKind, shapeBackgroundImage } from './shape-svg'

const EMU_PER_PX = 9525
/** Word's predefined single-click insert size: 1x1 inch. */
export const DEFAULT_SHAPE_EMU = 914400

/**
 * Viewport y where the inserted box's top edge should land. Straight lines
 * collapse to Word's 12px grab band with the stroke at its vertical center,
 * while the ghost previewed the stroke at the drag rect's vertical center —
 * so the band is centered on that line instead of pinned to rect.y.
 */
export function commitTargetY(
  rect: DrawRectPx,
  boxHeightPx: number,
  straightLine: boolean,
): number {
  return straightLine ? rect.y + rect.h / 2 - boxHeightPx / 2 : rect.y
}

/** Drawn rect (viewport px) → shape extent in EMU, floored at 1px so the OOXML stays valid. */
export function drawRectToEmu(
  rect: DrawRectPx,
  zoom: number,
): { widthEmu: number; heightEmu: number } {
  return {
    widthEmu: Math.max(EMU_PER_PX, Math.round((rect.w / zoom) * EMU_PER_PX)),
    heightEmu: Math.max(EMU_PER_PX, Math.round((rect.h / zoom) * EMU_PER_PX)),
  }
}

/**
 * The active-mode cancel lives on window (not module scope): dev HMR swaps the
 * module while a mode is armed, and the stale instance's DOM listeners must
 * still be torn down by the replacement before it arms its own.
 */
const CANCEL_KEY = '__shapeDrawCancel'
// Lazy: keeps the module importable from node-env test suites (no window there)
const cancelStore = (): Record<string, (() => void) | undefined> =>
  window as unknown as Record<string, (() => void) | undefined>
const activeCancel = () => cancelStore()[CANCEL_KEY]

export interface DrawSizeEmu {
  widthEmu: number
  heightEmu: number
}

/** Size the gesture inserts: the caller's predefined size on a click, the drawn rect on a drag. */
export function commitSizeEmu(
  rect: DrawRectPx,
  isClick: boolean,
  zoom: number,
  clickSize: DrawSizeEmu = { widthEmu: DEFAULT_SHAPE_EMU, heightEmu: DEFAULT_SHAPE_EMU },
): DrawSizeEmu {
  return isClick ? clickSize : drawRectToEmu(rect, zoom)
}

export interface ShapeDrawOptions {
  /** The owning document session must still be active before commit and placement. */
  isCurrent?: () => boolean
  /** Single-click insert size (default: Word's 1x1 inch shape). */
  clickSize?: DrawSizeEmu
  /** Ghost colors previewing what the gesture inserts (default: the Office-blue shape). */
  ghost?: { fill: string; border: string }
  /** Runs once the inserted node sits at its drawn spot (text boxes focus their editor here). */
  onInserted?: (pos: number) => void
}

/**
 * Arm the crosshair draw mode on the editor. `insert` performs the actual
 * insertion (widthEmu/heightEmu size, optionally at an explicit doc position)
 * and returns the inserted node's position for the post-insert placement fix.
 * Re-arming (picking another shape) cancels the previous mode.
 */
export function startShapeDrawMode(
  editor: Editor,
  prst: string,
  insert: (opts: { widthEmu: number; heightEmu: number; atPos?: number }) => number | null,
  options?: ShapeDrawOptions,
): () => void {
  activeCancel()?.()
  let cancelled = false
  let cleaned = false
  const current = () =>
    !cancelled && !editor.isDestroyed && editor.isEditable && (options?.isCurrent?.() ?? true)
  if (!current()) return () => {}
  const view = editor.view
  const dom = view.dom as HTMLElement
  dom.classList.add('doc-shape-drawing')

  let ghost: HTMLDivElement | null = null

  // Same zoom handling as the floating-object drag plugin
  const zoomOf = () => {
    const el = document.querySelector('.doc-zoom') as HTMLElement | null
    return el ? parseFloat(getComputedStyle(el).zoom || '1') || 1 : 1
  }

  const isLine = prst in LINE_KINDS

  const updateGhost = (r: DrawRectPx) => {
    if (!ghost) {
      ghost = document.createElement('div')
      ghost.style.position = 'fixed'
      ghost.style.zIndex = '9999'
      ghost.style.pointerEvents = 'none'
      if (!isLine) {
        // Ghost of the shape the gesture will insert (Office blue unless told otherwise)
        ghost.style.background = options?.ghost?.fill ?? 'rgba(68,114,196,0.45)'
        ghost.style.border = `1px solid ${options?.ghost?.border ?? '#2F5496'}`
      }
      ghost.style.boxSizing = 'border-box'
      document.body.appendChild(ghost)
    }
    if (isLine) {
      // Stroke-only preview of the line/connector the gesture will insert
      // (straight kinds land level, so the ghost draws them level too)
      const image = shapeBackgroundImage(
        prst,
        Math.max(8, r.w),
        Math.max(8, r.h),
        undefined,
        '000000',
      )
      ghost.style.backgroundImage = image ?? ''
      ghost.style.backgroundSize = '100% 100%'
      ghost.style.backgroundRepeat = 'no-repeat'
    } else {
      // Recomputed per move: path()-clipped presets are size-dependent
      const clip = shapeClipCss(prst, r.w, r.h)
      ghost.style.clipPath = clip?.clipPath ?? ''
      ghost.style.borderRadius = clip?.borderRadius ?? ''
    }
    ghost.style.left = `${r.x}px`
    ghost.style.top = `${r.y}px`
    ghost.style.width = `${r.w}px`
    ghost.style.height = `${r.h}px`
  }

  const commit = (rect: DrawRectPx, isClick: boolean) => {
    if (!current()) return
    const zoom = zoomOf()
    const { widthEmu, heightEmu } = commitSizeEmu(rect, isClick, zoom, options?.clickSize)
    // Anchor at the top-level block under the gesture origin (caret position otherwise)
    const found = view.posAtCoords({ left: rect.x, top: rect.y })
    let atPos: number | undefined
    if (found) {
      const $p = view.state.doc.resolve(found.pos)
      atPos = $p.depth > 0 ? $p.after(1) : found.pos
    }
    const insertedAt = insert({ widthEmu, heightEmu, atPos })
    if (insertedAt == null) return
    // Two frames so the page layout settles, then nudge the floating shape onto
    // the drawn spot — identical posOffset semantics to dragging the move handle.
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        if (!current()) return
        const node = view.state.doc.nodeAt(insertedAt)
        if (!node || node.type.name !== 'docProtected' || !Array.isArray(node.attrs.textboxes))
          return
        const wrapper = view.nodeDOM(insertedAt) as HTMLElement | null
        const box = wrapper?.querySelector('.doc-textbox') as HTMLElement | null
        if (!box) return
        const at = box.getBoundingClientRect()
        const dx = (rect.x - at.left) / zoom
        const dy = (commitTargetY(rect, at.height, isStraightLineKind(prst)) - at.top) / zoom
        if (Math.abs(dx) >= 1 || Math.abs(dy) >= 1) {
          view.dispatch(
            view.state.tr.setNodeMarkup(insertedAt, undefined, {
              ...node.attrs,
              imageWrap: node.attrs.imageWrap ?? 'square-left',
              imageOffsetXEmu:
                Number(node.attrs.imageOffsetXEmu ?? 0) + Math.round(dx * EMU_PER_PX),
              imageOffsetYEmu:
                Number(node.attrs.imageOffsetYEmu ?? 0) + Math.round(dy * EMU_PER_PX),
              imagePosH: null,
              imagePosV: null,
            }),
          )
        }
        options?.onInserted?.(insertedAt)
      }),
    )
  }

  const cleanup = () => {
    if (cleaned) return
    cleaned = true
    if (cancelStore()[CANCEL_KEY] === cancel) delete cancelStore()[CANCEL_KEY]
    dom.classList.remove('doc-shape-drawing')
    stopListening()
    ghost?.remove()
    ghost = null
  }

  const cancel = () => {
    cancelled = true
    cleanup()
  }

  const stopListening = listenForShapeDraw(dom, window, {
    isCurrent: current,
    preview: updateGhost,
    finish(rect, isClick) {
      cleanup()
      commit(rect, isClick)
    },
    cancel,
  })
  cancelStore()[CANCEL_KEY] = cancel
  return cancel
}
