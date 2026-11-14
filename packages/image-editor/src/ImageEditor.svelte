<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack, type Component, type Snippet } from 'svelte'
  import { IS_MAC } from '@gladoffice/i18n'
  import { nextPaint } from '@gladoffice/platform/yield-to-main'
  import { untilAborted } from '@gladoffice/platform/worker-task'
  import { isPlatformCancellation } from '@gladoffice/platform'
  import {
    ArrowDown,
    ArrowLeftRight,
    ArrowUp,
    ChevronDown,
    Contrast,
    Copy,
    Eye,
    EyeOff,
    FlipHorizontal2,
    FlipVertical2,
    ImagePlus,
    Keyboard,
    Merge,
    Plus,
    RectangleCircle,
    RotateCcw,
    RotateCw,
    Scissors,
    Trash2,
  } from './vendor/lucide/icons'
  import Icon from './Icon.svelte'
  import LayerName from './LayerName.svelte'
  import BrushSize from './tools/BrushSize.svelte'
  import { fontFamiliesFor } from '@gladoffice/ui/font-list'
  import type { PictureDoc } from './doc'
  import type { Step, TileEdit } from './history'
  import { en, stringsFor, text as phrase, uiLang, type Key, type Strings } from './i18n'
  import { eventKey, findRow, formatCombo, keyTable, type KeyRow } from './keys'
  import { PACKS } from './packs'
  import { Adjustments, type Pending } from './pending'
  import { pictureIn, placeAt, readClipboardPicture, selectedPixels, writePicture } from './clipboard'
  import { Smoother, Stroke } from './paint'
  import { BLEND_MODES, blank, fitInto, type BlendMode, type Layer, type Pixels } from './pixels'
  import type { TextBox } from './text/commit'
  import type { Turn } from './size/turn'
  import {
    bounds,
    clearSelected,
    combine,
    copySelected,
    feather as featherMask,
    fillSelected,
    invert as invertMask,
    lassoMask,
    outlinePaths,
    rectMask,
    selectByColor,
    selectMode,
    shiftMask,
    type SelectMode,
  } from './selection'
  import type {
    CommandDef,
    DialogExports,
    DialogProps,
    OpenDialog,
    ExtraOptionsProps,
    ModeDef,
    OptionsDef,
    Pack,
    ToolContext,
    ToolHandler,
    ToolPointer,
  } from './tools/context'
  import { BUILTIN, railGroups, type GroupId, type RailGroup, type ToolDef, type ToolId } from './tools/registry'
  import {
    boxQuad,
    edgeHandles,
    flipH,
    flipV,
    insideQuad,
    moveEdge,
    rotate,
    scale,
    transformPixels,
    type Box,
    type Point,
    type Quad,
  } from './transform'
  import { FIT_UP_TO, fit as fitTo, handleReach, pinch, step, toPicture, zoomAbout, type Fingers, type View } from './view'

  /**
   * The picture editor (docs/spec/image-editor.md): a grouped tool rail with the colours,
   * the tool's options in one row ending in the Select and Image menus, the canvas with
   * zoom and pan, the layers and panels and a status bar. The modal and the Picture tab
   * mount it; `head` is what the host puts at the top (the modal's title and buttons, or the
   * tab's File row). Tools, menu commands and panels come from the packs (`src/packs/`).
   */
  let {
    doc: docProp,
    lang,
    head,
    onChange = () => {},
    onHistory = () => {},
    openPicture,
    packs = PACKS,
    zoomUpTo = FIT_UP_TO,
    start,
  }: {
    doc: PictureDoc
    lang: () => string
    /** the host's head row; it places the menus (`menus`) beside its File menu or title */
    head?: Snippet<[Snippet]>
    /** after every change (the tab's dirty state) */
    onChange?: () => void
    /**
     * whether Undo and Redo can run now (the hosts' Undo and Redo buttons): they follow a
     * pending operation (docs/spec/image-editor.md, Pending operations)
     */
    onHistory?: (can: { undo: boolean; redo: boolean }) => void
    /** asks for a picture file (Add picture as layer); null when the person cancels */
    openPicture?: () => Promise<Pixels | null>
    /** the tools, commands and panels besides the editor's own (tests pass their own) */
    packs?: readonly Pack[]
    /** the most the fit zooms a small picture in (800 %; tests that place points at 100 % pass 1) */
    zoomUpTo?: number
    /** a new, blank image: the start card, whose Open image is the host's File › Open (Start card) */
    start?: { open(): void }
  } = $props()
  /** the picture fitted in the viewport, a small one zoomed in (Zoom and pan) */
  const fit = (width: number, height: number, vw: number, vh: number) => fitTo(width, height, vw, vh, 24, zoomUpTo)
  /** the picture and the packs stay the same for the editor's life */
  const doc = untrack(() => docProp)
  const added = untrack(() => packs)

  const code = $derived(uiLang(lang()))
  /** a share as a percentage in the UI language's number format */
  const percent = (share: number) =>
    new Intl.NumberFormat(code, { style: 'percent', maximumFractionDigits: 0 }).format(share)
  let strings = $state.raw<Strings>(en)
  $effect(() => {
    const want = code
    let live = true
    void stringsFor(want).then((loaded) => {
      if (live) strings = loaded
    })
    return () => {
      live = false
    }
  })
  const t = (key: Key, params?: Record<string, string | number>) => phrase(strings, code, key, params)

  // ---- tools, commands, panels and keys ----
  const rail = railGroups([...BUILTIN, ...added.flatMap((pack) => pack.tools)])
  const toolDefs = new Map<ToolId, ToolDef>(rail.flatMap((g) => g.tools.map((def) => [def.id, def] as const)))
  const commands: CommandDef[] = added.flatMap((pack) => pack.commands)
  const panels = added.flatMap((pack) => pack.panels)
  const modes: ModeDef[] = added.flatMap((pack) => pack.modes ?? [])
  const extraOptions: OptionsDef[] = added.flatMap((pack) => pack.options ?? [])
  const hasFilters = commands.some((c) => c.menu === 'filter')
  const keyRows = keyTable(rail, commands, modes)
  /** a row's first key as this platform writes it, for tooltips and menus */
  const keyHint = (id: string) => {
    const row = keyRows.find((r) => r.id === id)
    return row ? formatCombo(row.keys[0]!, IS_MAC) : ''
  }

  let tool = $state<ToolId>('brush')
  /** each group's tool used last, which its rail button shows */
  const lastUsed = $state<Partial<Record<GroupId, ToolId>>>({})
  const shownTool = (g: RailGroup): ToolDef =>
    g.tools.find((def) => def.id === lastUsed[g.group.id]) ?? g.tools[0]!
  /** the active tool's handler when it is not one of the editor's own */
  let handler = $state.raw<ToolHandler | null>(null)
  const handlers = new Map<ToolId, ToolHandler>()

  const colors = $state({ foreground: '#000000', background: '#ffffff' })
  const brush = $state({ size: 16, opacity: 100, hardness: 70, smoothing: 40, strength: 60 })
  let tolerance = $state(15)
  let contiguous = $state(true)
  let featherRadius = $state(4)
  let font = $state('Arial')
  let fontSize = $state(48)
  let bold = $state(false)
  let busy = $state(false)
  let notice = $state('')
  /** the running long job's Cancel (the notice's Cancel and Escape), while it can be stopped */
  let longJob = $state<AbortController | null>(null)
  function cancellable(): AbortSignal {
    longJob = new AbortController()
    return longJob.signal
  }

  /** bumps whenever the document changes, so the template reads fresh values */
  let version = $state(0)
  let selectionVersion = $state(0)
  const fonts = $derived(fontFamiliesFor(code))

  let root = $state<HTMLDivElement>()
  let viewport = $state<HTMLDivElement>()
  let canvas = $state<HTMLCanvasElement>()
  let view = $state<View>({ zoom: 1, x: 0, y: 0 })
  let vw = $state(0)
  let vh = $state(0)

  // the flattened picture, redrawn in the boxes that change
  const composite = document.createElement('canvas')
  composite.width = doc.width
  composite.height = doc.height
  const compositeCtx = composite.getContext('2d')!

  function recomposite(box: Box = [0, 0, doc.width, doc.height]) {
    const x0 = Math.max(0, Math.floor(box[0]))
    const y0 = Math.max(0, Math.floor(box[1]))
    const x1 = Math.min(doc.width, Math.ceil(box[2]))
    const y1 = Math.min(doc.height, Math.ceil(box[3]))
    if (x0 >= x1 || y0 >= y1) return
    const part = doc.flattenBox([x0, y0, x1, y1])
    compositeCtx.putImageData(new ImageData(part.data as Uint8ClampedArray<ArrayBuffer>, part.width, part.height), x0, y0)
    draw()
  }

  doc.onChange = () => {
    version++
    // the start card goes for good at the first edit
    if (starting && doc.history.steps.length) starting = false
    // a step that changed the picture's size (Crop, or its undo)
    if (composite.width !== doc.width || composite.height !== doc.height) {
      composite.width = doc.width
      composite.height = doc.height
      if (vw && vh) view = fit(doc.width, doc.height, vw, vh)
      rebuildAnts()
    } else if (doc.selection !== antsOf) rebuildAnts() // a step that turned the selection, or its undo
    recomposite()
    onChange()
  }
  $effect(() => untrack(() => recomposite()))

  // fit on open and when the viewport first gets a size
  let fitted = false
  $effect(() => {
    if (!viewport) return
    const observer = new ResizeObserver(() => {
      if (!viewport) return
      vw = viewport.clientWidth
      vh = viewport.clientHeight
      if (!fitted && vw && vh) {
        fitted = true
        view = fit(doc.width, doc.height, vw, vh)
      }
      draw()
    })
    observer.observe(viewport)
    return () => observer.disconnect()
  })

  // ---- drawing ----
  let ants: Path2D | null = null
  /** the selection `ants` outlines */
  let antsOf: Uint8Array | null = null
  let antsOffset = 0
  function rebuildAnts() {
    selectionVersion++
    antsOf = doc.selection
    if (!doc.selection) return void (ants = null)
    const path = new Path2D()
    for (const line of outlinePaths(doc.selection, doc.width, doc.height)) {
      path.moveTo(line[0]!, line[1]!)
      for (let i = 2; i < line.length; i += 2) path.lineTo(line[i]!, line[i + 1]!)
    }
    ants = path
  }
  $effect(() => {
    if (!selectionVersion || !doc.selection) return
    const timer = setInterval(() => {
      antsOffset = (antsOffset + 1) % 8
      draw()
    }, 120)
    return () => clearInterval(timer)
  })

  let pointer: [number, number] | null = null
  /** Rectangle select's drag, in picture pixels */
  let marquee: { mode: SelectMode; from: Point; to: Point } | null = null
  /** the outline Lasso, Patch and Content-aware fill are drawing */
  let lasso: { mode: SelectMode; points: Point[] } | null = null
  /** Patch's drag from the selection to its source, and the offset so far */
  let patchDrag: { from: Point; d: Point } | null = null
  let frame = 0
  /** bumps at every redraw: what a tool has pending is read again then (Undo and Redo) */
  let ticks = $state(0)

  function draw() {
    if (frame) return
    frame = requestAnimationFrame(() => {
      frame = 0
      ticks++
      paint()
    })
  }

  function paint() {
    if (!canvas || !vw || !vh) return
    const dpr = window.devicePixelRatio || 1
    if (canvas.width !== Math.round(vw * dpr) || canvas.height !== Math.round(vh * dpr)) {
      canvas.width = Math.round(vw * dpr)
      canvas.height = Math.round(vh * dpr)
    }
    const ctx = canvas.getContext('2d')!
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, vw, vh)
    const { zoom, x, y } = view
    const w = doc.width * zoom
    const h = doc.height * zoom
    // the checkerboard behind transparent pixels (picture content, not chrome)
    ctx.save()
    ctx.beginPath()
    ctx.rect(x, y, w, h)
    ctx.clip()
    const cell = 8
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(x, y, w, h)
    ctx.fillStyle = '#d9d9d9'
    for (let cy = Math.max(0, Math.floor(-y / cell)); cy * cell + y < Math.min(vh, y + h); cy++)
      for (let cx = Math.max(0, Math.floor(-x / cell)); cx * cell + x < Math.min(vw, x + w); cx++)
        if ((cx + cy) % 2) ctx.fillRect(x + cx * cell, y + cy * cell, cell, cell)
    ctx.restore()
    ctx.imageSmoothingEnabled = zoom < 2
    ctx.drawImage(composite, x, y, w, h)
    if (patchDrag) drawPatchPreview(ctx)
    // marching ants (with Patch, they follow the pointer to the source)
    if (ants) {
      ctx.save()
      ctx.translate(x + (patchDrag ? patchDrag.d[0] * zoom : 0), y + (patchDrag ? patchDrag.d[1] * zoom : 0))
      ctx.scale(zoom, zoom)
      ctx.lineWidth = 1 / zoom
      ctx.strokeStyle = '#000'
      ctx.setLineDash([4 / zoom, 4 / zoom])
      ctx.lineDashOffset = -antsOffset / zoom
      ctx.stroke(ants)
      ctx.strokeStyle = '#fff'
      ctx.lineDashOffset = (4 - antsOffset) / zoom
      ctx.stroke(ants)
      ctx.restore()
    }
    // the rectangle or outline being drawn
    const shape = marquee ? marqueeQuad(marquee) : lasso?.points
    if (shape && shape.length > 1) {
      ctx.save()
      ctx.beginPath()
      shape.forEach(([px, py], i) => (i ? ctx.lineTo(x + px * zoom, y + py * zoom) : ctx.moveTo(x + px * zoom, y + py * zoom)))
      if (marquee) ctx.closePath()
      ctx.lineWidth = 1
      ctx.strokeStyle = '#000'
      ctx.setLineDash([4, 4])
      ctx.stroke()
      ctx.strokeStyle = '#fff'
      ctx.lineDashOffset = 4
      ctx.stroke()
      ctx.restore()
    }
    // the transform frame, with its handles while the free transform is pending
    if (moving) {
      const q = moving.quad.map(([px, py]) => [x + px * zoom, y + py * zoom])
      ctx.save()
      ctx.strokeStyle = '#1c7ed6'
      ctx.lineWidth = 1.5
      ctx.beginPath()
      q.forEach(([px, py], i) => (i ? ctx.lineTo(px!, py!) : ctx.moveTo(px!, py!)))
      ctx.closePath()
      ctx.stroke()
      ctx.fillStyle = '#fff'
      const handles = moving.framed ? [...moving.quad, ...edgeHandles(moving.quad)] : []
      for (const [px, py] of handles.map(([px, py]) => [x + px * zoom, y + py * zoom])) {
        ctx.fillRect(px! - 5, py! - 5, 10, 10)
        ctx.strokeRect(px! - 5, py! - 5, 10, 10)
      }
      ctx.restore()
    }
    // a tool's own drawing (a frame, a line, a source mark)
    if (handler?.overlay) {
      ctx.save()
      handler.overlay(ctx)
      ctx.restore()
    }
    // the brush outline
    const outlined = handler ? handler.brushOutline : tool === 'brush' || tool === 'eraser' || tool === 'smudge'
    if (pointer && outlined && !held) {
      ctx.save()
      ctx.globalCompositeOperation = 'difference'
      ctx.beginPath()
      ctx.arc(x + pointer[0] * zoom, y + pointer[1] * zoom, Math.max(1, (brush.size / 2) * zoom), 0, Math.PI * 2)
      ctx.strokeStyle = '#fff'
      ctx.stroke()
      ctx.restore()
    }
  }
  $effect(() => {
    void view
    void tool
    void handler
    draw()
  })

  /** the marquee's corners; Shift while dragging keeps it square */
  let squareMarquee = false
  function marqueeQuad(m: NonNullable<typeof marquee>): Point[] {
    const [ax, ay] = m.from
    let [bx, by] = m.to
    if (squareMarquee) {
      const side = Math.max(Math.abs(bx - ax), Math.abs(by - ay))
      bx = ax + Math.sign(bx - ax || 1) * side
      by = ay + Math.sign(by - ay || 1) * side
    }
    return [
      [ax, ay],
      [bx, ay],
      [bx, by],
      [ax, by],
    ]
  }

  // Patch's preview: the selected area shows the pixels the outline is over, unblended
  const preview = document.createElement('canvas')
  function drawPatchPreview(ctx: CanvasRenderingContext2D) {
    const box = doc.selection && bounds(doc.selection, doc.width, doc.height)
    if (!box || !patchDrag) return
    const [x0, y0, x1, y1] = box
    const w = x1 - x0
    const h = y1 - y0
    const dx = Math.round(patchDrag.d[0])
    const dy = Math.round(patchDrag.d[1])
    const { data, width, height } = doc.layer.pixels
    const out = new ImageData(w, h)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const m = doc.selection![(y0 + y) * width + x0 + x]!
        if (!m) continue
        const sx = Math.min(width - 1, Math.max(0, x0 + x + dx))
        const sy = Math.min(height - 1, Math.max(0, y0 + y + dy))
        const from = (sy * width + sx) * 4
        const to = (y * w + x) * 4
        out.data.set(data.subarray(from, from + 3), to)
        out.data[to + 3] = (data[from + 3]! * m) / 255
      }
    preview.width = w
    preview.height = h
    preview.getContext('2d')!.putImageData(out, 0, 0)
    ctx.drawImage(preview, view.x + x0 * view.zoom, view.y + y0 * view.zoom, w * view.zoom, h * view.zoom)
  }

  // ---- selection ----
  /** what Deselect or a replacing selection dropped last (Reselect) */
  let dropped = $state.raw<Uint8Array | null>(null)
  /** sets the selection; `drop` keeps the one it replaces for Reselect */
  function setSelection(mask: Uint8Array | null, drop = false) {
    if (drop && doc.selection && doc.selection !== mask) dropped = doc.selection
    doc.selection = mask
    rebuildAnts()
    draw()
  }
  /** a new selection from a selection tool, met with the current one */
  function select(mask: Uint8Array, mode: SelectMode) {
    const next = combine(doc.selection, mask, mode)
    setSelection(bounds(next, doc.width, doc.height) ? next : null, mode === 'replace')
  }
  // the selection commands apply what is pending first, as any other action does
  const selectAll = () => {
    settle()
    setSelection(new Uint8Array(doc.width * doc.height).fill(255), true)
  }
  const deselect = () => {
    settle()
    setSelection(null, true)
  }
  const reselect = () => {
    settle()
    if (dropped && dropped.length === doc.width * doc.height) setSelection(dropped, true)
  }
  const invert = () => {
    settle()
    setSelection(invertMask(doc.selection, doc.width * doc.height))
  }
  const feather = () => {
    settle()
    if (doc.selection) setSelection(featherMask(doc.selection, doc.width, doc.height, featherRadius))
  }
  const deleteSelected = () => doc.edit('stepDelete', (p) => clearSelected(p, doc.selection))
  const hexRgb = (hex: string): [number, number, number] => [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ]
  /** Alt+Backspace and Ctrl+Backspace: the selection (or the layer) filled with a colour */
  const fillWith = (which: 'foreground' | 'background') =>
    doc.edit('stepFill', (p) => fillSelected(p, doc.selection, ctx.rgb(which)))
  const layerViaCopy = () =>
    doc.addLayer(copySelected(doc.layer.pixels, doc.selection), t('layerName', { n: doc.layers.length + 1 }), 'layerViaCopy')

  // ---- the context tools, commands and panels get ----
  type DialogComponent = Component<DialogProps & Record<string, unknown>, DialogExports>
  let dialog = $state.raw<{ component: DialogComponent; props: Record<string, unknown> } | null>(null)
  let dialogApi = $state<DialogExports>()
  /** the dialog sits in the middle of the canvas (a save's questions) instead of beside it */
  let dialogCentred = $state(false)
  const ctx: ToolContext = {
    doc,
    get view() {
      return view
    },
    colors,
    brush,
    get version() {
      return version
    },
    get busy() {
      return busy
    },
    set busy(value) {
      busy = value
      if (!value) longJob = null
    },
    cancellable,
    percent,
    select,
    setSelection: (mask) => setSelection(mask, true),
    recomposite,
    draw,
    notice: (message) => {
      notice = message
    },
    t,
    snapshot: () => doc.flatten(),
    rgb: (which) => {
      const c = hexRgb(colors[which])
      if (doc.layer === doc.layers[doc.active]) return c
      // a layer mask is painted in greys
      const grey = Math.round(0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2])
      return [grey, grey, grey]
    },
    dialog: (component, props) => {
      dialog = { component: component as unknown as DialogComponent, props }
      dialogCentred = false
    },
    undo: () => undo(),
    redo: () => redo(),
    get pending() {
      void ticks
      void moving
      void mode
      return !!pendingOp()
    },
    get lang() {
      return code
    },
    chooseTool: (id) => void choose(id),
    enterMode,
    exitMode,
    setLastFilter: (run) => {
      lastFilter = run
    },
  }
  /** what the tools get, for the Picture tab's AI (src/agent/): the colours and the selection's outline */
  export const context = (): ToolContext => ctx
  /** opens a dialog beside the canvas from outside the editor (the Picture tab's File menu) */
  export const openDialog: OpenDialog = (component, props, options) => {
    ctx.dialog(component, props)
    dialogCentred = options?.centred ?? false
  }
  /** Enter or Escape in a command's dialog: its `ok` or `cancel`, then it closes */
  function closeDialog(how: 'ok' | 'cancel') {
    dialogApi?.[how]?.()
    dialog = null
  }
  function runCommand(command: CommandDef) {
    if (command.enabled && !command.enabled(ctx)) return
    settle()
    void command.run(ctx)
  }

  // ---- input ----
  /** a tool held by a key: Space the hand, Ctrl+Space the zoom */
  let held = $state<'hand' | 'zoom' | null>(null)
  let altDown = $state(false)
  let pan: { x: number; y: number; vx: number; vy: number } | null = null
  let stroke: { stroke: Stroke; edit: TileEdit; smoother: Smoother } | null = null
  /** the handler that got the pointer down, which gets its move and up */
  let pointerTool: ToolHandler | null = null
  let lastDown = { time: 0, x: 0, y: 0, clicks: 0 }
  /** the touch points down on the canvas, in viewport pixels */
  const touches = new Map<number, [number, number]>()
  /** a two-finger pinch under way (its start), or 'ending' until the last finger lifts */
  let pinching: (Fingers & { view: View }) | 'ending' | null = null
  function fingers(): Fingers {
    const [[ax, ay], [bx, by]] = [...touches.values()] as [[number, number], [number, number]]
    return { x: (ax + bx) / 2, y: (ay + by) / 2, d: Math.hypot(bx - ax, by - ay) }
  }
  /** a second finger: what the first one started (a stroke, an outline, a drag) is dropped */
  function dropGesture() {
    if (stroke) {
      stroke.edit.finish()?.undo()
      stroke = null
      recomposite()
    }
    if (pointerTool) {
      pointerTool.cancel?.()
      pointerTool = null
    }
    if (grab && moving) {
      moving = { ...moving, quad: grab.quad }
      renderTransform()
    }
    grab = null
    marquee = null
    lasso = null
    patchDrag = null
    pan = null
    draw()
  }

  function local(e: PointerEvent | WheelEvent | MouseEvent): [number, number] {
    const r = canvas!.getBoundingClientRect()
    return [e.clientX - r.left, e.clientY - r.top]
  }
  const pressureOf = (e: PointerEvent) => (e.pointerType === 'pen' ? e.pressure : 1)
  function pointerOf(e: PointerEvent, clicks = 0): ToolPointer {
    const [sx, sy] = local(e)
    const [x, y] = toPicture(view, sx, sy)
    const coalesced = e.type === 'pointermove' ? (e.getCoalescedEvents?.() ?? []) : []
    const points = (coalesced.length ? coalesced : [e]).map((ev) => {
      const [px, py] = toPicture(view, ...local(ev))
      return { x: px, y: py, pressure: pressureOf(ev) }
    })
    return {
      x,
      y,
      sx,
      sy,
      pressure: pressureOf(e),
      pointerType: e.pointerType,
      button: e.button,
      buttons: e.buttons,
      shift: e.shiftKey,
      alt: e.altKey,
      mod: e.ctrlKey || e.metaKey,
      clicks,
      points,
    }
  }

  /** the colour under the pointer, from the visible picture, into the foreground (or background) */
  function pick(px: number, py: number, which: 'foreground' | 'background' = 'foreground') {
    const x = Math.floor(px)
    const y = Math.floor(py)
    if (x < 0 || y < 0 || x >= doc.width || y >= doc.height) return
    const d = compositeCtx.getImageData(x, y, 1, 1).data
    colors[which] = `#${[d[0]!, d[1]!, d[2]!].map((c) => c.toString(16).padStart(2, '0')).join('')}`
  }

  let cursor = $state('crosshair')
  function refreshCursor() {
    cursor =
      pan || held === 'hand' || (!held && tool === 'hand')
        ? 'grab'
        : held === 'zoom' || tool === 'zoomTool'
          ? altDown
            ? 'zoom-out'
            : 'zoom-in'
          : busy
            ? 'progress'
            : typeof handler?.cursor === 'function'
              ? handler.cursor()
              : !handler && tool === 'move'
                ? moveCursor()
                : (handler?.cursor ?? 'crosshair')
  }
  /** the Move tool: a resize cursor over a handle of its frame (by the handle's side), else move */
  function moveCursor(): string {
    if (!moving?.framed || !pointer) return 'move'
    const { corner, edge } = moveHit(pointer[0], pointer[1])
    const handle = corner >= 0 ? moving.quad[corner] : edge >= 0 ? edgeHandles(moving.quad)[edge] : undefined
    if (!handle) return 'move'
    const cx = moving.quad.reduce((sum, [x]) => sum + x, 0) / 4
    const cy = moving.quad.reduce((sum, [, y]) => sum + y, 0) / 4
    const eighth = Math.round(Math.atan2(handle[1] - cy, handle[0] - cx) / (Math.PI / 4))
    return ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'][((eighth % 4) + 4) % 4]!
  }
  $effect(() => {
    void [tool, held, busy, handler, altDown]
    untrack(refreshCursor)
  })

  function onPointerDown(e: PointerEvent) {
    if (busy || dialog || !canvas) return
    // a press on the canvas starts the picture as it is: the start card goes
    starting = false
    try {
      canvas.setPointerCapture(e.pointerId)
    } catch {
      // not an active pointer (a synthetic event)
    }
    closePopups()
    const [sx, sy] = local(e)
    // touch: a second finger pinches and pans (docs/spec/image-editor.md, Zoom and pan)
    if (e.pointerType === 'touch') {
      touches.set(e.pointerId, [sx, sy])
      if (pinching) return
      if (touches.size === 2) {
        dropGesture()
        pinching = { ...fingers(), view }
        return
      }
    }
    const [px, py] = toPicture(view, sx, sy)
    const now = performance.now()
    const clicks =
      now - lastDown.time < 400 && Math.hypot(sx - lastDown.x, sy - lastDown.y) < 6 ? lastDown.clicks + 1 : 1
    lastDown = { time: now, x: sx, y: sy, clicks }
    const using = held ?? tool
    if (e.button === 1 || using === 'hand') {
      e.preventDefault()
      pan = { x: sx, y: sy, vx: view.x, vy: view.y }
      refreshCursor()
      return
    }
    if (e.button !== 0) return
    if (text) commitText()
    if (using === 'zoom' || using === 'zoomTool') {
      view = zoomAbout(view, step(view.zoom, e.altKey ? -1 : 1), sx, sy)
      return
    }
    if (handler) {
      pointerTool = handler
      handler.down(pointerOf(e, clicks))
      return
    }
    if (tool === 'picker') return pick(px, py, e.altKey ? 'background' : 'foreground')
    if (e.altKey && (tool === 'brush' || tool === 'eraser')) return pick(px, py)
    if (doc.layer.kind && ['brush', 'eraser', 'smudge', 'move'].includes(tool)) {
      notice = t('noPixels')
      return
    }
    if (tool === 'brush' || tool === 'eraser' || tool === 'smudge') {
      const edit = doc.begin(tool)
      const s = new Stroke(doc.layer.pixels, edit, {
        mode: tool,
        size: brush.size,
        opacity: brush.opacity / 100,
        hardness: brush.hardness / 100,
        color: ctx.rgb('foreground'),
        strength: brush.strength / 100,
        mask: doc.selection,
      })
      stroke = { stroke: s, edit, smoother: new Smoother(brush.smoothing / 100) }
      const [x, y] = stroke.smoother.push(px, py)
      s.to(x, y, pressureOf(e))
      recomposite(s.box)
      return
    }
    const mode = selectMode(e)
    if (tool === 'patch' && mode === 'replace' && insideSelection(px, py)) {
      patchDrag = { from: [px, py], d: [0, 0] }
      return
    }
    if (tool === 'lasso' || tool === 'patch' || tool === 'contentAwareFill') {
      lasso = { mode, points: [[px, py]] }
      return
    }
    if (tool === 'selectRect') {
      marquee = { mode, from: [px, py], to: [px, py] }
      squareMarquee = false
      return
    }
    if (tool === 'selectColor') return select(selectByColor(doc.layer.pixels, px, py, tolerance, contiguous), mode)
    if (tool === 'text') {
      // keep the focus from moving to the canvas, which would close the new text box
      e.preventDefault()
      return void textClick(px, py)
    }
    if (tool === 'move') {
      if (moving?.framed) {
        // a click outside the free transform's frame applies it
        const { corner, edge } = moveHit(px, py)
        if (corner < 0 && edge < 0 && !insideQuad(moving.quad, px, py)) {
          commitTransform()
          return draw()
        }
      } else if (!moving) startTransform('move', false)
      if (!moving) return
      const { corner, edge } = moveHit(px, py)
      grab = { corner, edge, from: [px, py], quad: moving.quad.map((c) => [...c]) as Quad, shift: e.shiftKey }
    }
  }

  /** the Move frame's corner or edge handle near a picture point (within `handleReach`), -1 for none */
  function moveHit(px: number, py: number): { corner: number; edge: number } {
    if (!moving?.framed) return { corner: -1, edge: -1 }
    const xs = moving.quad.map(([x]) => x)
    const ys = moving.quad.map(([, y]) => y)
    const side = Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) * view.zoom
    const reach = handleReach(side)
    const near = ([qx, qy]: Point) => Math.hypot((qx - px) * view.zoom, (qy - py) * view.zoom) < reach
    const corner = moving.quad.findIndex(near)
    return { corner, edge: corner < 0 ? edgeHandles(moving.quad).findIndex(near) : -1 }
  }

  function insideSelection(px: number, py: number) {
    const x = Math.floor(px)
    const y = Math.floor(py)
    return Boolean(doc.selection && x >= 0 && y >= 0 && x < doc.width && y < doc.height && doc.selection[y * doc.width + x]! >= 128)
  }

  function onPointerMove(e: PointerEvent) {
    if (!canvas) return
    const [sx, sy] = local(e)
    if (touches.has(e.pointerId)) {
      touches.set(e.pointerId, [sx, sy])
      if (pinching === 'ending') return
      if (pinching) {
        view = pinch(pinching.view, pinching, fingers())
        return
      }
    }
    const [px, py] = toPicture(view, sx, sy)
    pointer = [px, py]
    if (altDown !== e.altKey) altDown = e.altKey
    if (handler?.cursor || (!handler && tool === 'move')) refreshCursor()
    if (pan) {
      view = { ...view, x: pan.vx + sx - pan.x, y: pan.vy + sy - pan.y }
      return
    }
    if (handler || pointerTool) {
      ;(pointerTool ?? handler)!.move(pointerOf(e))
      return draw()
    }
    if (stroke) {
      const events = e.getCoalescedEvents?.() ?? [e]
      for (const ev of events.length ? events : [e]) {
        const [ex, ey] = toPicture(view, ...local(ev))
        const [x, y] = stroke.smoother.push(ex, ey)
        stroke.stroke.to(x, y, pressureOf(ev))
      }
      recomposite(stroke.stroke.box)
      return
    }
    if (marquee) {
      marquee.to = [px, py]
      squareMarquee = e.shiftKey
      return draw()
    }
    if (lasso) {
      const last = lasso.points.at(-1)!
      if (Math.hypot(px - last[0], py - last[1]) * view.zoom >= 2) lasso.points.push([px, py])
      return draw()
    }
    if (patchDrag) {
      patchDrag.d = [px - patchDrag.from[0], py - patchDrag.from[1]]
      return draw()
    }
    if (grab && moving) {
      const dx = px - grab.from[0]
      const dy = py - grab.from[1]
      if (grab.edge >= 0) moving.quad = moveEdge(grab.quad, grab.edge, dx, dy)
      else if (grab.corner < 0) moving.quad = grab.quad.map(([x, y]) => [x + dx, y + dy]) as Quad
      else if (e.shiftKey) {
        // even scale about the opposite corner
        const o = grab.quad[(grab.corner + 2) % 4]!
        const c = grab.quad[grab.corner]!
        const k = Math.max(
          0.01,
          ((px - o[0]) * (c[0] - o[0]) + (py - o[1]) * (c[1] - o[1])) /
            Math.max(1e-6, (c[0] - o[0]) ** 2 + (c[1] - o[1]) ** 2),
        )
        moving.quad = scale(grab.quad, k, k, o)
      } else {
        const q = grab.quad.map((c) => [...c]) as Quad
        q[grab.corner] = [grab.quad[grab.corner]![0] + dx, grab.quad[grab.corner]![1] + dy]
        moving.quad = q
      }
      draw()
      return
    }
    draw()
  }

  async function onPointerUp(e: PointerEvent) {
    if (touches.delete(e.pointerId) && pinching) {
      pinching = touches.size ? 'ending' : null
      return
    }
    if (pan) {
      pan = null
      refreshCursor()
    }
    if (pointerTool) {
      const target = pointerTool
      pointerTool = null
      await target.up(pointerOf(e, lastDown.clicks))
      return draw()
    }
    if (stroke) {
      doc.commit(stroke.edit)
      stroke = null
    }
    if (grab) {
      const from = grab.quad
      grab = null
      const m = moving
      const changed = m?.quad.some(([x, y], i) => x !== from[i]![0] || y !== from[i]![1])
      if (m?.framed) {
        // one adjustment of the free transform
        if (changed) {
          m.steps.push(m.quad)
          frameNudged = -Infinity
        }
        renderTransform()
      } else if (changed) {
        // a Move drag: applied on release, one undo step
        renderTransform()
        commitTransform()
      } else cancelTransform()
    }
    if (marquee) {
      const m = marquee
      const [[ax, ay], , [bx, by]] = marqueeQuad(m)
      marquee = null
      // a click without a drag deselects
      if (Math.hypot(bx! - ax!, by! - ay!) * view.zoom < 3) {
        if (m.mode === 'replace') deselect()
        else draw()
      } else select(rectMask(doc.width, doc.height, ax!, ay!, bx!, by!), m.mode)
    }
    if (lasso) {
      const { mode, points } = lasso
      lasso = null
      if (tool === 'contentAwareFill') {
        // the outline's inside is filled at once; the selection stays as it was
        draw()
        if (points.length >= 3) await contentAwareFill(lassoMask(doc.width, doc.height, points))
      } else if (points.length < 3) {
        if (mode === 'replace') deselect()
        else draw()
      } else select(lassoMask(doc.width, doc.height, points), mode)
    }
    if (patchDrag) await finishPatch()
  }

  /** Patch: the selection takes the texture under the dragged outline, blended at its edge */
  async function finishPatch() {
    const drag = patchDrag
    const mask = doc.selection
    patchDrag = null
    if (busy || !drag || !mask || Math.hypot(drag.d[0], drag.d[1]) < 1) return draw()
    const box = bounds(mask, doc.width, doc.height)
    if (!box) return draw()
    busy = true
    notice = t('patching')
    const signal = cancellable()
    try {
      // the notice paints before the blend's module loads and the work starts
      const [{ patchSelection }] = await Promise.all([import('./patch'), nextPaint()])
      signal.throwIfAborted()
      const edit = doc.begin('patch')
      edit.touch(...box)
      await patchSelection(doc.layer.pixels, mask, drag.d[0], drag.d[1], undefined, (share) => {
        notice = t('patchingShare', { percent: percent(share) })
      }, signal)
      // a cancelled patch records no step and leaves the layer as it was
      doc.commit(edit)
      notice = ''
    } catch (error) {
      notice = isPlatformCancellation(error) ? '' : t('patchFailed')
    } finally {
      busy = false
      longJob = null
      draw()
    }
  }

  /** Content-aware fill: the selection (or `mask`) filled from the rest of the picture (PatchMatch) */
  async function contentAwareFill(mask = doc.selection) {
    // one long action at a time: the keys that would start another do nothing
    if (busy) return
    const box = mask && bounds(mask, doc.width, doc.height)
    if (!mask || !box) return
    busy = true
    notice = t('patching')
    const signal = cancellable()
    try {
      // the notice paints before the fill's module loads and the work starts
      const [{ fillSelection }] = await Promise.all([import('./patch'), nextPaint()])
      signal.throwIfAborted()
      const edit = doc.begin('contentAwareFill')
      edit.touch(...box)
      await fillSelection(doc.layer.pixels, mask, undefined, undefined, (share) => {
        notice = t('patchingShare', { percent: percent(share) })
      }, signal)
      // a cancelled fill records no step and leaves the layer as it was
      doc.commit(edit)
      notice = ''
    } catch (error) {
      notice = isPlatformCancellation(error) ? '' : t('patchFailed')
    } finally {
      busy = false
      if (longJob?.signal === signal) longJob = null
      draw()
    }
  }

  function onWheel(e: WheelEvent) {
    e.preventDefault()
    const [sx, sy] = local(e)
    if (e.ctrlKey || e.metaKey) view = zoomAbout(view, view.zoom * Math.exp(-e.deltaY * 0.002), sx, sy)
    else view = { ...view, x: view.x - (e.shiftKey ? e.deltaY : e.deltaX), y: view.y - (e.shiftKey ? 0 : e.deltaY) }
  }

  // ---- text ----
  let text = $state<{ x: number; y: number; value: string } | null>(null)
  /** the text layer the open box edits again (Text stays editable); plain, not a state proxy */
  let textLayer: Layer | null = null
  let textArea = $state<HTMLTextAreaElement>()
  /** what a pack's Text options add (src/text/commit.ts) */
  const textBox = $state<TextBox>({ extra: {}, css: '' })
  const textCommit = () => import('./text/commit')
  function startText(px: number, py: number) {
    text = { x: px, y: py, value: '' }
    // the commit's module is ready by the time the text is committed
    void textCommit()
    requestAnimationFrame(() => textArea?.focus())
  }
  /** a click with the Text tool: the text layer under it opens again, else a new box */
  async function textClick(px: number, py: number) {
    const texts = doc.layers.filter((l) => l.text && l.visible && !l.kind)
    if (!texts.length) return startText(px, py)
    const { textAt, textBoxOf } = await textCommit()
    const reach = 4 / view.zoom
    // the topmost text layer whose lettering is under the click
    const hit = [...texts].reverse().find((l) => {
      const [x0, y0, x1, y1] = textBoxOf(l)
      return px >= x0 - reach && px <= x1 + reach && py >= y0 - reach && py <= y1 + reach
    })
    if (!hit) return startText(px, py)
    const at = textAt(hit)
    font = at.font
    fontSize = at.size
    bold = at.bold
    colors.foreground = at.color
    textBox.extra = at.box.extra
    textBox.css = at.box.css
    // the old lettering hides while its box is open
    hit.visible = false
    recomposite()
    textLayer = hit
    text = { x: at.x, y: at.y, value: at.value }
    requestAnimationFrame(() => textArea?.focus())
  }
  /** closes the text box without a change; a text layer being edited shows again */
  function dropText() {
    if (textLayer) {
      textLayer.visible = true
      recomposite()
    }
    textLayer = null
    text = null
  }
  async function commitText() {
    const current = text
    const layer = textLayer
    dropText()
    if (!current || !current.value.trim()) return
    const spec = { x: current.x, y: current.y, value: current.value, font, size: fontSize, bold, color: colors.foreground, box: $state.snapshot(textBox) }
    const commit = await textCommit()
    if (layer) await commit.editText(ctx, layer, spec)
    else await commit.commitText(ctx, spec)
  }

  // ---- transform (the Move tool) ----
  /**
   * The pixels being moved: a Move drag (applied on release) or the pending free transform
   * (`framed`: its frame and handles show until it is applied). `base` keeps the original
   * pixels and `quad` the accumulated corners, so every redraw, and the result, is resampled
   * once from the original; `steps` holds the corners after each adjustment (Ctrl/⌘+Z).
   */
  let moving = $state.raw<{
    box: Box
    quad: Quad
    base: Uint8ClampedArray
    mask: Uint8Array | null
    edit: TileEdit
    framed: boolean
    steps: Adjustments<Quad>
  } | null>(null)
  let grab: { corner: number; edge: number; from: Point; quad: Quad; shift: boolean } | null = null

  /** starts moving the selection's pixels (or the layer's); returns what `moving` became */
  function startTransform(label: Key = 'freeTransform', framed = true) {
    const box = doc.selection ? bounds(doc.selection, doc.width, doc.height) : ([0, 0, doc.width, doc.height] as Box)
    if (!box) return null
    const edit = doc.begin(label)
    edit.touchAll()
    const quad = boxQuad(box)
    return (moving = {
      box,
      quad,
      base: new Uint8ClampedArray(doc.layer.pixels.data),
      mask: doc.selection,
      edit,
      framed,
      steps: new Adjustments(quad),
    })
  }
  function renderTransform() {
    if (!moving) return
    const p = doc.layer.pixels
    p.data.set(moving.base)
    const moved = transformPixels(p, moving.mask, moving.box, moving.quad)
    if (moving.mask) {
      doc.selection = moved
      rebuildAnts()
    }
    recomposite()
  }
  /** a flip or a rotation of the Move tool's options: an adjustment of the free transform (started if need be) */
  function transformBy(change: (q: Quad) => Quad) {
    if (!moving) startTransform()
    if (!moving) return
    moving = { ...moving, quad: change(moving.quad) }
    moving.steps.push(moving.quad)
    frameNudged = -Infinity
    renderTransform()
  }
  function commitTransform() {
    if (!moving) return
    const { edit, quad, box } = moving
    // every adjustment stepped back: nothing to apply
    if (quad.every(([x, y], i) => x === boxQuad(box)[i]![0] && y === boxQuad(box)[i]![1])) return cancelTransform()
    moving = null
    grab = null
    doc.commit(edit)
  }
  function cancelTransform() {
    if (!moving) return
    doc.layer.pixels.data.set(moving.base)
    doc.selection = moving.mask
    moving = null
    grab = null
    rebuildAnts()
    recomposite()
  }
  /** the Move tool's pending transform (a drag under way, or the free transform) */
  function transformPending(): Pending | null {
    const m = moving
    if (!m) return null
    const show = () => {
      grab = null
      if (!moving) return
      moving = { ...moving, quad: m.steps.current }
      renderTransform()
    }
    return {
      undo: () => (m.steps.undo() ? show() : cancelTransform()),
      redo: () => {
        if (m.steps.redo()) show()
      },
      canRedo: m.steps.canRedo,
    }
  }

  /** the last arrow-key nudge of the Move tool: when, and its undo step */
  let nudged: { time: number; step: Step | null } = { time: -Infinity, step: null }
  /** the last nudge of the free transform's frame (a run of them is one adjustment) */
  let frameNudged = -Infinity
  /** the arrow keys: the selection's outline, or with the Move tool its pixels (or the layer's) */
  function nudge(e: KeyboardEvent, by: number): boolean {
    const d = { ArrowLeft: [-by, 0], ArrowRight: [by, 0], ArrowUp: [0, -by], ArrowDown: [0, by] }[e.key]
    if (!d) return false
    const [dx, dy] = d as [number, number]
    if (tool === 'move') {
      const shift = (q: Quad) => q.map(([x, y]) => [x + dx, y + dy]) as Quad
      const now = performance.now()
      if (moving?.framed) {
        // inside the pending free transform: its frame moves, a run of nudges as one adjustment
        moving = { ...moving, quad: shift(moving.quad) }
        moving.steps.push(moving.quad, now - frameNudged < 1000)
        renderTransform()
        // the second counts from the end of this nudge: a slow one still joins the next
        frameNudged = performance.now()
        return true
      }
      // a drag under way keeps the pixels
      if (moving) return true
      const started = startTransform('move', false)
      if (!started) return true
      moving = { ...started, quad: shift(started.quad) }
      renderTransform()
      // applied at once; nudges less than a second apart are one undo step, the second
      // counted from the end of the last nudge (a slow one still joins the next)
      const { edit } = started
      moving = null
      const step = doc.commitInto(edit, now - nudged.time < 1000 ? nudged.step : null)
      nudged = { time: performance.now(), step }
      return true
    }
    if (!doc.selection) return false
    setSelection(shiftMask(doc.selection, doc.width, doc.height, dx, dy))
    return true
  }

  // ---- modes (Liquify's full-canvas mode, Move's Warp) ----
  /** the mode under way, which has taken the canvas from the tool's own handler */
  let mode = $state.raw<{ handler: ToolHandler; saved: ToolHandler | null } | null>(null)
  function enterMode(next: ToolHandler) {
    exitMode()
    if (text) void commitText()
    commitTransform()
    mode = { handler: next, saved: handler }
    handler = next
    next.activate?.()
    draw()
  }
  function exitMode() {
    if (!mode) return
    const { handler: ended, saved } = mode
    mode = null
    ended.deactivate?.()
    handler = saved
    draw()
  }
  /** a tool's mode button or keys: chooses the tool, then loads and starts the mode */
  async function startMode(def: ModeDef) {
    if (mode) return
    if (tool !== def.tool) await choose(def.tool)
    if (tool !== def.tool) return
    commitTransform()
    busy = true
    try {
      enterMode((await def.load())(ctx))
    } finally {
      busy = false
    }
  }
  /** the last filter applied, which Ctrl/⌘+Alt+F runs again */
  let lastFilter: ((ctx: ToolContext) => void | Promise<void>) | null = null

  // ---- the layer model (src/layers/, loaded when a document first needs it) ----
  type LayersPanelComponent = Component<{ ctx: ToolContext; onSelect: (index: number, target: 'pixels' | 'mask') => void }>
  let LayersPanel = $state.raw<LayersPanelComponent | null>(null)
  async function layersModel() {
    const model = await import('./layers/model')
    model.install(doc)
    return model
  }
  $effect(() => {
    void version
    if (LayersPanel || !doc.advanced) return
    void Promise.all([layersModel(), import('./layers/LayersPanel.svelte')]).then(([, panel]) => {
      LayersPanel = panel.default as unknown as LayersPanelComponent
      recomposite()
    })
  })
  function selectLayer(index: number, target: 'pixels' | 'mask' = 'pixels') {
    settle()
    doc.active = index
    doc.target = target
    version++
  }
  /** Ctrl/⌘-click on a layer in the simple list: its alpha as the selection */
  function layerSelection(index: number) {
    const layer = doc.layers[index]
    if (!layer || layer.kind) return
    const mask = new Uint8Array(doc.width * doc.height)
    for (let p = 0; p < mask.length; p++) mask[p] = layer.pixels.data[p * 4 + 3]!
    setSelection(mask, true)
  }
  /** the adjustments for the New adjustment layer menu (loaded with it) */
  let adjustments = $state.raw<readonly { id: string; name: Key }[]>([])
  async function adjustmentMenu(button: HTMLElement) {
    if (menu?.id === 'adjustment') return void (menu = null)
    adjustments = (await import('./adjust/registry')).ADJUSTMENTS
    openMenu('adjustment', button)
  }
  async function newAdjustmentLayer(id: string) {
    await layersModel()
    await (await import('./layers/adjustment.svelte')).newAdjustmentLayer(ctx, id)
  }

  // ---- commands ----
  /** an edit that finishPending would apply and close: a mode, the Move frame, a text box or a tool's pending operation */
  export function editing() {
    return !!mode || !!moving || !!text || !!handler?.pending?.()
  }
  /** applies what is under way (Save, Export, Apply in the modal) */
  export function finishPending() {
    if (text) void commitText()
    commitTransform()
    if (!handler?.pending || handler.pending()) handler?.commit?.()
    exitMode()
  }
  /**
   * Before any other step starts (`doc.settle`): the pending transform and the tool's
   * pending operation are applied, without a question (a mode stays: it has the canvas)
   */
  let settling = false
  function settle() {
    if (settling) return
    settling = true
    try {
      commitTransform()
      if (!mode && handler?.pending?.()) handler.commit?.()
    } finally {
      settling = false
    }
  }
  doc.settle = settle

  /**
   * What is pending that Ctrl/⌘+Z steps back through before the history (docs/spec/
   * image-editor.md, Pending operations): the mode, the Move tool's transform or the tool's own
   */
  function pendingOp(): Pending | null {
    if (mode) {
      const { handler: modal } = mode
      return (
        modal.pending?.() ?? {
          undo: () => {
            modal.cancel?.()
            exitMode()
          },
          redo: () => {},
          canRedo: false,
        }
      )
    }
    return transformPending() ?? handler?.pending?.() ?? null
  }
  /** a pointer gesture under way (a stroke, an outline, a drag) */
  const gesture = () => Boolean(pointerTool || stroke || marquee || lasso || patchDrag)
  /** Ctrl/⌘+Z, Edit › Undo and the hosts' Undo: inside a pending operation its last adjustment, else the last step */
  export function undo() {
    // a long action is writing its step
    if (busy) return
    const pending = pendingOp()
    if (pending) {
      pending.undo()
      return draw()
    }
    if (gesture()) return dropGesture()
    handler?.cancel?.()
    doc.undo()
  }
  /** Ctrl/⌘+Shift+Z, Ctrl+Y: inside a pending operation its adjustment stepped back, else the step undone */
  export function redo() {
    if (busy) return
    const pending = pendingOp()
    if (pending) {
      if (pending.canRedo) pending.redo()
      return draw()
    }
    if (gesture()) return
    handler?.cancel?.()
    doc.redo()
  }
  /** what Undo and Redo can do now, for the Edit menu and the hosts' buttons */
  const canUndo = $derived.by(() => {
    void [version, ticks, busy, moving, mode, handler]
    return !busy && (!!pendingOp() || doc.history.canUndo)
  })
  const canRedo = $derived.by(() => {
    void [version, ticks, busy, moving, mode, handler]
    if (busy) return false
    const pending = pendingOp()
    return pending ? pending.canRedo : doc.history.canRedo
  })
  $effect(() => {
    const can = { undo: canUndo, redo: canRedo }
    untrack(() => onHistory(can))
  })

  /** Rotate and flip the image (Image menu): what is under way is applied first, as Enter would */
  async function turnImage(turn: Turn) {
    if (text) await commitText()
    finishPending()
    busy = true
    try {
      await nextPaint()
      ;(await import('./size/turn')).turnImage(doc, turn)
    } finally {
      busy = false
    }
  }

  /** Fit canvas to content (Image menu), after what is under way is applied */
  async function fitCanvas() {
    if (text) await commitText()
    finishPending()
    busy = true
    try {
      await nextPaint()
      ;(await import('./size/fit')).fitCanvas(doc)
    } finally {
      busy = false
    }
  }

  /** the cut-out dialog on the active layer; the notice shows (painted) while the layer is
   * prepared and while the result is applied, the dialog its own progress in between */
  async function removeBackground() {
    busy = true
    notice = t('removingBackground')
    // the notice's Cancel and Escape: nothing opens or changes after it
    let signal = cancellable()
    try {
      await nextPaint()
      signal.throwIfAborted()
      const layer = doc.layer
      const c = document.createElement('canvas')
      c.width = doc.width
      c.height = doc.height
      c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(layer.pixels.data), doc.width, doc.height), 0, 0)
      // the encoding cannot be stopped: its answer is dropped
      const blob = await untilAborted(new Promise<Blob | null>((resolve) => c.toBlob(resolve, 'image/png')), signal)
      if (!blob) return
      const { openRemoveBackground } = await untilAborted(import('@gladoffice/cutout'), signal)
      // the dialog has its own Cancel
      notice = ''
      longJob = null
      const result = await openRemoveBackground({ src: blob, lang })
      if (!result) return
      notice = t('removingBackground')
      signal = cancellable()
      const [{ applyAlpha }] = await untilAborted(Promise.all([import('./cutout'), nextPaint()]), signal)
      doc.edit('removeBackground', (p) => applyAlpha(p, result.pixels), layer)
    } catch (error) {
      if (!isPlatformCancellation(error)) throw error
    } finally {
      notice = ''
      busy = false
      longJob = null
    }
  }

  async function addPicture() {
    const picture = await openPicture?.()
    if (!picture) return
    doc.addLayer(fitInto(picture, doc.width, doc.height), t('layerName', { n: doc.layers.length + 1 }), 'addPicture')
  }
  const newLayer = () => doc.addLayer(blank(doc.width, doc.height), t('layerName', { n: doc.layers.length + 1 }))

  // ---- Cut, copy and paste (docs/spec/image-editor.md) ----
  /** the picture as a new layer, centred on the selection's bounds or the canvas; one step */
  async function pastePicture(blob: Blob) {
    const { decode } = await import('./codec')
    let picture: Pixels
    try {
      picture = (await decode(blob)).pixels
    } catch {
      notice = t('cannotOpen')
      return
    }
    const box = doc.selection && bounds(doc.selection, doc.width, doc.height)
    doc.addLayer(placeAt(picture, doc.width, doc.height, box), t('layerName', { n: doc.layers.length + 1 }), 'paste')
  }
  // ---- a picture dropped on the canvas (docs/spec/image-editor.md, Menus beside File) ----
  /** the one picture file of a drop; null when it holds anything else, which the shell opens */
  function droppedPicture(e: DragEvent): File | null {
    const files = [...(e.dataTransfer?.files ?? [])]
    if (files.length !== 1 || busy || dialog || mode) return null
    const [file] = files as [File]
    return file.type.startsWith('image/') || /\.(heic|heif|tiff?|psd|tga|jxl|dng|cr2|cr3|nef|arw|orf|rw2|raf)$/i.test(file.name) ? file : null
  }
  function onDragOver(e: DragEvent) {
    if (!e.dataTransfer?.types.includes('Files')) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'copy'
  }
  /** as Add picture as layer: centred, scaled down to fit, one undo step */
  async function onDrop(e: DragEvent) {
    const file = droppedPicture(e)
    if (!file) return
    e.preventDefault()
    if (text) await commitText()
    finishPending()
    const { decode } = await import('./codec')
    let picture: Pixels
    try {
      picture = (await decode(file)).pixels
    } catch {
      notice = t('cannotOpen')
      return
    }
    doc.addLayer(fitInto(picture, doc.width, doc.height), t('layerName', { n: doc.layers.length + 1 }), 'addPicture')
  }
  /** Edit › Paste: the async Clipboard API; when refused, Ctrl/⌘+V (whose paste event needs no permission) */
  async function pasteFromMenu() {
    const found = await readClipboardPicture()
    if (found === 'refused') notice = t('pastePressKeys', { keys: keyHint('paste') })
    else if (found === 'none') notice = t('pasteNoPicture')
    else await pastePicture(found)
  }
  /** whether a clipboard event is the editor's: visible, no dialog, not in a text field */
  function ours(e: ClipboardEvent) {
    if (!root || root.closest('[hidden]') || dialog || mode) return false
    const target = e.target instanceof Element ? e.target : null
    return !target?.closest('input, textarea, select, [contenteditable]')
  }
  /**
   * Copy, and with `cut` clear the copied pixels afterwards (the Delete key's clearing, one
   * step named Cut); nothing is cleared when the write fails. `refused` is what the status
   * bar says then.
   */
  async function copyPixels(cut: boolean, refused: string) {
    if (doc.layer.kind) {
      notice = t('noPixels')
      return
    }
    const picture = selectedPixels(doc.layer.pixels, doc.selection)
    if (!picture) return
    const layer = doc.layer
    const mask = doc.selection
    if (!(await writePicture(picture))) notice = refused
    else if (cut) doc.edit('cut', (p) => clearSelected(p, mask), layer)
  }
  const copyFromMenu = (cut: boolean) => void copyPixels(cut, t('copyPressKeys', { keys: keyHint(cut ? 'cut' : 'copy') }))
  /** Ctrl/⌘+C, Ctrl/⌘+X: text selected on the page stays the browser's */
  function onCopy(e: ClipboardEvent) {
    const text = window.getSelection()
    if (!ours(e) || (text && !text.isCollapsed)) return
    e.preventDefault()
    e.stopImmediatePropagation()
    void copyPixels(e.type === 'cut', t('copyFailed'))
  }
  /** Ctrl/⌘+V: a picture on the clipboard; anything else, or a paste into a field, is left alone */
  function onPaste(e: ClipboardEvent) {
    if (!ours(e)) return
    const file = pictureIn(e.clipboardData)
    if (!file) return
    e.preventDefault()
    e.stopImmediatePropagation()
    void pastePicture(file)
  }

  // ---- choosing tools ----
  /** another tool: what is pending is applied first, without a question (Pending operations) */
  async function choose(next: ToolId) {
    const def = toolDefs.get(next)
    if (!def || mode) return
    lastUsed[def.group] = next
    if (next === tool) return
    if (text) void commitText()
    commitTransform()
    if (handler) {
      // a tool that says what it has pending is committed only when something is
      if (!handler.pending || handler.pending()) handler.commit?.()
      handler.deactivate?.()
    }
    patchDrag = marquee = lasso = null
    tool = next
    handler = null
    if ('builtin' in def) return draw()
    let made = handlers.get(next)
    if (!made) {
      let factory = 'create' in def ? def.create : null
      if ('load' in def) {
        busy = true
        try {
          factory = await def.load()
        } finally {
          busy = false
        }
      }
      if (!factory || tool !== next) return
      made = factory(ctx)
      handlers.set(next, made)
    }
    handler = made
    made.activate?.()
    draw()
  }

  function swapColors() {
    ;[colors.foreground, colors.background] = [colors.background, colors.foreground]
  }
  /** black on white, the start values */
  function resetColors() {
    colors.foreground = '#000000'
    colors.background = '#ffffff'
  }
  /** the digit keys: the tool's opacity (its strength), else the active layer's */
  function setAmount(percent: number) {
    if (handler?.amount?.(percent)) return
    if (!handler && (tool === 'brush' || tool === 'eraser')) brush.opacity = percent
    else if (!handler && tool === 'smudge') brush.strength = percent
    else doc.setLayer(doc.active, { opacity: percent / 100 })
  }
  const sizeStep = (size: number) => (size < 10 ? 1 : size < 50 ? 5 : size < 100 ? 10 : 25)
  const zoomBy = (dir: 1 | -1) => (view = zoomAbout(view, step(view.zoom, dir), vw / 2, vh / 2))

  /** Enter: what is under way is finished */
  function commitKey(): boolean {
    // a long action is under way: Enter waits for it (Escape stops it)
    if (busy) return true
    if (mode) {
      mode.handler.commit?.()
      exitMode()
      return true
    }
    if (handler?.commit?.()) return true
    if (moving) {
      commitTransform()
      return true
    }
    if (tool === 'contentAwareFill' && doc.selection) {
      void contentAwareFill()
      return true
    }
    return false
  }

  /** what each row of the key table does; false: nothing to do, the key goes on */
  const actions: Record<string, (e: KeyboardEvent) => unknown> = {
    brushSize: (e) => {
      const up = eventKey(e) === ']'
      brush.size = Math.min(300, Math.max(1, brush.size + (up ? 1 : -1) * sizeStep(up ? brush.size : brush.size - 1)))
    },
    hardness: (e) => {
      brush.hardness = Math.min(100, Math.max(0, brush.hardness + (eventKey(e) === ']' ? 25 : -25)))
    },
    amount: (e) => setAmount(Number(eventKey(e)) * 10 || 100),
    commit: commitKey,
    cancel: () => escape(),
    swapColors,
    resetColors,
    fillForeground: () => fillWith('foreground'),
    fillBackground: () => fillWith('background'),
    selectAll,
    deselect,
    reselect,
    invert,
    deleteSelected,
    nudge: (e) => nudge(e, 1),
    nudgeMore: (e) => nudge(e, 10),
    freeTransform: () => {
      void choose('move').then(() => moving || startTransform())
    },
    layerViaCopy,
    mergeDown: () => doc.mergeDown(),
    newLayer,
    fit: () => {
      view = fit(doc.width, doc.height, vw, vh)
    },
    actualSize: () => {
      view = zoomAbout(view, 1, vw / 2, vh / 2)
    },
    zoomIn: () => zoomBy(1),
    zoomOut: () => zoomBy(-1),
    holdHand: () => {
      held = 'hand'
    },
    holdZoom: () => {
      held = 'zoom'
    },
    shortcuts: () => {
      shortcutsOpen = true
    },
    undo,
    redo,
    stepBackward: undo,
    repeatFilter: () => {
      if (!lastFilter) return false
      // a long action is under way: the filter waits (the key is still used)
      if (!busy) void lastFilter(ctx)
    },
  }

  function act(row: KeyRow, e: KeyboardEvent): boolean {
    if (row.id.startsWith('tool:')) {
      const g = rail.find((x) => `tool:${x.group.id}` === row.id)!
      void choose(shownTool(g).id)
      return true
    }
    if (row.id === 'toolNext') {
      const g = rail.find((x) => x.group.letter === eventKey(e))!
      const tools = g.tools
      void choose(tools[(tools.indexOf(shownTool(g)) + 1) % tools.length]!.id)
      return true
    }
    if (row.id.startsWith('mode:')) {
      void startMode(modes.find((m) => `mode:${m.id}` === row.id)!)
      return true
    }
    if (row.id.startsWith('command:')) {
      const command = commands.find((c) => `command:${c.id}` === row.id)!
      runCommand(command)
      return true
    }
    return actions[row.id]?.(e) !== false
  }

  function onKey(e: KeyboardEvent) {
    // a Picture tab in the background stays mounted, hidden: the keys are the visible one's
    if (!root || root.closest('[hidden]')) return
    const target = e.target instanceof Element ? e.target : null
    if (target?.closest('input, textarea, select, [contenteditable]')) return
    const used = () => {
      e.preventDefault()
      e.stopImmediatePropagation()
    }
    if (flyout || menu) {
      if (popupKey(e)) used()
      return
    }
    if (shortcutsOpen) {
      if (e.key === 'Escape') {
        shortcutsOpen = false
        used()
      }
      return
    }
    // a focused button takes its own Enter; but a button of the options bar that is not a
    // Cancel or a menu (Flip, Rotate, Swap sides) leaves Enter to what is under way: Enter
    // applies it, as the hint says (usability review, 2026-11-13)
    if (e.key === 'Enter' && target?.closest('button, a')) {
      const own = !target.closest('.pe-options') || target.closest('[aria-haspopup], [data-pe-cancel]')
      if (!own && !dialog && !e.repeat && commitKey()) {
        draw()
        used()
      }
      return
    }
    if (dialog) {
      if (e.key === 'Enter' || e.key === 'Escape') {
        closeDialog(e.key === 'Enter' ? 'ok' : 'cancel')
        used()
      }
      return
    }
    if (e.key === 'Alt') altDown = true
    if (handler?.key?.(e)) return used()
    const row = findRow(keyRows, e)
    if (!row || row.passive || !act(row, e)) return
    used()
  }
  function onKeyUp(e: KeyboardEvent) {
    if (e.key === ' ') held = null
    if (e.key === 'Alt') altDown = false
  }
  // in the capture phase, so the host editor under the modal never sees our keys
  $effect(() => {
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('keyup', onKeyUp, true)
    window.addEventListener('paste', onPaste, true)
    window.addEventListener('copy', onCopy, true)
    window.addEventListener('cut', onCopy, true)
    return () => {
      window.removeEventListener('paste', onPaste, true)
      window.removeEventListener('copy', onCopy, true)
      window.removeEventListener('cut', onCopy, true)
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('keyup', onKeyUp, true)
    }
  })

  /** what the host's Escape should do first: true when the editor used it */
  export function escape(): boolean {
    // a long job that can be stopped (a content-aware fill, a spot heal)
    if (longJob) {
      longJob.abort()
      return true
    }
    if (shortcutsOpen) {
      shortcutsOpen = false
      return true
    }
    if (flyout || menu) {
      closePopups()
      return true
    }
    if (dialog) {
      closeDialog('cancel')
      return true
    }
    if (mode) {
      mode.handler.cancel?.()
      exitMode()
      return true
    }
    if (handler?.cancel?.()) {
      draw()
      return true
    }
    if (patchDrag || marquee || lasso) {
      patchDrag = marquee = lasso = null
      draw()
      return true
    }
    if (text) {
      dropText()
      return true
    }
    if (moving) {
      cancelTransform()
      return true
    }
    return false
  }

  // ---- the rail's flyouts and the options bar's menus ----
  let flyout = $state.raw<{ group: RailGroup; x: number; y: number } | null>(null)
  type MenuId = 'edit' | 'select' | 'image' | 'filter' | 'adjustment'
  let menu = $state.raw<{ id: MenuId; x: number; y: number } | null>(null)
  let popup = $state<HTMLDivElement>()
  let shortcutsOpen = $state(false)
  /** on a phone, the Layers and History column as a sheet over the canvas (Look › On a phone) */
  let layersOpen = $state(false)
  const layersId = $props.id()

  // ---- the start card of a new image (Start card and canvas size) ----
  let starting = $state(untrack(() => Boolean(start) && !doc.history.steps.length))
  /** Start drawing: the blank picture at the chosen size and background, not an undo step */
  function startDrawing(width: number, height: number, transparent: boolean) {
    starting = false
    const first = blank(width, height)
    if (!transparent) first.data.fill(255)
    if (width !== doc.width || height !== doc.height || transparent) doc.restart(first)
  }
  let press: { timer: ReturnType<typeof setTimeout>; fired: boolean } | null = null

  function closePopups() {
    flyout = null
    menu = null
  }
  function openFlyout(group: RailGroup, button: HTMLElement) {
    const r = button.closest('.pe-group')!.getBoundingClientRect()
    menu = null
    flyout = { group, x: r.right + 4, y: r.top }
  }
  function openMenu(id: MenuId, button: HTMLElement) {
    if (menu?.id === id) return void (menu = null)
    const r = button.getBoundingClientRect()
    flyout = null
    menu = { id, x: Math.max(8, Math.min(r.left, window.innerWidth - 268)), y: r.bottom + 2 }
  }
  // a popup stays inside the window: one that would cross its edge moves back in
  $effect(() => {
    const at = flyout ?? menu
    if (!popup || !at) return
    const { width, height } = popup.getBoundingClientRect()
    const x = Math.max(8, Math.min(at.x, window.innerWidth - 8 - width))
    const y = Math.max(8, Math.min(at.y, window.innerHeight - 8 - height))
    if (x === at.x && y === at.y) return
    if (flyout) flyout = { ...flyout, x, y }
    else if (menu) menu = { ...menu, x, y }
  })
  // the popup takes the focus: its current row, else its first
  $effect(() => {
    if (!popup) return
    const rows = [...popup.querySelectorAll<HTMLElement>('[role^="menuitem"]:not(:disabled)')]
    ;(rows.find((row) => row.getAttribute('aria-checked') === 'true') ?? rows[0])?.focus()
  })
  // a press outside closes it (the buttons that open one toggle it themselves)
  $effect(() => {
    if (!flyout && !menu) return
    const outside = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null
      if (!target?.closest('.pe-popup, [aria-haspopup]')) closePopups()
    }
    window.addEventListener('pointerdown', outside, true)
    return () => window.removeEventListener('pointerdown', outside, true)
  })
  /** the arrow keys move through the popup's rows, Escape closes it */
  function popupKey(e: KeyboardEvent): boolean {
    if (e.key === 'Escape') {
      closePopups()
      return true
    }
    const rows = [...(popup?.querySelectorAll<HTMLElement>('[role^="menuitem"]:not(:disabled)') ?? [])]
    const at = rows.indexOf(document.activeElement as HTMLElement)
    const move = { ArrowDown: 1, ArrowUp: -1, Home: -Infinity, End: Infinity }[e.key]
    if (move === undefined || !rows.length) return false
    const next = move === -Infinity ? 0 : move === Infinity ? rows.length - 1 : (at + move + rows.length) % rows.length
    rows[next]!.focus()
    return true
  }

  function pressStart(e: PointerEvent, group: RailGroup) {
    if (e.button !== 0 || group.tools.length < 2) return
    const button = e.currentTarget as HTMLElement
    const current = { fired: false, timer: setTimeout(() => {
      current.fired = true
      openFlyout(group, button)
    }, 400) }
    press = current
  }
  function pressEnd() {
    if (press && !press.fired) {
      clearTimeout(press.timer)
      press = null
    }
  }
  function groupClick(group: RailGroup) {
    const longPress = press?.fired
    press = null
    if (!longPress) void choose(shownTool(group).id)
  }

  const layersTopFirst = $derived.by(() => {
    void version
    return doc.layers.map((layer, index) => ({ layer, index })).reverse()
  })
  const active = $derived.by(() => {
    void version
    return doc.active
  })
  const advanced = $derived.by(() => {
    void version
    return doc.advanced
  })
  /** the active layer's fields (read here: the layers are plain objects) */
  const activeLayer = $derived.by(() => {
    void version
    const layer = doc.layers[doc.active]
    return { blend: layer?.blend, group: layer?.kind === 'group', mask: Boolean(layer?.mask) }
  })
  /** the extra options packs add to the active tool, loaded when it is first chosen */
  let extras = $state.raw(new Map<OptionsDef, Component<ExtraOptionsProps>>())
  $effect(() => {
    for (const def of extraOptions)
      if (def.tool === tool && !extras.has(def))
        void def.load().then((component) => (extras = new Map(extras).set(def, component)))
  })
  const activeOpacity = $derived.by(() => {
    void version
    return Math.round((doc.layers[doc.active]?.opacity ?? 1) * 100)
  })
  const size = $derived.by(() => {
    void version
    return { width: doc.width, height: doc.height }
  })
  const hasSelection = $derived(Boolean(selectionVersion && doc.selection))
  /** the commands that cannot run now */
  const commandsOff = $derived.by(() => {
    void [version, selectionVersion]
    return new Set(commands.filter((c) => c.enabled && !c.enabled(ctx)).map((c) => c.id))
  })
  const activeDef = $derived(toolDefs.get(tool)!)
  const activeGroup = $derived(activeDef.group)
  const zoomPercent = $derived(Math.round(view.zoom * 100))
  /** the selection's bounds, while there is one (the status bar) */
  const selectionSize = $derived.by(() => {
    if (!selectionVersion || !doc.selection) return null
    const box = bounds(doc.selection, doc.width, doc.height)
    return box && { width: box[2] - box[0], height: box[3] - box[1] }
  })
  const textStyle = $derived(
    text
      ? `left:${view.x + text.x * view.zoom}px;top:${view.y + text.y * view.zoom}px;font:${bold ? 'bold ' : ''}${fontSize * view.zoom}px "${font}";color:${colors.foreground};${textBox.css}`
      : '',
  )
