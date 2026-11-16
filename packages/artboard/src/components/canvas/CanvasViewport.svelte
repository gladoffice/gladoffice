<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import { cellBoxes, cellId, parseCellId } from '../../utils/table'
  import { isEditableTarget } from '@gladoffice/ui/editable-target'
  import { untrack } from 'svelte'
  import type { Attachment } from 'svelte/attachments'
  import { editor, findElement, FIT_MARGIN } from '../../store/editorStore.svelte'
  import { isVideo } from '../../video/model'
  import { t } from '../../i18n'
  import { createImage, createText, cloneElement, createShape } from '../../utils/factory'
  import { elementAabb, rectsIntersect, unionRects, clamp, type Rect } from '../../utils/geometry'
  import { collectSnapCandidates, snapRect } from '../../utils/snapping'
  import { pagePlacement, deltaToLocal } from '../../utils/transform'
  import { clickTarget, doubleClick, enteredGroup } from '../../utils/deep-select'
  import { IS_MAC } from '@gladoffice/i18n'
  import { cancelAllDrags, startDrag } from '../../utils/drag'
  import { importImageFile, importLottieFile } from '../../export/images'
  import { isJsonFile, isSvgFile } from '../../media/artwork'
  import type { CanvasElement } from '../../types'
  import { pageHeight } from '../../utils/pages'
  import { resolveKind } from '../../export/html/kind'
  import { setRenderBridge } from './bridge'
  import { providePrompts } from './prompts'
  import { provideEmbedLive } from '../../embed/preview.svelte'
  import { startOrbit } from '../../model3d/ui.svelte'
  import { alignText, indentText, stepFont, toggleText } from '../toolbar/textStyle'
  import { clickToolbar, openCanvasMenu, openTextMenu } from './contextMenu'
  import { insertElements, nextPlaceholder, withDefaultShape } from '../actions'
  import { errorToast, toast } from '../overlays.svelte'
  import { mediaFromFile, mediaTypeOf } from '../../media/import'
  import { getEditorConfig } from '../config'
  import { ui } from '../uiState.svelte'
  import { shapeSize } from '../actions'
  import { clickedBox, drawnBox } from './drawShape'
  import { viewportCursor } from './cursor'
  import { inkShape, touchesInk, type Pen } from '../../utils/ink'
  import CropOverlay from './CropOverlay.svelte'
  import PointsOverlay from './PointsOverlay.svelte'
  import GridAndRuler from './GridAndRuler.svelte'
  import GuidesLayer from './GuidesLayer.svelte'
  import CommentBadges from './CommentBadges.svelte'
  import PageRenderer from './PageRenderer.svelte'
  import { batcher, nextFrame } from './frameBatch'
  import PlaceholderUpload from './PlaceholderUpload.svelte'
  import SelectionLayer from './SelectionLayer.svelte'
  import AnnotateLayer from '../../annotate/AnnotateLayer.svelte'
  import { preview } from '../responsive/preview.svelte'
  import { beginFlowMove, flowMove, reordersOnDrag } from './flowMove.svelte'
  import { inAutoLayout } from '../responsive/ops'
  import { guardMiddlePaste } from './middlePaste'
  import { GLAD_CLIPBOARD, pasteRoute } from '../../slides/paste-route'
  import {
    IMAGE_DRAG_MIME,
    fillPlaceholder,
    isImagePlaceholder,
    pickAndFillImage,
    placeAssetFile,
    selectedPlaceholderId,
  } from './placeholders'
  import { DRAG_MIME } from '../panels/dragData'

  const SNAP_THRESHOLD = 6 // screen px
  /** the host saves what Save as Picture makes */
  const config = getEditorConfig()

  let node = $state<HTMLDivElement>()
  let marquee = $state<Rect | null>(null)
  /** the marquee is the outline of a shape being drawn */
  let drawing = $state(false)
  /** the stroke being drawn with a pen, in screen px */
  let inking = $state<{ points: string; pen: Pen } | null>(null)
  let hoverId = $state<string | null>(null)
  /** placeholder image under an in-progress image drag — the drop fills it */
  let dropTargetId = $state<string | null>(null)
  let spaceDown = $state(false)
  let panning = $state(false)
  /** the selection before each of the last two presses: a double-click reads the one before
   *  its first click (a pointerdown's detail is always 0, so presses are not counted) */
  let beforePresses: [readonly string[], readonly string[]] = [[], []]

  const page = $derived(editor.page)
  /** the heights the text boxes measured in one render or frame, written as one change */
  const storeHeight = batcher<number>((heights) =>
    editor.updateElements(
      [...heights.keys()],
      (el, id) => {
        el.height = heights.get(id)!
      },
      { noHistory: true },
    ),
  )
  const previewHeight = batcher<number>((heights) => preview.noteHeights(heights))
  /** the pictures that loaded in one task, their natural aspects written as one change */
  const storeAspect = batcher<number>(
    (aspects) =>
      editor.updateElements(
        [...aspects.keys()],
        (el, id) => {
          if (el.type === 'image') el.naturalAspect = aspects.get(id)!
        },
        { noHistory: true },
      ),
    nextFrame,
  )
  const currentHeight = $derived(pageHeight(editor.doc, page))

  // empty placeholders show their prompt here, except the one being typed into
  providePrompts((id) => editor.editingTextId !== id)
  provideEmbedLive('canvas')

  setRenderBridge({
    // PowerPoint's Ctrl+Enter: the next placeholder down the slide, else a new slide
    onTextNext: (id) => nextPlaceholder(id),
    get editingTextId() {
      return editor.editingTextId
    },
    get textRevision() {
      return editor.textRevision
    },
    get textSelection() {
      const s = editor.textSelection
      return s && s.id === editor.editingTextId ? s : null
    },
    // at a preview width the measured height is the preview's, never the stored design's
    onTextHeight: (id, height) =>
      preview.active ? previewHeight(id, height) : storeHeight(id, height),
    measuresWhileEditing: (id) => inAutoLayout(editor.page, id, preview.bp),
    onTextFit: (id, fit) =>
      editor.updateElements(
        [id],
        (el) => {
          if (el.type !== 'text') return
          if (fit.fontScale < 1) el.fontScale = fit.fontScale
          else delete el.fontScale
          if (fit.lnSpcReduction) el.lnSpcReduction = fit.lnSpcReduction
          else delete el.lnSpcReduction
        },
        { noHistory: true },
      ),
    takeTextFitCheck: (id) => editor.takeTextFitCheck(id),
    onImageAspect: (id, aspect) => storeAspect(id, aspect),
    onTextInput: (id, paragraphs) => editor.setEditedText(id, paragraphs),
    onTextSelection: (id, range) => {
      const s = editor.textSelection
      if (s?.id !== id || s.start !== range.start || s.end !== range.end)
        editor.textSelection = { id, ...range }
    },
    onTextToggle: (id, style) => {
      const el = findElement(editor.page, id) ?? editor.cellTextOf(id)
      if (el?.type === 'text') toggleText([id], el, style)
    },
    onTextFontStep: (id, dir) => stepFont([id], dir),
    // the store steps through the edit session first (docs/spec/editors.md, Rich text)
    onTextHistory: (redo) => (redo ? editor.redo() : editor.undo()),
    // the Link popover for the selected text, as the text's context menu opens it
    onTextLink: () => clickToolbar('link'),
    onTextParagraph: (id, command) => {
      if ('align' in command) alignText([id], command.align)
      else indentText([id], command.indent)
    },
    onTextTab: (id, back) => {
      // Tab and Shift+Tab move between the cells of a table
      const cell = parseCellId(id)
      const table = cell && findElement(editor.page, cell.tableId)
      if (!cell || table?.type !== 'table') return false
      const boxes = cellBoxes(table)
      const at = boxes.findIndex((b) => b.row === cell.row && b.col === cell.col)
      const next = boxes[(at + (back ? boxes.length - 1 : 1)) % boxes.length]
      if (!next) return false
      editor.stopTextEdit()
      editor.startTextEdit(cellId(table.id, next.row, next.col))
      return true
    },
  })

  const toPagePoint = (clientX: number, clientY: number) => {
    const rect = node!.getBoundingClientRect()
    return {
      x: (clientX - rect.left - editor.pan.x) / editor.zoom,
      y: (clientY - rect.top - editor.pan.y) / editor.zoom,
    }
  }

  // ───────────────────────── viewport size, fit & center

  $effect(() => {
    const el = node
    if (!el) return
    let prev = el.clientWidth
    editor.viewportSize = { width: el.clientWidth, height: el.clientHeight }
    const ro = new ResizeObserver(() => {
      const fitted = editor.isFitted()
      editor.viewportSize = { width: el.clientWidth, height: el.clientHeight }
      // a canvas nobody zoomed or scrolled fits the new size (a panel or the notes opened);
      // else the page stays horizontally centred as the viewport resizes (panel drawer)
      if (fitted && !preview.active) editor.fit(editor.fitMode)
      else editor.pan = { x: editor.pan.x + (el.clientWidth - prev) / 2, y: editor.pan.y }
      prev = el.clientWidth
    })
    ro.observe(el)
    return () => ro.disconnect()
  })

  // fit whenever another document, page or document size comes up. Only these values: the
  // doc object is new after every edit, and a page that grows or shrinks as it is edited (a
  // hugging website page) keeps its zoom and scroll, so no edit moves the canvas. Another
  // slide of the same deck keeps the deck's view (a fit, or the zoom; editor.showPage)
  const docKey = $derived(`${editor.doc.id} ${editor.doc.width} ${editor.doc.height}`)
  const pageKey = $derived(page?.id)
  let shownDocKey = ''
  $effect(() => {
    const doc = docKey
    void pageKey
    untrack(() => {
      const sameDeck = doc === shownDocKey && resolveKind(editor.doc) === 'deck'
      shownDocKey = doc
      // a preview width keeps its own fit (the stored height is the desktop's)
      if (preview.active) return
      if (sameDeck) editor.showPage()
      else editor.fit()
    })
  })

  // another document opens at its own width; a preview width keeps the page centred
  const docId = $derived(editor.doc.id)
  $effect(() => {
    void docId
    untrack(() => preview.reset())
  })
  $effect(() => {
    const w = preview.width
    const fit = preview.fitTick
    untrack(() => {
      const vw = editor.viewportSize.width
      if (!vw) return
      if (fit !== lastFit) {
        lastFit = fit
        const h = preview.height
        if (!preview.active && !h) return editor.fit()
        // the frame fits: its width, and its viewport's height when it has one
        const vh = editor.viewportSize.height - FIT_MARGIN * 2
        const z = Math.min(1, (vw - FIT_MARGIN * 2) / w, h ? vh / h : Infinity)
        editor.setViewport(z, { x: 0, y: FIT_MARGIN })
      }
      editor.pan = { x: (vw - w * editor.zoom) / 2, y: editor.pan.y }
    })
  })
  let lastFit = 0
  const shownWidth = $derived(preview.active ? preview.width : editor.doc.width)
  const shownHeight = $derived(preview.layout?.height ?? currentHeight)
  const shownPage = $derived(preview.layout?.page ?? page)

  // ───────────────────────── zoom / pan

  const wheel: Attachment<HTMLDivElement> = (el) => {
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      if (e.ctrlKey || e.metaKey) {
        const rect = el.getBoundingClientRect()
        editor.zoomBy(Math.exp(-e.deltaY * 0.0022), {
          x: e.clientX - rect.left,
          y: e.clientY - rect.top,
        })
        return
      }
      const dx = e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX
      const dy = e.shiftKey && !e.deltaX ? 0 : e.deltaY
      let y = editor.pan.y - dy
      // a page taller than the viewport scrolls like a document: stop at its ends
      const ph = pageHeight(editor.doc, editor.page) * editor.zoom
      const vh = el.clientHeight
      if (ph > vh - FIT_MARGIN * 2) y = clamp(y, vh - ph - FIT_MARGIN, FIT_MARGIN)
      editor.pan = { x: editor.pan.x - dx, y }
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }

  // ───────────────────────── selection & movement

  /** the group the selection is inside (docs/spec/editors.md, Selecting inside groups) */
  const scope = $derived(enteredGroup(page, editor.selection)?.id ?? null)

  /** Ctrl/⌘ picks the deepest element (⌘ on a Mac, where Ctrl+click is the context menu) */
  const deepKey = (e: MouseEvent | KeyboardEvent) => e.metaKey || (e.ctrlKey && !IS_MAC)

  /** id a click on `rawId` selects at the entered group's level; null: empty space */
  const resolveTarget = (rawId: string, deep = false): string | null =>
    clickTarget(editor.page, rawId, scope, deep)

  const targetOf = (e: Event) =>
    (e.target as HTMLElement).closest<HTMLElement>('[data-el-id]')?.dataset.elId ?? null

  /**
   * The elements a move drags, each on its own compositor layer while it moves: the page
   * around them is then not redrawn at every step (docs/spec/editors.md, Canvas performance).
   * Returns the undo.
   */
  const liftForMove = (ids: Iterable<string>): (() => void) => {
    const nodes = [...ids].flatMap((id) => [
      ...(node?.querySelectorAll<HTMLElement>(
        `.artboard-page-shell [data-el-id="${CSS.escape(id)}"]`,
      ) ?? []),
    ])
    for (const n of nodes) n.style.willChange = 'transform'
    return () => {
      for (const n of nodes) n.style.willChange = ''
    }
  }

  const beginMove = (e: PointerEvent, targetId: string) => {
    let ids = editor.selection.includes(targetId) ? editor.selection : [targetId]
    const startPositions = new Map<string, { x: number; y: number }>()
    let drop = () => {}
    let snapCandidates: ReturnType<typeof collectSnapCandidates> | null = null
    let startBox: Rect | null = null
    let ancestorRotation = 0

    startDrag(e, {
      onStart: (ev) => {
        editor.beginGesture()
        if (ev.altKey) {
          // alt-drag duplicates and moves the copies
          const copies = ids
            .map((id) => findElement(editor.page, id))
            .filter((el): el is CanvasElement => !!el && !el.locked)
            .map((el) => cloneElement(el, 0))
          if (copies.length) {
            editor.addElements(copies)
            ids = copies.map((c) => c.id)
          }
        }
        const pg = editor.page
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
        drop = liftForMove(startPositions.keys())
        // a connector moved without the elements it joins lets go of them (PowerPoint)
        const moving = new Set(ids)
        const lets = (end?: { id: string }) => !!end && !moving.has(end.id)
        const loose = ids.filter((id) => {
          const el = findElement(pg, id)
          return el?.type === 'line' && (lets(el.connector?.start) || lets(el.connector?.end))
        })
        if (loose.length)
          editor.updateElements(
            loose,
            (d) => {
              if (d.type !== 'line' || !d.connector) return
              if (lets(d.connector.start)) delete d.connector.start
              if (lets(d.connector.end)) delete d.connector.end
            },
            { transient: true },
          )
        snapCandidates = collectSnapCandidates(
          pg,
          editor.doc.width,
          pageHeight(editor.doc, pg),
          new Set(ids),
          ui.guides ? editor.doc.guides : [],
        )
      },
      onMove: (dx, dy, ev) => {
        if (!startPositions.size) return
        let pdx = dx / editor.zoom
        let pdy = dy / editor.zoom
        if (ev.shiftKey) {
          // constrain to dominant axis
          if (Math.abs(pdx) > Math.abs(pdy)) pdy = 0
          else pdx = 0
        }
        if (snapCandidates && startBox && !ev.metaKey) {
          const moved = { ...startBox, x: startBox.x + pdx, y: startBox.y + pdy }
          const snap = snapRect(moved, snapCandidates, SNAP_THRESHOLD / editor.zoom)
          pdx += snap.dx
          pdy += snap.dy
          editor.snapLines = snap.lines
        }
        const local = deltaToLocal(pdx, pdy, ancestorRotation)
        editor.updateElements(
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
      onEnd: (moved, ev) => {
        drop()
        editor.endGesture()
        if (!moved && ids.length === 1) clickPlaceholder(targetId, ev)
      },
    })
  }

  /** a click on an empty placeholder starts typing in it, as in PowerPoint */
  const clickPlaceholder = (id: string, ev: PointerEvent) => {
    const el = findElement(editor.page, id)
    if (
      ev.type === 'pointerup' &&
      el?.type === 'text' &&
      el.placeholder &&
      !el.text &&
      !el.locked &&
      !el.field
    )
      editor.startTextEdit(id)
  }

  const beginMarquee = (e: PointerEvent) => {
    const additive = e.shiftKey
    const start = { x: e.clientX, y: e.clientY }
    const baseSelection = additive ? editor.selection : []
    if (!additive) editor.clearSelection()

    startDrag(e, {
      onMove: (_dx, _dy, ev) => {
        const rect = {
          x: Math.min(start.x, ev.clientX),
          y: Math.min(start.y, ev.clientY),
          width: Math.abs(ev.clientX - start.x),
          height: Math.abs(ev.clientY - start.y),
        }
        marquee = rect
        const p1 = toPagePoint(rect.x, rect.y)
        const p2 = toPagePoint(rect.x + rect.width, rect.y + rect.height)
        const pageRect = { x: p1.x, y: p1.y, width: p2.x - p1.x, height: p2.y - p1.y }
        const hit = editor.page.elements
          .filter((el) => !el.hidden && !el.locked && rectsIntersect(pageRect, elementAabb(el)))
          .map((el) => el.id)
        editor.select([...new Set([...baseSelection, ...hit])])
      },
      onEnd: () => (marquee = null),
    })
  }

  /** Insert › Shapes, armed: the drag draws the shape (a click places the default size) */
  const beginDraw = (e: PointerEvent, shapeId: string) => {
    const start = toPagePoint(e.clientX, e.clientY)
    const from = { x: e.clientX, y: e.clientY }
    startDrag(e, {
      onMove: (_dx, _dy, ev) => {
        const box = drawnBox(from, { x: ev.clientX, y: ev.clientY }, ev.shiftKey)
        marquee = box
        drawing = true
      },
      onEnd: (moved, ev) => {
        marquee = null
        drawing = false
        ui.drawShape = null
        const box = moved
          ? drawnBox(start, toPagePoint(ev.clientX, ev.clientY), ev.shiftKey)
          : clickedBox(start, shapeSize())
        editor.addElements([withDefaultShape(createShape({ shapeId, ...box }))])
      },
    })
  }

  /** Draw tab: the pen's stroke becomes an ink shape when it lifts */
  const beginInk = (e: PointerEvent, pen: Pen) => {
    const points = [toPagePoint(e.clientX, e.clientY)]
    const screen = [`${e.clientX},${e.clientY}`]
    inking = { points: screen.join(' '), pen }
    startDrag(e, {
      threshold: 0,
      onMove: (_dx, _dy, ev) => {
        points.push(toPagePoint(ev.clientX, ev.clientY))
        screen.push(`${ev.clientX},${ev.clientY}`)
        inking = { points: screen.join(' '), pen }
      },
      onEnd: () => {
        inking = null
        editor.addElements([createShape(inkShape(points, pen))], { select: false })
      },
    })
  }

  /** Draw tab: the eraser removes the ink strokes it passes over (one undo step) */
  const beginErase = (e: PointerEvent) => {
    editor.beginGesture()
    const erase = (clientX: number, clientY: number) => {
      const at = toPagePoint(clientX, clientY)
      const hit = editor.page.elements
        .filter((el) => el.type === 'shape' && touchesInk(el, at, 8 / editor.zoom))
        .map((el) => el.id)
      if (hit.length) editor.deleteElements(hit)
    }
    erase(e.clientX, e.clientY)
    startDrag(e, {
      threshold: 0,
      onMove: (_dx, _dy, ev) => erase(ev.clientX, ev.clientY),
      onEnd: () => editor.endGesture(),
    })
  }

  const beginPan = (e: PointerEvent) => {
    const start = { ...editor.pan }
    panning = true
    startDrag(e, {
      threshold: 0,
      onMove: (dx, dy) => (editor.pan = { x: start.x + dx, y: start.y + dy }),
      onEnd: () => (panning = false),
    })
  }

  // ───────────────────────── touch: two-finger pinch zoom + pan

  const touches = new Map<number, { x: number; y: number }>()
  let pinch: {
    dist: number
    mid: { x: number; y: number }
    zoom: number
    pan: { x: number; y: number }
  } | null = null

  const midpoint = () => {
    const [a, b] = [...touches.values()]
    const rect = node!.getBoundingClientRect()
    return {
      mid: { x: (a.x + b.x) / 2 - rect.left, y: (a.y + b.y) / 2 - rect.top },
      dist: Math.hypot(a.x - b.x, a.y - b.y),
    }
  }

  /** true when the pointer belongs to a pinch (and must not start anything else) */
  const trackTouch = (e: PointerEvent): boolean => {
    if (e.pointerType !== 'touch') return false
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (touches.size === 1) {
      const move = (ev: PointerEvent) => {
        if (!touches.has(ev.pointerId)) return
        touches.set(ev.pointerId, { x: ev.clientX, y: ev.clientY })
        if (!pinch || touches.size < 2) return
        const { mid, dist } = midpoint()
        const nz = clamp(pinch.zoom * (dist / pinch.dist), 0.1, 5)
        const k = nz / pinch.zoom
        editor.setViewport(nz, {
          x: mid.x - (pinch.mid.x - pinch.pan.x) * k,
          y: mid.y - (pinch.mid.y - pinch.pan.y) * k,
        })
      }
      const up = (ev: PointerEvent) => {
        touches.delete(ev.pointerId)
        if (touches.size < 2) pinch = null
        if (touches.size === 0) {
          window.removeEventListener('pointermove', move)
          window.removeEventListener('pointerup', up)
          window.removeEventListener('pointercancel', up)
        }
      }
      window.addEventListener('pointermove', move)
      window.addEventListener('pointerup', up)
      window.addEventListener('pointercancel', up)
    }
    if (touches.size === 2) {
      // second finger: whatever the first one started becomes a pinch
      cancelAllDrags()
      marquee = null
      const { mid, dist } = midpoint()
      pinch = { dist: Math.max(1, dist), mid, zoom: editor.zoom, pan: { ...editor.pan } }
      return true
    }
    return touches.size > 2
  }

  /** a click in a table picks the cell its commands act on */
  const pickCell = (e: MouseEvent, id: string | null) => {
    const el = id ? findElement(editor.page, id) : null
    if (el?.type !== 'table') return
    const at = (e.target as HTMLElement).closest<HTMLElement>('[data-cell]')?.dataset.cell
    if (!at) return
    const [row, col] = at.split(':').map(Number)
    editor.tableCell = { tableId: el.id, row: row!, col: col! }
  }

  const onContextMenu = (e: MouseEvent) => {
    e.preventDefault()
    if (editor.editingTextId) {
      // inside the text: the text menu; anywhere else the edit ends first
      if ((e.target as HTMLElement).closest?.('[contenteditable="true"]'))
        openTextMenu(e.clientX, e.clientY, editor.editingTextId)
      return
    }
    const raw = targetOf(e)
    const id = raw ? resolveTarget(raw) : null
    // select first: selecting forgets the picked cell
    if (id && !editor.selection.includes(id)) editor.select([id])
    pickCell(e, id)
    openCanvasMenu(e.clientX, e.clientY, id, { save: config.saveExport })
  }

  const onPointerDown = (e: PointerEvent) => {
    // a pen draws with any pointer, a finger included
    if (ui.pen && e.button === 0 && e.isPrimary) {
      e.preventDefault()
      if (editor.editingTextId) editor.stopTextEdit()
      editor.clearSelection()
      if (ui.pen === 'eraser') beginErase(e)
      else beginInk(e, ui.pen)
      return
    }
    if (trackTouch(e)) return
    if (e.button === 2) return // context menu handles right clicks
    // a middle click in text being edited is the browser's (Linux pastes there)
    if (e.button === 1 && isEditableTarget(e.target)) return
    if (e.button === 1 || (e.button === 0 && spaceDown)) {
      e.preventDefault()
      beginPan(e)
      return
    }
    if (e.button !== 0) return
    if (ui.drawShape) {
      e.preventDefault()
      if (editor.editingTextId) editor.stopTextEdit()
      beginDraw(e, ui.drawShape)
      return
    }

    const raw = targetOf(e)
    // commit any text edit session when clicking elsewhere
    if (editor.editingTextId && raw !== editor.editingTextId) editor.stopTextEdit()
    if (editor.croppingId && raw !== editor.croppingId) {
      editor.stopCrop()
      return
    }
    if (editor.pointsId) {
      editor.stopEditPoints()
      if (raw === null) return
    }

    beforePresses = [beforePresses[1], editor.selection]
    const id = raw ? resolveTarget(raw, deepKey(e)) : null
    if (!id) {
      // on touch screens one finger on empty space pans, like every mobile canvas
      if (e.pointerType === 'touch') {
        editor.clearSelection()
        beginPan(e)
      } else beginMarquee(e)
      return
    }

    const el = findElement(editor.page, id)
    if (!el) return

    // Format Painter: the click gives this element the copied style
    if (ui.painter && editor.copiedStyle && !el.locked) {
      editor.select([id])
      editor.pasteStyle()
      if (ui.painter === 'once') ui.painter = null
      return
    }
    if (e.shiftKey) {
      editor.select([id], { additive: true })
      return
    }
    if (!editor.selection.includes(id)) editor.select([id])
    pickCell(e, id)
    if (el.locked || editor.editingTextId === id) return
    // a child laid out by auto layout is reordered by a drag (Alt still duplicates)
    if (!e.altKey && reordersOnDrag(id))
      beginFlowMove(e, id, {
        toPagePoint,
        root: node!,
        onClick: (ev) => clickPlaceholder(id, ev),
      })
    // at a preview width any other element's place is the layout's: it is selected, not moved
    else if (!preview.active) beginMove(e, id)
  }

  const onDoubleClick = (e: MouseEvent) => {
    const raw = targetOf(e)
    // a double-click in the text being edited selects a word there
    if (!raw || e.shiftKey || editor.editingTextId) return
    // the gesture's clicks selected already: the scope is the one they left
    const action = doubleClick(editor.page, raw, scope, beforePresses[0], deepKey(e))
    if (!action) return
    if (action.kind === 'select') return editor.select([action.id])
    if (action.kind === 'edit') return editor.startTextEdit(action.id)
    const el = findElement(editor.page, action.id)
    if (!el || el.locked) return

    // a slide number shows the page's number: it is styled, not typed into
    if (el.type === 'text' && !el.field) editor.startTextEdit(el.id)
    else if (el.type === 'table') {
      // edit the cell under the pointer
      const at = (e.target as HTMLElement).closest<HTMLElement>('[data-cell]')?.dataset.cell
      const [row, col] = (at ?? '0:0').split(':').map(Number)
      editor.startTextEdit(cellId(el.id, row!, col!))
    } else if (el.type === 'image' && el.equation !== undefined) {
      // an equation edits its formula
      editor.select([el.id])
      ui.dialog = 'equation'
    } else if (el.type === 'chart') {
      // PowerPoint: a double-click opens the chart's data
      editor.select([el.id])
      ui.chartData = el.id
    } else if (el.type === 'image' && el.src) editor.startCrop(el.id)
    else if (el.type === 'model3d') startOrbit(el.id)
    else if (isImagePlaceholder(el)) void pickAndFillImage(el.id)
  }

  // ───────────────────────── drop & paste

  /** the unlocked placeholder image under the pointer, if any */
  const placeholderAt = (target: EventTarget | null): string | null => {
    // the upload button floats over the selected placeholder
    if ((target as HTMLElement).closest?.('.artboard-placeholder-upload'))
      return selectedPlaceholderId()
    const raw = (target as HTMLElement).closest?.<HTMLElement>('[data-el-id]')?.dataset.elId
    const el = raw ? findElement(editor.page, raw) : undefined
    return isImagePlaceholder(el) ? el.id : null
  }

  const onDragOver = (e: DragEvent) => {
    e.preventDefault()
    const types = e.dataTransfer?.types ?? []
    const carriesImage = types.includes('Files') || types.includes(IMAGE_DRAG_MIME)
    dropTargetId = carriesImage ? placeholderAt(e.target) : null
  }

  /** a picture file: an image type, or an SVG known by its name */
  const isPicture = (file: File) => file.type.startsWith('image/') || isSvgFile(file)

  /** the file as a picture, or null after the could-not-import toast */
  const pictureOf = async (file: File) => {
    try {
      return await importImageFile(file)
    } catch (error) {
      errorToast(t('Could not import {name}', { name: file.name }), error)
      return null
    }
  }

  /**
   * a `.json` file as a Lottie animation's picture (docs/spec/svg-editor.md, Lottie): null
   * when it is none, false after the could-not-import toast; what the import left out is
   * told once
   */
  const lottieOf = async (file: File) => {
    try {
      const picture = await importLottieFile(file)
      if (picture?.warnings)
        toast(t('Some parts of {name} could not be imported.', { name: file.name }))
      return picture
    } catch (error) {
      errorToast(t('Could not import {name}', { name: file.name }), error)
      return false
    }
  }

  const onDrop = async (e: DragEvent) => {
    e.preventDefault()
    dropTargetId = null
    const point = toPagePoint(e.clientX, e.clientY)
    const placeholderId = placeholderAt(e.target)

    const payload = e.dataTransfer?.getData(DRAG_MIME)
    if (payload) {
      try {
        const data = JSON.parse(payload)
        if (data.kind === 'shape') {
          editor.addElements([
            withDefaultShape(
              createShape({ shapeId: data.shapeId, x: point.x - 100, y: point.y - 100 }),
            ),
          ])
        } else if (data.kind === 'text') {
          editor.addElements([createText({ ...data.props, x: point.x - 150, y: point.y - 20 })])
        } else if (data.kind === 'image' && placeholderId) {
          editor.setImageSource([placeholderId], data.src, data.aspect)
          editor.select([placeholderId])
        } else if (data.kind === 'image') {
          editor.addElements([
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

    let dropped = [...(e.dataTransfer?.files ?? [])]
    // a video takes a subtitle file as its captions (docs/spec/video.md, 10)
    const subtitles =
      editor.doc.kind === 'video' && dropped.find((f) => /\.(srt|vtt)$/i.test(f.name))
    if (subtitles) {
      dropped = dropped.filter((f) => f !== subtitles)
      void import('../video/captions-io').then((m) => m.importSubtitles(subtitles))
    }
    // the canvas is a file drop zone for pictures and clips (docs/spec/shell.md, File drop
    // zones); any other file goes on to the window, which opens it as a document
    const lotties = new Map<File, Awaited<ReturnType<typeof lottieOf>>>()
    for (const file of dropped.filter((f) => isJsonFile(f) && !isPicture(f)))
      lotties.set(file, await lottieOf(file))
    const others = dropped.filter((f) => !isPicture(f) && !mediaTypeOf(f) && lotties.get(f) == null)
    if (others.length) {
      const rest = new DataTransfer()
      for (const f of others) rest.items.add(f)
      document.body.dispatchEvent(
        new DragEvent('drop', { dataTransfer: rest, bubbles: true, cancelable: true }),
      )
    }
    // the first picture or video fills an empty frame under the pointer (video.md, 11, Slots)
    const isVideo = (f: File) => mediaTypeOf(f)?.kind === 'video'
    const fill =
      placeholderId && dropped.find((f) => isVideo(f) || (isPicture(f) && !mediaTypeOf(f)))
    // (an SVG library asset takes the frame's place and selects itself: svg-asset-library.md, 11)
    const filled = fill && (await fillPlaceholder(placeholderId, fill))
    if (filled && findElement(editor.page, placeholderId)) editor.select([placeholderId])
    // video and audio go in as Insert › Video and Audio make them (docs/spec/editors.md)
    for (const file of dropped.filter((f) => mediaTypeOf(f) && f !== fill)) {
      const media = await mediaFromFile(file, editor.doc.width).catch(() => null)
      if (!media) {
        errorToast(t('Could not import {name}', { name: file.name }))
        continue
      }
      // a video's sound goes on its Music lane (docs/spec/video.md, 3, One place for sound)
      if (editor.soundToLane?.(media)) continue
      media.x = Math.round(point.x - media.width / 2)
      media.y = Math.round(point.y - media.height / 2)
      editor.addElements([media])
    }
    const files = dropped.filter((f) => isPicture(f) && !mediaTypeOf(f) && f !== fill)
    const placed: { src: string; aspect: number }[] = []
    for (const picture of lotties.values()) if (picture) placed.push(picture)
    for (const file of files) {
      if (await placeAssetFile(file, { placeholderId: null, at: point })) continue
      const picture = await pictureOf(file)
      if (picture) placed.push(picture)
    }
    for (const { src, aspect } of placed) {
      const width = 480
      editor.addElements([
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

  $effect(() => {
    const onPaste = async (e: ClipboardEvent) => {
      const data = e.clipboardData
      // the clipboard can only be read now, before the first await
      const html = data?.getData('text/html') ?? ''
      const text = data?.getData('text/plain') ?? ''
      const route = pasteRoute({ typing: isEditableTarget(e.target), types: data?.types ?? [], html, text })
      if (route === 'text') return
      if (route === 'own' && editor.paste()) {
        e.preventDefault()
        return
      }
      // a table before a picture: Excel also puts a picture of the cells on the clipboard
      if (route === 'table') {
        e.preventDefault()
        const files = [...(data?.items ?? [])].map((item) => item.getAsFile())
        if (await pasteTable(html, text)) return
        return pasteRest(files, text)
      }
      return pasteRest(
        [...(data?.items ?? [])].map((item) => item.getAsFile()),
        text,
        e,
      )
    }
    const pasteTable = async (html: string, text: string) => {
      const { createPastedTable, tableFromClipboard } = await import('../../slides/paste-table')
      const cells = tableFromClipboard(html, text)
      if (cells) insertElements([createPastedTable(cells, editor.doc)])
      return !!cells
    }
    /** pictures, media, the editor's own elements, plain text; `e` while it can be cancelled */
    const pasteRest = async (files: (File | null)[], text: string, e?: ClipboardEvent) => {
      for (const clip of files) {
        if (clip && mediaTypeOf(clip)) {
          e?.preventDefault()
          const frame = mediaTypeOf(clip)?.kind === 'video' && selectedPlaceholderId()
          if (frame) return void (await fillPlaceholder(frame, clip))
          const media = await mediaFromFile(clip, editor.doc.width).catch(() => null)
          if (media) {
            if (!editor.soundToLane?.(media)) insertElements([media])
          } else errorToast(t('Could not import {name}', { name: clip.name }))
          return
        }
        const lottie = clip && isJsonFile(clip) && !isPicture(clip)
        const file = clip && (lottie || isPicture(clip)) ? clip : null
        if (!file) continue
        e?.preventDefault()
        const placeholderId = selectedPlaceholderId()
        if (placeholderId && !lottie) return void (await fillPlaceholder(placeholderId, file))
        const picture = lottie ? await lottieOf(file) : await pictureOf(file)
        // a .json that is no Lottie animation: the rest of the clipboard
        if (picture === null) continue
        if (!picture) return
        const { src, aspect } = picture
        editor.addElements([
          createImage({
            src,
            naturalAspect: aspect,
            width: 480,
            height: 480 / aspect,
            x: 120,
            y: 120,
          }),
        ])
        return
      }
      // priority: image file (handled above) > internal clipboard > plain text
      if (editor.paste()) {
        e?.preventDefault()
        return
      }
      if (text) {
        editor.addElements([createText({ text, x: 120, y: 120, width: 420 })])
        e?.preventDefault()
      }
    }
    // elements copied on the canvas mark the system clipboard, so a later paste takes them
    // rather than whatever another app copied before
    const onCopy = (e: ClipboardEvent) => {
      if (isEditableTarget(e.target) || !e.clipboardData) return
      if (document.getSelection()?.toString()) return
      e.clipboardData.setData(GLAD_CLIPBOARD, '1')
      e.preventDefault()
    }
    const down = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || isEditableTarget(e.target)) return
      e.preventDefault()
      spaceDown = true
    }
    const up = (e: KeyboardEvent) => {
      if (e.code === 'Space') spaceDown = false
    }
    document.addEventListener('paste', onPaste)
    document.addEventListener('copy', onCopy)
    document.addEventListener('cut', onCopy)
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    return () => {
      document.removeEventListener('paste', onPaste)
      document.removeEventListener('copy', onCopy)
      document.removeEventListener('cut', onCopy)
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
    }
  })

  // ───────────────────────── outlines in screen space

  const screenBox = (p: { x: number; y: number; width: number; height: number }) =>
    `left:${editor.pan.x + p.x * editor.zoom}px;top:${editor.pan.y + p.y * editor.zoom}px;width:${p.width * editor.zoom}px;height:${p.height * editor.zoom}px`

  const hoverPlace = $derived(
    hoverId && !panning && !marquee && !editor.editingTextId && !editor.selection.includes(hoverId)
      ? pagePlacement(shownPage, hoverId)
      : null,
  )
  const dropPlace = $derived(dropTargetId ? pagePlacement(page, dropTargetId) : null)
  const scopePlace = $derived(scope && !marquee ? pagePlacement(shownPage, scope) : null)
</script>

<div
  bind:this={node}
  {@attach wheel}
  {@attach guardMiddlePaste}
  role="application"
  tabindex="-1"
  data-file-drop
  class="artboard-viewport"
  style:cursor={viewportCursor({
    panning,
    spaceDown,
    painter: ui.painter,
    drawShape: ui.drawShape,
    pen: ui.pen,
  })}
  onpointerdown={onPointerDown}
  oncontextmenu={onContextMenu}
  ondblclick={onDoubleClick}
  onpointermove={(e) => {
    const raw = targetOf(e)
    // Ctrl/⌘ held: the deepest element is outlined
    hoverId = raw ? resolveTarget(raw, deepKey(e)) : null
  }}
  onpointerleave={() => (hoverId = null)}
  ondragover={onDragOver}
  ondragleave={(e) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) dropTargetId = null
  }}
  ondrop={onDrop}
>
  <div
    class="artboard-world"
    style:position="absolute"
    style:left="{editor.pan.x}px"
    style:top="{editor.pan.y}px"
    style:transform="scale({editor.zoom})"
    style:transform-origin="0 0"
  >
    <div class="artboard-page-shell">
      <PageRenderer
        page={editor.schemePreview ? editor.displayPage : page}
        width={shownWidth}
        height={shownHeight}
        boxes={preview.layout?.boxes}
        designWidth={editor.doc.width}
        layoutKind={preview.kind ?? undefined}
        number={editor.pageIndex + 1}
      />
    </div>
    {#if preview.layout}
      <!-- collapsed menus at the preview width, and the one previewed open -->
      {#await import('../responsive/MenuButtons.svelte') then { default: MenuButtons }}
        <MenuButtons />
      {/await}
    {/if}
    {#if preview.focalPick}
      <!-- Set focal point: the next click on the picture -->
      {#await import('../responsive/FocalPicker.svelte') then { default: FocalPicker }}
        <FocalPicker />
      {/await}
    {/if}
    {#if preview.height}
      <!-- the preview viewport: what one screen shows before scrolling -->
      {#await import('../responsive/ViewportFrame.svelte') then { default: ViewportFrame }}
        <ViewportFrame width={shownWidth} pageHeight={shownHeight} />
      {/await}
    {/if}
    <GridAndRuler height={currentHeight} />
    <GuidesLayer height={currentHeight} />
    <CommentBadges />
    {#if page.elements.length === 0}
      {@const video = isVideo(editor.doc)}
      <div
        class="artboard-empty-hint"
        style:width="{editor.doc.width}px"
        style:height="{currentHeight}px"
      >
        <div style:transform="scale({1 / editor.zoom})">
          <div aria-hidden="true">
            <p class="artboard-empty-title">
              {video ? t('Your scene is empty') : t('Your page is empty')}
            </p>
            {#if video}
              <!-- a video's first screen (docs/spec/video.md, 1) -->
              <p class="artboard-empty-sub">
                {t(
                  'Add text or drop a video. Scenes play one after the other; set their length on the timeline.',
                )}
              </p>
            {:else}
              <p class="artboard-empty-sub">
                {t('Press T for text, R for a rectangle — or drop an image here')}
              </p>
            {/if}
            <!-- keys a phone has not: a video's empty scene leaves them out on touch -->
            <p class="artboard-empty-sub" class:artboard-empty-keys={video}>
              {t('Right-click or press Ctrl+K for every command')}
            </p>
          </div>
          {#if video && editor.doc.pages.length === 1}
            <!-- a new video's size, one click away (loaded only in a video) -->
            {#await import('../video/SizeChooser.svelte') then chooser}
              <!-- its presses are its own, not the canvas's marquee or pan -->
              <div
                class="artboard-empty-action"
                role="presentation"
                onpointerdown={(e) => e.stopPropagation()}
              >
                <chooser.default />
              </div>
            {/await}
          {/if}
        </div>
      </div>
    {/if}
    <!-- snap guides live in page space -->
    {#each editor.snapLines as line, i (i)}
      {#if line.kind === 'gap'}
        <div
          class="artboard-gapline"
          style={line.orientation === 'h'
            ? `left:${line.from}px;top:${line.position}px;width:${line.to - line.from}px;height:0;border-top-width:${1.25 / editor.zoom}px`
            : `top:${line.from}px;left:${line.position}px;height:${line.to - line.from}px;width:0;border-left-width:${1.25 / editor.zoom}px`}
        >
          <span
            class="artboard-gap-label"
            style:transform="translate(-50%, -50%) scale({1 / editor.zoom})"
          >
            {Math.round(line.to - line.from)}
          </span>
        </div>
      {:else}
        <div
          class="artboard-snapline"
          style={line.orientation === 'v'
            ? `left:${line.position}px;top:0;width:0;height:${currentHeight}px;border-left-width:${1.25 / editor.zoom}px`
            : `top:${line.position}px;left:0;height:0;width:${editor.doc.width}px;border-top-width:${1.25 / editor.zoom}px`}
        ></div>
      {/if}
    {/each}
    {#if flowMove.line}
      <!-- drag to reorder: where the dragged child will land -->
      {@const l = flowMove.line}
      {@const w = 2 / editor.zoom}
      <div
        class="artboard-flow-insert"
        data-flow-insert
        style:left="{l.x1 === l.x2 ? l.x1 - w / 2 : l.x1}px"
        style:top="{l.y1 === l.y2 ? l.y1 - w / 2 : l.y1}px"
        style:width="{l.x1 === l.x2 ? w : l.x2 - l.x1}px"
        style:height="{l.y1 === l.y2 ? w : l.y2 - l.y1}px"
      ></div>
    {/if}
  </div>

  {#if scopePlace}
    <!-- the entered group: clicks select inside it, Esc leaves it -->
    <div
      class="artboard-scope-outline"
      data-scope-id={scope}
      style="position:absolute;{screenBox(scopePlace)}"
      style:transform={scopePlace.rotation ? `rotate(${scopePlace.rotation}deg)` : undefined}
    ></div>
  {/if}

  {#if hoverPlace}
    <div
      class="artboard-hover-outline"
      style="position:absolute;{screenBox(hoverPlace)}"
      style:transform={hoverPlace.rotation ? `rotate(${hoverPlace.rotation}deg)` : undefined}
    ></div>
  {/if}

  {#if dropPlace}
    <div
      class="artboard-drop-target"
      style="position:absolute;{screenBox(dropPlace)}"
      style:transform={dropPlace.rotation ? `rotate(${dropPlace.rotation}deg)` : undefined}
    ></div>
  {/if}

  <SelectionLayer {toPagePoint} />
  {#if preview.offered}
    {#await import('../responsive/PreviewHandle.svelte') then { default: PreviewHandle }}
      <PreviewHandle height={shownHeight} />
    {/await}
  {/if}
  <CropOverlay />
  <PointsOverlay />
  <PlaceholderUpload />
  <AnnotateLayer {toPagePoint} />

  {#if inking}
    <svg class="artboard-ink-preview" data-ink-preview aria-hidden="true">
      <polyline
        points={inking.points}
        fill="none"
        stroke={inking.pen.color}
        stroke-width={inking.pen.width * editor.zoom}
        stroke-linecap="round"
        stroke-linejoin="round"
        opacity={inking.pen.kind === 'highlighter' ? 0.45 : 1}
      />
    </svg>
  {/if}
  {#if marquee}
    <div
      class="artboard-marquee"
      data-drawing={drawing || undefined}
      style:position="fixed"
      style:left="{marquee.x}px"
      style:top="{marquee.y}px"
      style:width="{marquee.width}px"
      style:height="{marquee.height}px"
    ></div>
  {/if}
</div>