</script>

{#snippet menus()}
  <span class="pe-menubar">
      <button
        type="button"
        class="pe-text-button"
        aria-haspopup="menu"
        aria-expanded={menu?.id === 'edit'}
        onclick={(e) => openMenu('edit', e.currentTarget)}
        data-pe-edit-menu>{t('editMenu')} <Icon icon={ChevronDown} size={12} /></button
      >
      <button
        type="button"
        class="pe-text-button"
        aria-haspopup="menu"
        aria-expanded={menu?.id === 'select'}
        onclick={(e) => openMenu('select', e.currentTarget)}
        data-pe-select-menu>{t('selectMenu')} <Icon icon={ChevronDown} size={12} /></button
      >
      <button
        type="button"
        class="pe-text-button"
        aria-haspopup="menu"
        aria-expanded={menu?.id === 'image'}
        onclick={(e) => openMenu('image', e.currentTarget)}
        data-pe-image-menu>{t('imageMenu')} <Icon icon={ChevronDown} size={12} /></button
      >
      {#if hasFilters}
        <button
          type="button"
          class="pe-text-button"
          aria-haspopup="menu"
          aria-expanded={menu?.id === 'filter'}
          onclick={(e) => openMenu('filter', e.currentTarget)}
          data-pe-filter-menu>{t('filterMenu')} <Icon icon={ChevronDown} size={12} /></button
        >
      {/if}
  </span>
{/snippet}

<div class="pe-root" bind:this={root} data-image-editor data-pe-starting={starting && start ? '' : undefined}>
  <div class="pe-head">{#if head}{@render head(menus)}{:else}{@render menus()}{/if}</div>
  <div class="pe-options" role="toolbar" aria-label={t(activeDef.name)} data-pe-options>
    {#if handler?.options}
      {@const Options = handler.options}
      <Options {ctx} {handler} />
    {:else if tool === 'brush' || tool === 'eraser' || tool === 'smudge'}
      <BrushSize {brush} label={t('size')} />
      {#if tool !== 'smudge'}
        <label>{t('opacity')} <input type="range" min="1" max="100" bind:value={brush.opacity} data-pe-opacity /><span class="pe-num">{brush.opacity}</span></label>
        <label>{t('hardness')} <input type="range" min="0" max="100" bind:value={brush.hardness} data-pe-hardness /><span class="pe-num">{brush.hardness}</span></label>
      {/if}
      <label>{t('smoothing')} <input type="range" min="0" max="90" bind:value={brush.smoothing} /><span class="pe-num">{brush.smoothing}</span></label>
      {#if tool === 'smudge'}
        <label>{t('strength')} <input type="range" min="1" max="100" bind:value={brush.strength} /><span class="pe-num">{brush.strength}</span></label>
      {/if}
    {:else if tool === 'text'}
      <label>{t('font')}
        <select bind:value={font}>
          {#each fonts as family (family)}<option value={family}>{family}</option>{/each}
        </select></label
      >
      <label>{t('fontSize')} <input type="number" min="4" max="1000" bind:value={fontSize} class="pe-number" /></label>
      <label><input type="checkbox" bind:checked={bold} /> {t('bold')}</label>
      <span class="pe-hint">{t('textHint')}</span>
    {:else if tool === 'selectColor'}
      <label>{t('tolerance')} <input type="range" min="0" max="100" bind:value={tolerance} data-pe-tolerance /><span class="pe-num">{tolerance}</span></label>
      <label><input type="checkbox" bind:checked={contiguous} /> {t('contiguous')}</label>
      <span class="pe-hint">{t('selectHint')}</span>
    {:else if tool === 'move'}
      <button type="button" title={t('flipH')} aria-label={t('flipH')} onclick={() => transformBy(flipH)} data-pe-flip-h><Icon icon={FlipHorizontal2} size={16} /></button>
      <button type="button" title={t('flipV')} aria-label={t('flipV')} onclick={() => transformBy(flipV)}><Icon icon={FlipVertical2} size={16} /></button>
      <button type="button" title={t('rotateLeft')} aria-label={t('rotateLeft')} onclick={() => transformBy((q) => rotate(q, -90))}><Icon icon={RotateCcw} size={16} /></button>
      <button type="button" title={t('rotateRight')} aria-label={t('rotateRight')} onclick={() => transformBy((q) => rotate(q, 90))}><Icon icon={RotateCw} size={16} /></button>
      {#if moving?.framed}
        <span class="pe-pending"
          ><button type="button" class="pe-text-button" onclick={cancelTransform} data-pe-cancel>{t('cancel')}</button
          ><button type="button" class="pe-text-button pe-primary" onclick={commitTransform} data-pe-transform-apply>{t('apply')}</button></span
        >
      {/if}
      <span class="pe-hint">{t('transformHint')}</span>
    {:else if tool === 'selectRect' || tool === 'lasso'}
      <span class="pe-hint">{t('selectHint')}</span>
    {:else if tool === 'patch'}
      <span class="pe-hint">{t('patchSourceHint')}</span>
    {:else if tool === 'contentAwareFill'}
      <button type="button" class="pe-text-button" onclick={() => contentAwareFill()} disabled={busy || !hasSelection} data-pe-fill>{t('fillSelection')}</button>
    {/if}
    {#if !mode}
      {#each extraOptions as def (def)}
        {@const Extra = def.tool === tool ? extras.get(def) : undefined}
        {#if Extra}<Extra {ctx} {handler} text={textBox} />{/if}
      {/each}
      {#each modes as def (def.id)}
        {#if def.tool === tool}
          {@const keys = def.shortcut?.[0] ? ` (${formatCombo(def.shortcut[0], IS_MAC)})` : ''}
          <button type="button" class="pe-text-button" title={`${t(def.name)}${keys}`} onclick={() => void startMode(def)} data-pe-mode={def.id}>{t(def.name)}</button>
        {/if}
      {/each}
    {/if}
  </div>
  <div class="pe-body">
    <div class="pe-rail" role="toolbar" aria-orientation="vertical" aria-label={t('tools')}>
      {#each rail as group (group.group.id)}
        {@const shown = shownTool(group)}
        <div class="pe-group">
          <button
            type="button"
            aria-label={t(shown.name)}
            title={`${t(shown.name)} (${group.group.letter})`}
            aria-pressed={activeGroup === group.group.id}
            data-pe-tool={shown.id}
            data-pe-group={group.group.id}
            onclick={() => groupClick(group)}
            onpointerdown={(e) => pressStart(e, group)}
            onpointerup={pressEnd}
            onpointerleave={pressEnd}
            oncontextmenu={(e) => {
              e.preventDefault()
              if (group.tools.length > 1) openFlyout(group, e.currentTarget)
            }}><Icon icon={shown.icon} size={18} /></button
          >
          {#if group.tools.length > 1}
            <button
              type="button"
              class="pe-more"
              aria-label={t('moreTools')}
              title={t('moreTools')}
              aria-haspopup="menu"
              aria-expanded={flyout?.group === group}
              onclick={(e) => (flyout?.group === group ? closePopups() : openFlyout(group, e.currentTarget))}
              data-pe-more={group.group.id}
            ></button>
          {/if}
        </div>
      {/each}
      <div class="pe-colors">
        <span class="pe-swatch pe-swatch-bg" style:background={colors.background} title={t('backgroundColor')}
          ><input type="color" bind:value={colors.background} aria-label={t('backgroundColor')} data-pe-background /></span
        >
        <span class="pe-swatch pe-swatch-fg" style:background={colors.foreground} title={t('foreground')}
          ><input type="color" bind:value={colors.foreground} aria-label={t('foreground')} data-pe-foreground /></span
        >
        <button type="button" class="pe-swap" aria-label={t('swapColors')} title={`${t('swapColors')} (${keyHint('swapColors')})`} onclick={swapColors} data-pe-swap
          ><Icon icon={ArrowLeftRight} size={11} /></button
        >
        <button type="button" class="pe-reset" aria-label={t('resetColors')} title={`${t('resetColors')} (${keyHint('resetColors')})`} onclick={resetColors} data-pe-reset
          ><Icon icon={RotateCcw} size={11} /></button
        >
      </div>
    </div>
    <!-- a picture dropped here becomes a layer (A picture dropped on the canvas) -->
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="pe-viewport" bind:this={viewport} data-file-drop ondragover={onDragOver} ondrop={onDrop}>
      <canvas
        bind:this={canvas}
        data-pe-canvas
        tabindex="-1"
        onpointerdown={onPointerDown}
        onpointermove={onPointerMove}
        onpointerup={onPointerUp}
        onpointercancel={onPointerUp}
        onpointerleave={() => {
          pointer = null
          draw()
        }}
        onwheel={onWheel}
        oncontextmenu={(e) => e.preventDefault()}
        style:width="{vw}px"
        style:height="{vh}px"
        style:cursor={cursor}
      ></canvas>
      {#if starting && start}
        {#await import('./StartCard.svelte') then card}
          <card.default
            {t}
            onOpen={() => {
              starting = false
              start.open()
            }}
            onPaste={() => {
              starting = false
              void pasteFromMenu()
            }}
            onDraw={startDrawing}
          />
        {/await}
      {/if}
      {#if text}
        <textarea
          bind:this={textArea}
          bind:value={text.value}
          class="pe-text"
          style={textStyle}
          data-pe-text
          onkeydown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
              e.preventDefault()
              void commitText()
            } else if (e.key === 'Escape') {
              e.stopPropagation()
              dropText()
            }
          }}
          onblur={() => void commitText()}
        ></textarea>
      {/if}
      {#if dialog}
        {@const Dialog = dialog.component}
        <div class="pe-dialog" class:pe-dialog-centred={dialogCentred} data-pe-dialog>
          <Dialog bind:this={dialogApi} {...dialog.props} {ctx} close={() => (dialog = null)} />
        </div>
      {/if}
      <!-- a standing live region, so a screen reader hears its first message too -->
      <div class="pe-notices">
        <p class="pe-notice" role="status" hidden={!notice}>{notice}</p>
        {#if longJob && notice}
          <button type="button" class="pe-text-button pe-notice-cancel" onclick={() => longJob?.abort()} data-pe-long-cancel
            >{t('cancel')}</button
          >
        {/if}
      </div>
    </div>
    <aside class="pe-layers" class:pe-sheet-open={layersOpen} aria-label={t('layers')} id={layersId}>
      <h3>{t('layers')}</h3>
      {#if LayersPanel && advanced}
        <LayersPanel {ctx} onSelect={selectLayer} />
      {:else}
      <ul>
        {#each layersTopFirst as { layer, index } (layer.id)}
          <li class:pe-active={index === active} data-pe-layer={index}>
            <button
              type="button"
              class="pe-eye"
              aria-label={layer.visible ? t('hideLayer') : t('showLayer')}
              title={layer.visible ? t('hideLayer') : t('showLayer')}
              onclick={() => doc.setLayer(index, { visible: !layer.visible })}
              ><Icon icon={layer.visible ? Eye : EyeOff} size={14} /></button
            >
            <LayerName
              name={index === 0 && layer.name === 'Background' ? t('background') : layer.name}
              pressed={index === active}
              onclick={(e) => (e.ctrlKey || e.metaKey ? layerSelection(index) : selectLayer(index))}
              onrename={(name) => doc.setLayer(index, { name })}
            />
          </li>
        {/each}
      </ul>
      {/if}
      <label class="pe-layer-opacity"
        >{t('blendMode')}
        <select
          value={activeLayer.blend ?? (activeLayer.group ? 'passThrough' : 'normal')}
          onchange={async (e) => {
            const value = (e.currentTarget as HTMLSelectElement).value as BlendMode | 'passThrough'
            ;(await layersModel()).setBlend(doc, doc.active, value)
          }}
          data-pe-blend
        >
          {#if activeLayer.group}<option value="passThrough">{t('blendPassThrough')}</option>{/if}
          {#each BLEND_MODES as blendMode (blendMode)}
            <option value={blendMode}>{t(`blend${blendMode[0]!.toUpperCase()}${blendMode.slice(1)}` as Key)}</option>
          {/each}
        </select></label
      >
      <label class="pe-layer-opacity"
        >{t('opacity')}
        <input
          type="range"
          min="0"
          max="100"
          value={activeOpacity}
          onchange={(e) => doc.setLayer(doc.active, { opacity: Number((e.currentTarget as HTMLInputElement).value) / 100 })}
        /></label
      >
      <div class="pe-layer-actions">
        <button type="button" aria-label={t('newLayer')} title={`${t('newLayer')} (${keyHint('newLayer')})`} onclick={newLayer} data-pe-new-layer><Icon icon={Plus} size={14} /></button>
        {#if openPicture}
          <button type="button" aria-label={t('addPicture')} title={t('addPicture')} onclick={addPicture}><Icon icon={ImagePlus} size={14} /></button>
        {/if}
        <button type="button" aria-label={t('duplicateLayer')} title={t('duplicateLayer')} onclick={() => doc.duplicateLayer()}><Icon icon={Copy} size={14} /></button>
        <button type="button" aria-label={t('moveUp')} title={t('moveUp')} onclick={() => doc.moveLayer(doc.active, doc.active + 1)}><Icon icon={ArrowUp} size={14} /></button>
        <button type="button" aria-label={t('moveDown')} title={t('moveDown')} onclick={() => doc.moveLayer(doc.active, doc.active - 1)}><Icon icon={ArrowDown} size={14} /></button>
        <button type="button" aria-label={t('mergeDown')} title={`${t('mergeDown')} (${keyHint('mergeDown')})`} onclick={() => doc.mergeDown()} disabled={active < 1}><Icon icon={Merge} size={14} /></button>
        <button type="button" aria-label={t('addMask')} title={t('addMask')} onclick={async () => (await layersModel()).addMask(doc)} disabled={activeLayer.mask} data-pe-add-mask><Icon icon={RectangleCircle} size={14} /></button>
        <button type="button" aria-label={t('newAdjustmentLayer')} title={t('newAdjustmentLayer')} aria-haspopup="menu" aria-expanded={menu?.id === 'adjustment'} onclick={(e) => void adjustmentMenu(e.currentTarget)} data-pe-new-adjustment><Icon icon={Contrast} size={14} /></button>
        <button type="button" aria-label={t('deleteLayer')} title={t('deleteLayer')} onclick={() => doc.removeLayer()} disabled={layersTopFirst.length < 2}><Icon icon={Trash2} size={14} /></button>
      </div>
      {#each panels as panel (panel.id)}
        <section class="pe-panel" data-pe-panel={panel.id}>
          <h3>{t(panel.name)}</h3>
          <panel.component {ctx} />
        </section>
      {/each}
    </aside>
  </div>
  <div class="pe-status">
    <span>{t('pictureSize', size)}</span>
    {#if selectionSize}<span data-pe-selection-size>{t('selectionSize', selectionSize)}</span>{/if}
    <span class="pe-spacer"></span>
    <button type="button" aria-label={t('zoomOut')} title={`${t('zoomOut')} (${keyHint('zoomOut')})`} onclick={() => zoomBy(-1)}>−</button>
    <button type="button" class="pe-num pe-zoom" title={`${t('actualSize')} (${keyHint('actualSize')})`} onclick={() => (view = zoomAbout(view, 1, vw / 2, vh / 2))} data-pe-zoom>{zoomPercent}%</button>
    <button type="button" aria-label={t('zoomIn')} title={`${t('zoomIn')} (${keyHint('zoomIn')})`} onclick={() => zoomBy(1)}>+</button>
    <button type="button" class="pe-text-button" title={`${t('fit')} (${keyHint('fit')})`} onclick={() => (view = fit(doc.width, doc.height, vw, vh))}>{t('fit')}</button>
    <button type="button" aria-label={t('shortcuts')} title={`${t('shortcuts')} (?)`} onclick={() => (shortcutsOpen = true)} data-pe-shortcuts><Icon icon={Keyboard} size={14} /></button>
    <button
      type="button"
      class="pe-text-button pe-layers-toggle"
      aria-pressed={layersOpen}
      aria-controls={layersId}
      onclick={() => (layersOpen = !layersOpen)}
      data-pe-layers-toggle>{t('layers')}</button
    >
  </div>

  {#if flyout}
    <div class="pe-popup" role="menu" aria-label={t('moreTools')} style:left="{flyout.x}px" style:top="{flyout.y}px" bind:this={popup} data-pe-flyout={flyout.group.group.id}>
      {#each flyout.group.tools as def (def.id)}
        <button
          type="button"
          role="menuitemradio"
          aria-checked={def.id === tool}
          onclick={() => {
            closePopups()
            void choose(def.id)
          }}
          data-pe-flyout-tool={def.id}
          ><Icon icon={def.icon} size={16} /><span>{t(def.name)}</span><kbd>{flyout.group.group.letter}</kbd></button
        >
      {/each}
    </div>
  {/if}
  {#if menu}
    {@const menuName = ({ edit: 'editMenu', select: 'selectMenu', image: 'imageMenu', filter: 'filterMenu', adjustment: 'newAdjustmentLayer' } as const)[menu.id]}
    <div class="pe-popup" role="menu" aria-label={t(menuName)} style:left="{menu.x}px" style:top="{menu.y}px" bind:this={popup} data-pe-menu={menu.id}>
      {#snippet row(label: string, keys: string, run: () => void, disabled = false, mark = '')}
        <button
          type="button"
          role="menuitem"
          {disabled}
          onclick={() => {
            closePopups()
            run()
          }}
          {...mark ? { [mark]: '' } : {}}><span>{label}</span><kbd>{keys}</kbd></button
        >
      {/snippet}
      {#if menu.id === 'edit'}
        {@render row(t('undo'), keyHint('undo'), undo, !canUndo, 'data-pe-undo')}
        {@render row(t('redo'), keyHint('redo'), redo, !canRedo, 'data-pe-redo')}
        {@render row(t('cut'), keyHint('cut'), () => copyFromMenu(true), false, 'data-pe-cut')}
        {@render row(t('copy'), keyHint('copy'), () => copyFromMenu(false), false, 'data-pe-copy')}
        {@render row(t('paste'), keyHint('paste'), () => void pasteFromMenu(), false, 'data-pe-paste')}
      {/if}
      {#if menu.id === 'select'}
        {@render row(t('selectAll'), keyHint('selectAll'), selectAll)}
        {@render row(t('deselect'), keyHint('deselect'), deselect, !hasSelection)}
        {@render row(t('reselect'), keyHint('reselect'), reselect, !dropped)}
        {@render row(t('invert'), keyHint('invert'), invert, false, 'data-pe-invert')}
        <div class="pe-menu-feather">
          <button type="button" role="menuitem" disabled={!hasSelection} onclick={() => {
            closePopups()
            feather()
          }}><span>{t('feather')}</span></button>
          <input type="number" min="1" max="200" bind:value={featherRadius} class="pe-number" aria-label={t('feather')} />
        </div>
        {@render row(t('contentAwareFill'), '', () => void contentAwareFill(), busy || !hasSelection, 'data-pe-menu-fill')}
      {/if}
      {#each commands.filter((c) => c.menu === menu!.id) as command (command.id)}
        {@render row(
          command.dialog ? `${t(command.name)}…` : t(command.name),
          command.shortcut?.[0] ? formatCombo(command.shortcut[0], IS_MAC) : '',
          () => runCommand(command),
          commandsOff.has(command.id),
          `data-pe-command-${command.id}`,
        )}
      {/each}
      {#if menu.id === 'image'}
        {@render row(t('rotateLeft'), '', () => void turnImage('left'), busy, 'data-pe-rotate-left')}
        {@render row(t('rotateRight'), '', () => void turnImage('right'), busy, 'data-pe-rotate-right')}
        {@render row(t('rotate180'), '', () => void turnImage('half'), busy, 'data-pe-rotate-180')}
        {@render row(t('flipH'), '', () => void turnImage('flipH'), busy, 'data-pe-flip-image-h')}
        {@render row(t('flipV'), '', () => void turnImage('flipV'), busy, 'data-pe-flip-image-v')}
        {@render row(t('fitCanvas'), '', () => void fitCanvas(), busy, 'data-pe-fit-canvas')}
        {@render row(`${t('removeBackground')}…`, '', () => void removeBackground(), busy, 'data-pe-remove-background')}
      {/if}
      {#if menu.id === 'adjustment'}
        {#each adjustments as adjustment (adjustment.id)}
          {@render row(t(adjustment.name), '', () => void newAdjustmentLayer(adjustment.id), false, `data-pe-adjustment-${adjustment.id}`)}
        {/each}
      {/if}
    </div>
  {/if}
  {#if shortcutsOpen}
    {#await import('./ShortcutsDialog.svelte') then shortcuts}
      <shortcuts.default rows={keyRows} {t} mac={IS_MAC} onClose={() => (shortcutsOpen = false)} />
    {/await}
  {/if}
</div>

<style>
  .pe-root {
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100%;
    min-height: 0;
    background: var(--surface);
    color: var(--color-text-primary);
    font-family: var(--font-ui, inherit);
    font-size: 13px;
  }
  .pe-head {
    flex: none;
    border-bottom: 1px solid var(--border);
  }
  .pe-head > .pe-menubar {
    padding: 4px 8px;
  }
  /* the options bar: one row of a fixed height whatever the tool; it scrolls sideways when narrow */
  .pe-options {
    flex: none;
    display: flex;
    flex-wrap: nowrap;
    align-items: center;
    gap: 12px;
    height: 40px;
    padding: 0 12px;
    overflow-x: auto;
    overflow-y: hidden;
    white-space: nowrap;
    scrollbar-width: thin;
    border-bottom: 1px solid var(--border);
    background: var(--surface-subtle);
  }
  /* the Edit, Select, Image and Filter menus, beside File (Menus beside File) */
  .pe-menubar {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px;
  }
  /* on a narrow window the bar scrolls sideways: a pending Cancel and Apply stick to its end
     edge until it is applied */
  .pe-options :global(.pe-pending) {
    position: sticky;
    inset-inline-end: 0;
    z-index: 1;
    display: flex;
    align-items: center;
    gap: 4px;
    background: var(--surface-subtle);
  }
  .pe-options > :global(*) {
    flex: none;
  }
  .pe-status {
    flex: none;
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px 12px;
    padding: 4px 12px;
    border-top: 1px solid var(--border);
    background: var(--surface-subtle);
    font-size: 12px;
    color: var(--color-text-secondary);
  }
  /* the controls of the bar, of the packs' options, dialogs and panels share one look */
  .pe-root :global(:where(.pe-options, .pe-dialog, .pe-panel, .pe-layers, .pe-popup) label) {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    white-space: nowrap;
  }
  /* hit sizes (usability review, 2026-11-13): a check box's whole row takes the click, selects
     and number fields as high as the buttons, sliders 24 px */
  .pe-root :global(:where(.pe-options, .pe-dialog, .pe-panel, .pe-layers, .pe-popup) label:has(input[type='checkbox'])) {
    min-height: 28px;
    cursor: pointer;
  }
  .pe-root :global(:where(.pe-options, .pe-dialog, .pe-panel, .pe-layers, .pe-popup) select) {
    box-sizing: border-box;
    height: 28px;
    cursor: pointer;
  }
  .pe-root :global(:where(.pe-options, .pe-dialog, .pe-panel) input[type='range']) {
    width: 96px;
    height: 24px;
  }
  .pe-root :global(.pe-number) {
    box-sizing: border-box;
    width: 4.5em;
    height: 28px;
  }
  .pe-root :global(.pe-num) {
    min-width: 2.5em;
    font-variant-numeric: tabular-nums;
  }
  .pe-root :global(.pe-hint) {
    color: var(--color-text-tertiary);
    font-size: 12px;
  }
  .pe-spacer {
    flex: 1;
  }
  .pe-root :global(:where(.pe-options, .pe-menubar, .pe-dialog, .pe-panel, .pe-rail, .pe-layers, .pe-status, .pe-popup) button) {
    cursor: pointer;
    font: inherit;
    color: inherit;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    min-width: 28px;
    height: 28px;
    padding: 0 6px;
    border: 1px solid transparent;
    border-radius: var(--radius-6, 6px);
    background: none;
  }
  .pe-root :global(button:hover:not(:disabled)) {
    background: var(--bg-hover);
  }
  .pe-root :global(button:disabled) {
    opacity: var(--disabled-opacity, 0.5);
  }
  .pe-root :global(.pe-text-button) {
    border-color: var(--border);
  }
  .pe-root :global(.pe-primary) {
    border: 0;
    background: var(--color-btn-primary);
    color: var(--color-btn-primary-text);
  }
  .pe-root :global(.pe-primary:hover:not(:disabled)) {
    background: var(--color-btn-primary-hover);
  }
  .pe-body {
    flex: 1;
    min-height: 0;
    display: flex;
    /* the rail's height comes from here (100cqh) */
    container-type: size;
  }
  /* the tools run down and wrap into a second column when the window is short: in a vertical
     writing mode the wrapped lines widen the rail, which a column-wrap flexbox does not */
  .pe-rail {
    flex: none;
    /* the body's height, given outright: Firefox does not stretch an orthogonal flex item (and
       loses a percentage height on a later layout), so the rail laid its tools out across the
       window under the canvas */
    height: 100cqh;
    display: flex;
    flex-wrap: wrap;
    align-content: flex-start;
    writing-mode: vertical-lr;
    /* top to bottom in a right-to-left interface too */
    direction: ltr;
    gap: 2px;
    padding: 6px;
    overflow: hidden;
    border-inline-end: 1px solid var(--border);
    background: var(--surface-subtle);
  }
  .pe-rail > * {
    writing-mode: horizontal-tb;
  }
  .pe-group {
    position: relative;
    flex: none;
  }
  .pe-rail .pe-group > button:first-child {
    width: 36px;
    height: 36px;
  }
  .pe-rail button[aria-pressed='true'] {
    background: var(--bg-selected, var(--bg-hover));
    color: var(--accent, var(--color-btn-primary));
    border-color: var(--border-strong);
  }
  /* the small arrow in the corner of a group with more tools */
  .pe-rail .pe-more {
    position: absolute;
    inset-inline-end: 0;
    bottom: 0;
    min-width: 0;
    width: 16px;
    height: 16px;
    padding: 0;
    border: 0;
    border-radius: 0;
    color: var(--color-text-tertiary);
  }
  .pe-rail .pe-more::after {
    content: '';
    position: absolute;
    inset-inline-end: 2px;
    bottom: 2px;
    width: 5px;
    height: 5px;
    background: currentColor;
    clip-path: polygon(100% 0, 100% 100%, 0 100%);
  }
  .pe-rail .pe-group .pe-more:hover:not(:disabled) {
    background: none;
    color: var(--color-text-primary);
  }
  /* foreground over background, and under them reset and swap */
  .pe-colors {
    position: relative;
    flex: none;
    width: 36px;
    height: 58px;
    margin-top: 8px;
  }
  .pe-swatch {
    position: absolute;
    width: 24px;
    height: 24px;
    border: 1px solid var(--border-strong);
    border-radius: 3px;
    cursor: pointer;
  }
  .pe-swatch input {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    opacity: 0;
    cursor: pointer;
  }
  .pe-swatch-fg {
    top: 0;
    inset-inline-start: 0;
  }
  .pe-swatch-bg {
    top: 12px;
    inset-inline-start: 12px;
  }
  .pe-rail .pe-swap,
  .pe-rail .pe-reset {
    position: absolute;
    bottom: 0;
    min-width: 0;
    width: 20px;
    height: 20px;
    padding: 0;
  }
  .pe-rail .pe-swap {
    inset-inline-end: 0;
  }
  .pe-rail .pe-reset {
    inset-inline-start: 0;
  }
  .pe-popup {
    position: fixed;
    z-index: 1050;
    display: flex;
    flex-direction: column;
    min-width: 200px;
    max-width: 260px;
    padding: 4px;
    border: 1px solid var(--border);
    border-radius: var(--radius-8, 8px);
    background: var(--surface);
    box-shadow: var(--shadow-menu);
  }
  .pe-popup button {
    justify-content: flex-start;
    gap: 8px;
    width: 100%;
    white-space: nowrap;
  }
  .pe-popup button[aria-checked='true'] {
    background: var(--bg-selected, var(--bg-hover));
  }
  .pe-popup kbd {
    margin-inline-start: auto;
    padding-inline-start: 16px;
    font: inherit;
    font-size: 11px;
    color: var(--color-text-tertiary);
  }
  .pe-menu-feather {
    display: flex;
    align-items: center;
    gap: 4px;
  }
  .pe-menu-feather button {
    flex: 1;
  }
  .pe-viewport {
    position: relative;
    flex: 1;
    min-width: 0;
    overflow: hidden;
    background: var(--surface-sunken, var(--surface-subtle));
  }
  canvas {
    display: block;
    touch-action: none;
    /* focusable (tabindex -1) so a linked tab takes the keys at once; the focus shows no ring */
    outline: none;
  }
  .pe-text {
    position: absolute;
    min-width: 4em;
    min-height: 1.4em;
    padding: 0;
    border: 1px dashed var(--border-strong);
    background: transparent;
    line-height: 1.25;
    resize: both;
    outline: none;
  }
  .pe-dialog {
    position: absolute;
    top: 12px;
    inset-inline-end: 12px;
    z-index: 5;
    max-height: calc(100% - 24px);
    overflow: auto;
    padding: 12px;
    border: 1px solid var(--border);
    border-radius: var(--radius-8, 8px);
    background: var(--surface);
    box-shadow: var(--shadow-menu);
  }
  .pe-dialog-centred {
    top: 50%;
    left: 50%;
    inset-inline-end: auto;
    transform: translate(-50%, -50%);
  }
  .pe-notice[hidden] {
    display: none;
  }
  .pe-notices {
    position: absolute;
    inset-inline-start: 50%;
    bottom: 12px;
    transform: translateX(-50%);
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .pe-notice-cancel {
    box-shadow: var(--shadow-btn-hover);
  }
  .pe-notice {
    margin: 0;
    padding: 6px 12px;
    border-radius: var(--radius-8, 8px);
    background: var(--surface);
    box-shadow: var(--shadow-btn-hover);
  }
  .pe-layers {
    flex: none;
    width: 200px;
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 8px;
    border-inline-start: 1px solid var(--border);
    background: var(--surface-subtle);
    overflow: auto;
  }
  .pe-panel {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-height: 0;
    padding-top: 8px;
    border-top: 1px solid var(--border);
  }
  h3 {
    margin: 0;
    font-size: 12px;
    font-weight: 700;
    color: var(--color-text-secondary);
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  li {
    display: flex;
    align-items: center;
    border-radius: var(--radius-6, 6px);
  }
  li.pe-active {
    background: var(--bg-selected, var(--bg-hover));
  }
  .pe-layers :global(.pe-layer-name) {
    flex: 1;
    justify-content: flex-start;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .pe-layer-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 2px;
  }
  .pe-layer-opacity input {
    flex: 1;
    min-width: 0;
  }
  .pe-status .pe-layers-toggle {
    display: none;
  }
  /* on a phone the column is a sheet over the canvas, opened from the status bar */
  @media (max-width: 640px) {
    .pe-body {
      position: relative;
    }
    .pe-layers {
      display: none;
    }
    .pe-layers.pe-sheet-open {
      display: flex;
      position: absolute;
      inset-block: 0;
      inset-inline-end: 0;
      z-index: 5;
      width: min(280px, 85%);
      box-shadow: var(--shadow-menu);
    }
    .pe-status .pe-layers-toggle {
      display: inline-flex;
    }
  }
  /* a touch screen: buttons, rows, fields and sliders 44 px (usability review, 2026-11-13) */
  @media (pointer: coarse) {
    .pe-root :global(:where(.pe-options, .pe-menubar, .pe-dialog, .pe-panel, .pe-rail, .pe-layers, .pe-status, .pe-popup) button) {
      min-width: 44px;
      height: 44px;
    }
    .pe-rail .pe-group > button:first-child {
      width: 44px;
      height: 44px;
    }
    .pe-root :global(:where(.pe-options, .pe-dialog, .pe-panel, .pe-layers, .pe-popup) select) {
      height: 44px;
    }
    .pe-root :global(.pe-number) {
      height: 44px;
    }
    .pe-root :global(:where(.pe-options, .pe-dialog, .pe-panel) input[type='range']) {
      height: 44px;
    }
    .pe-root :global(:where(.pe-options, .pe-dialog, .pe-panel, .pe-layers, .pe-popup) label:has(input[type='checkbox'])) {
      min-height: 44px;
    }
    .pe-popup button {
      height: 44px;
    }
    .pe-options {
      height: 56px;
    }
    .pe-colors {
      width: 44px;
    }
  }
</style>
