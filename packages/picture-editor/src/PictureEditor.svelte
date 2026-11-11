<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack, type Snippet } from 'svelte'
  import {
    Bandage,
    Brush,
    Copy,
    Droplets,
    Eraser,
    Eye,
    EyeOff,
    FlipHorizontal2,
    FlipVertical2,
    Hand,
    ImagePlus,
    Lasso,
    Merge,
    ArrowDown,
    ArrowUp,
    Move,
    Pipette,
    Plus,
    RotateCcw,
    RotateCw,
    Scissors,
    SquareDashed,
    Trash2,
    Type,
    Wand,
  } from './vendor/lucide/icons'
  import Icon from './Icon.svelte'
  import { fontFamiliesFor } from '@gladoffice/ui/font-list'
  import type { PictureDoc } from './doc'
  import type { TileEdit } from './history'
  import { en, stringsFor, text as phrase, uiLang, type Key, type Strings } from './i18n'
  import { Smoother, Stroke } from './paint'
  import { blank, fitInto, flattenBox, type Pixels } from './pixels'
  import {
    bounds,
    clearSelected,
    combine,
    feather as featherMask,
    invert as invertMask,
    lassoMask,
    outline,
    rectMask,
    selectByColor,
    selectMode,
    type SelectMode,
  } from './selection'
  import {
    boxQuad,
    flipH,
    flipV,
    rotate,
    scale,
    transformPixels,
    type Box,
    type Point,
    type Quad,
  } from './transform'
  import { fit, step, toPicture, zoomAbout, type View } from './view'

  /**
   * The picture editor (docs/spec/picture-editor.md): a tool rail, the tool's options, the
   * canvas with zoom and pan, the layers and a status bar. The modal and the Picture tab
   * mount it; `head` is what the host puts at the top (the modal's title and buttons, or
   * the tab's File row).
   */
  let {
    doc: docProp,
    lang,
    head,
    onChange = () => {},
    openPicture,
  }: {
    doc: PictureDoc
    lang: () => string
    head?: Snippet
    /** after every change (the tab's dirty state) */
    onChange?: () => void
    /** asks for a picture file (Add picture as layer); null when the person cancels */
    openPicture?: () => Promise<Pixels | null>
  } = $props()
  /** the picture stays the same for the editor's life */
  const doc = untrack(() => docProp)

  const code = $derived(uiLang(lang()))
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

  type Tool =
    | 'brush'
    | 'eraser'
    | 'smudge'
    | 'text'
    | 'picker'
    | 'selectRect'
    | 'lasso'
    | 'selectColor'
    | 'transform'
    | 'patch'
    | 'hand'
  const TOOLS: { id: Tool; icon: typeof Brush; key: string }[] = [
    { id: 'brush', icon: Brush, key: 'b' },
    { id: 'eraser', icon: Eraser, key: 'e' },
    { id: 'smudge', icon: Droplets, key: 'r' },
    { id: 'text', icon: Type, key: 't' },
    { id: 'picker', icon: Pipette, key: 'i' },
    { id: 'selectRect', icon: SquareDashed, key: 'm' },
    { id: 'lasso', icon: Lasso, key: 'l' },
    { id: 'selectColor', icon: Wand, key: 'w' },
    { id: 'transform', icon: Move, key: 'v' },
    { id: 'patch', icon: Bandage, key: 'j' },
    { id: 'hand', icon: Hand, key: 'h' },
  ]

  let tool = $state<Tool>('brush')
  let color = $state('#e03131')
  let size = $state(16)
  let opacity = $state(100)
  let hardness = $state(70)
  let smoothing = $state(40)
  let strength = $state(60)
  let tolerance = $state(15)
  let contiguous = $state(true)
  let featherRadius = $state(4)
  let font = $state('Arial')
  let fontSize = $state(48)
  let bold = $state(false)
  let busy = $state(false)
  let notice = $state('')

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
    const part = flattenBox(doc.layers, doc.width, [x0, y0, x1, y1])
    compositeCtx.putImageData(new ImageData(part.data as Uint8ClampedArray<ArrayBuffer>, part.width, part.height), x0, y0)
    draw()
  }

  doc.onChange = () => {
    version++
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
  let antsOffset = 0
  function rebuildAnts() {
    selectionVersion++
    if (!doc.selection) return void (ants = null)
    const edges = outline(doc.selection, doc.width, doc.height)
    const path = new Path2D()
    for (let i = 0; i < edges.length; i += 4) {
      path.moveTo(edges[i]!, edges[i + 1]!)
      path.lineTo(edges[i + 2]!, edges[i + 3]!)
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
  /** the outline Lasso (and Patch) is drawing */
  let lasso: { mode: SelectMode; points: Point[] } | null = null
  /** Patch's drag from the selection to its source, and the offset so far */
  let patchDrag: { from: Point; d: Point } | null = null
  let frame = 0

  function draw() {
    if (frame) return
    frame = requestAnimationFrame(() => {
      frame = 0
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
    // the transform frame and its corners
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
      for (const [px, py] of q) {
        ctx.fillRect(px! - 5, py! - 5, 10, 10)
        ctx.strokeRect(px! - 5, py! - 5, 10, 10)
      }
      ctx.restore()
    }
    // the brush outline
    if (pointer && (tool === 'brush' || tool === 'eraser' || tool === 'smudge')) {
      ctx.save()
      ctx.strokeStyle = '#000'
      ctx.globalCompositeOperation = 'difference'
      ctx.beginPath()
      ctx.arc(x + pointer[0] * zoom, y + pointer[1] * zoom, Math.max(1, (size / 2) * zoom), 0, Math.PI * 2)
      ctx.strokeStyle = '#fff'
      ctx.stroke()
      ctx.restore()
    }
  }
  $effect(() => {
    void view
    void tool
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

  /** a new selection from Rectangle select or Lasso, met with the current one */
  function select(mask: Uint8Array, mode: SelectMode) {
    const next = combine(doc.selection, mask, mode)
    setSelection(bounds(next, doc.width, doc.height) ? next : null)
  }

  // ---- input ----
  let spaceDown = false
  let pan: { x: number; y: number; vx: number; vy: number } | null = null
  let stroke: { stroke: Stroke; edit: TileEdit; smoother: Smoother } | null = null
  let selectedBefore: Uint8Array | null = null

  function local(e: PointerEvent | WheelEvent | MouseEvent): [number, number] {
    const r = canvas!.getBoundingClientRect()
    return [e.clientX - r.left, e.clientY - r.top]
  }
  const rgb = (): [number, number, number] => [
    parseInt(color.slice(1, 3), 16),
    parseInt(color.slice(3, 5), 16),
    parseInt(color.slice(5, 7), 16),
  ]

  function pick(px: number, py: number) {
    const x = Math.floor(px)
    const y = Math.floor(py)
    if (x < 0 || y < 0 || x >= doc.width || y >= doc.height) return
    const d = compositeCtx.getImageData(x, y, 1, 1).data
    color = `#${[d[0]!, d[1]!, d[2]!].map((c) => c.toString(16).padStart(2, '0')).join('')}`
  }

  function onPointerDown(e: PointerEvent) {
    if (busy || !canvas) return
    canvas.setPointerCapture(e.pointerId)
    const [sx, sy] = local(e)
    const [px, py] = toPicture(view, sx, sy)
    if (e.button === 1 || tool === 'hand' || spaceDown) {
      e.preventDefault()
      pan = { x: sx, y: sy, vx: view.x, vy: view.y }
      return
    }
    if (e.button !== 0) return
    if (text) commitText()
    if (tool === 'picker' || (e.altKey && (tool === 'brush' || tool === 'eraser'))) return pick(px, py)
    if (tool === 'brush' || tool === 'eraser' || tool === 'smudge') {
      const edit = doc.begin()
      const s = new Stroke(doc.layer.pixels, edit, {
        mode: tool,
        size,
        opacity: opacity / 100,
        hardness: hardness / 100,
        color: rgb(),
        strength: strength / 100,
        mask: doc.selection,
      })
      stroke = { stroke: s, edit, smoother: new Smoother(smoothing / 100) }
      const [x, y] = stroke.smoother.push(px, py)
      s.to(x, y, e.pointerType === 'pen' ? e.pressure : 1)
      recomposite(s.box)
      return
    }
    const mode = selectMode(e)
    if (tool === 'patch' && mode === 'replace' && insideSelection(px, py)) {
      patchDrag = { from: [px, py], d: [0, 0] }
      return
    }
    if (tool === 'lasso' || tool === 'patch') {
      lasso = { mode, points: [[px, py]] }
      return
    }
    if (tool === 'selectRect') {
      marquee = { mode, from: [px, py], to: [px, py] }
      squareMarquee = false
      return
    }
    if (tool === 'selectColor') {
      const picked = selectByColor(doc.layer.pixels, px, py, tolerance, contiguous)
      doc.selection = combine(doc.selection, picked, mode)
      rebuildAnts()
      draw()
      return
    }
    if (tool === 'text') {
      // keep the focus from moving to the canvas, which would close the new text box
      e.preventDefault()
      return startText(px, py)
    }
    if (tool === 'transform') {
      if (!moving) startTransform()
      if (!moving) return
      const corner = moving.quad.findIndex(
        ([qx, qy]) => Math.hypot((qx - px) * view.zoom, (qy - py) * view.zoom) < 10,
      )
      grab = { corner, from: [px, py], quad: moving.quad.map((c) => [...c]) as Quad, shift: e.shiftKey }
    }
  }

  function insideSelection(px: number, py: number) {
    const x = Math.floor(px)
    const y = Math.floor(py)
    return Boolean(doc.selection && x >= 0 && y >= 0 && x < doc.width && y < doc.height && doc.selection[y * doc.width + x]! >= 128)
  }

  function onPointerMove(e: PointerEvent) {
    if (!canvas) return
    const [sx, sy] = local(e)
    const [px, py] = toPicture(view, sx, sy)
    pointer = [px, py]
    if (pan) {
      view = { ...view, x: pan.vx + sx - pan.x, y: pan.vy + sy - pan.y }
      return
    }
    if (stroke) {
      const events = e.getCoalescedEvents?.() ?? [e]
      for (const ev of events.length ? events : [e]) {
        const [ex, ey] = toPicture(view, ...local(ev))
        const [x, y] = stroke.smoother.push(ex, ey)
        stroke.stroke.to(x, y, ev.pointerType === 'pen' ? ev.pressure : 1)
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
      if (grab.corner < 0) moving.quad = grab.quad.map(([x, y]) => [x + dx, y + dy]) as Quad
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

  async function onPointerUp() {
    if (pan) pan = null
    if (stroke) {
      doc.commit(stroke.edit)
      stroke = null
    }
    if (grab) {
      grab = null
      renderTransform()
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
      if (points.length < 3) {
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
    if (!drag || !mask || Math.hypot(drag.d[0], drag.d[1]) < 1) return draw()
    const box = bounds(mask, doc.width, doc.height)
    if (!box) return draw()
    busy = true
    try {
      const { patchFrom } = await import('./clone')
      const edit = doc.begin()
      edit.touch(...box)
      patchFrom(doc.layer.pixels, mask, drag.d[0], drag.d[1])
      doc.commit(edit)
    } finally {
      busy = false
      draw()
    }
  }

  /** Content-aware fill: the selection filled from the rest of the picture (PatchMatch) */
  async function contentAwareFill() {
    const mask = doc.selection
    const box = mask && bounds(mask, doc.width, doc.height)
    if (!mask || !box) return
    busy = true
    notice = t('patching')
    try {
      const { fillSelection } = await import('./patch')
      const edit = doc.begin()
      edit.touch(...box)
      await fillSelection(doc.layer.pixels, mask)
      doc.commit(edit)
      notice = ''
    } catch {
      notice = t('patchFailed')
    } finally {
      busy = false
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
  let textArea = $state<HTMLTextAreaElement>()
  function startText(px: number, py: number) {
    text = { x: px, y: py, value: '' }
    requestAnimationFrame(() => textArea?.focus())
  }
  async function commitText() {
    const current = text
    text = null
    if (!current || !current.value.trim()) return
    const css = `${bold ? 'bold ' : ''}${fontSize}px "${font}"`
    try {
      await document.fonts?.load(css, current.value)
    } catch {
      // the font is drawn with what the device has
    }
    const c = document.createElement('canvas')
    c.width = doc.width
    c.height = doc.height
    const ctx = c.getContext('2d', { willReadFrequently: true })!
    ctx.font = css
    ctx.fillStyle = color
    ctx.textBaseline = 'top'
    current.value.split('\n').forEach((line, i) => ctx.fillText(line, current.x, current.y + i * fontSize * 1.25))
    const pixels = { width: doc.width, height: doc.height, data: ctx.getImageData(0, 0, doc.width, doc.height).data }
    doc.addLayer(pixels, current.value.trim().split('\n')[0]!.slice(0, 32))
  }

  // ---- transform ----
  let moving = $state.raw<{
    box: Box
    quad: Quad
    base: Uint8ClampedArray
    mask: Uint8Array | null
    edit: TileEdit
  } | null>(null)
  let grab: { corner: number; from: Point; quad: Quad; shift: boolean } | null = null

  function startTransform() {
    const box = doc.selection ? bounds(doc.selection, doc.width, doc.height) : ([0, 0, doc.width, doc.height] as Box)
    if (!box) return
    const edit = doc.begin()
    edit.touchAll()
    moving = { box, quad: boxQuad(box), base: new Uint8ClampedArray(doc.layer.pixels.data), mask: doc.selection, edit }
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
  function transformBy(change: (q: Quad) => Quad) {
    if (!moving) startTransform()
    if (!moving) return
    moving = { ...moving, quad: change(moving.quad) }
    renderTransform()
  }
  function commitTransform() {
    if (!moving) return
    const { edit } = moving
    moving = null
    doc.commit(edit)
  }
  function cancelTransform() {
    if (!moving) return
    doc.layer.pixels.data.set(moving.base)
    doc.selection = moving.mask
    moving = null
    rebuildAnts()
    recomposite()
  }

  // ---- commands ----
  export function finishPending() {
    if (text) void commitText()
    commitTransform()
  }
  export function undo() {
    cancelTransform()
    doc.undo()
  }
  export function redo() {
    cancelTransform()
    doc.redo()
  }
  function setSelection(mask: Uint8Array | null) {
    doc.selection = mask
    rebuildAnts()
    draw()
  }
  const selectAll = () => setSelection(new Uint8Array(doc.width * doc.height).fill(255))
  const deselect = () => setSelection(null)
  const invert = () => setSelection(invertMask(doc.selection, doc.width * doc.height))
  const feather = () => {
    if (doc.selection) setSelection(featherMask(doc.selection, doc.width, doc.height, featherRadius))
  }
  const deleteSelected = () => doc.edit((p) => clearSelected(p, doc.selection))

  async function removeBackground() {
    busy = true
    try {
      const layer = doc.layer
      const c = document.createElement('canvas')
      c.width = doc.width
      c.height = doc.height
      c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(layer.pixels.data), doc.width, doc.height), 0, 0)
      const blob = await new Promise<Blob | null>((resolve) => c.toBlob(resolve, 'image/png'))
      if (!blob) return
      const { openRemoveBackground } = await import('@gladoffice/cutout')
      const result = await openRemoveBackground({ src: blob, lang })
      if (!result) return
      const { applyAlpha } = await import('./cutout')
      doc.edit((p) => applyAlpha(p, result.pixels), layer)
    } finally {
      busy = false
    }
  }

  async function addPicture() {
    const picture = await openPicture?.()
    if (!picture) return
    doc.addLayer(fitInto(picture, doc.width, doc.height), t('layerName', { n: doc.layers.length + 1 }))
  }
  const newLayer = () => doc.addLayer(blank(doc.width, doc.height), t('layerName', { n: doc.layers.length + 1 }))

  function onKey(e: KeyboardEvent) {
    // a Picture tab in the background stays mounted, hidden: the keys are the visible one's
    if (!root || root.closest('[hidden]')) return
    const target = e.target as HTMLElement | null
    if (target?.closest('input, textarea, select, [contenteditable]')) return
    const mod = e.ctrlKey || e.metaKey
    const key = e.key.toLowerCase()
    if (key === ' ') {
      spaceDown = true
      e.preventDefault()
      return
    }
    if (mod && key === 'z' && !e.shiftKey) undo()
    else if (mod && (key === 'y' || (key === 'z' && e.shiftKey))) redo()
    else if (mod && key === 'a') selectAll()
    else if (mod && key === 'd') deselect()
    else if (mod && e.shiftKey && key === 'i') invert()
    else if (mod && key === '0') view = fit(doc.width, doc.height, vw, vh)
    else if (!mod && (key === '+' || key === '=')) view = zoomAbout(view, step(view.zoom, 1), vw / 2, vh / 2)
    else if (!mod && key === '-') view = zoomAbout(view, step(view.zoom, -1), vw / 2, vh / 2)
    else if (key === 'enter' && moving) commitTransform()
    else if (key === 'escape' && (moving || patchDrag || marquee || lasso)) escape()
    else if ((key === 'delete' || key === 'backspace') && !mod) deleteSelected()
    else if (!mod && !e.altKey) {
      const found = TOOLS.find((x) => x.key === key)
      if (!found) return
      choose(found.id)
    } else return
    e.preventDefault()
    e.stopImmediatePropagation()
  }
  function onKeyUp(e: KeyboardEvent) {
    if (e.key === ' ') spaceDown = false
  }
  // in the capture phase, so the host editor under the modal never sees our keys
  $effect(() => {
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('keyup', onKeyUp, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('keyup', onKeyUp, true)
    }
  })
  function choose(next: Tool) {
    if (text) void commitText()
    if (tool === 'transform' && next !== 'transform') commitTransform()
    tool = next
  }

  /** what the host's Escape should do first: true when the editor used it */
  export function escape(): boolean {
    if (patchDrag || marquee || lasso) {
      patchDrag = marquee = lasso = null
      draw()
      return true
    }
    if (text) {
      text = null
      return true
    }
    if (moving) {
      cancelTransform()
      return true
    }
    return false
  }

  const layersTopFirst = $derived.by(() => {
    void version
    return doc.layers.map((layer, index) => ({ layer, index })).reverse()
  })
  const active = $derived.by(() => {
    void version
    return doc.active
  })
  const activeOpacity = $derived.by(() => {
    void version
    return Math.round((doc.layers[doc.active]?.opacity ?? 1) * 100)
  })
  const zoomPercent = $derived(Math.round(view.zoom * 100))
  const textStyle = $derived(
    text
      ? `left:${view.x + text.x * view.zoom}px;top:${view.y + text.y * view.zoom}px;font:${bold ? 'bold ' : ''}${fontSize * view.zoom}px "${font}";color:${color}`
      : '',
  )
</script>

<div class="pe-root" bind:this={root} data-picture-editor>
  {#if head}<div class="pe-head">{@render head()}</div>{/if}
  <div class="pe-options" role="toolbar" aria-label={t(tool)}>
    {#if tool === 'brush' || tool === 'eraser' || tool === 'smudge'}
      <label>{t('size')} <input type="range" min="1" max="300" bind:value={size} data-pe-size /><span class="pe-num">{size}</span></label>
    {/if}
    {#if tool === 'brush' || tool === 'eraser'}
      <label>{t('opacity')} <input type="range" min="1" max="100" bind:value={opacity} /><span class="pe-num">{opacity}</span></label>
      <label>{t('hardness')} <input type="range" min="0" max="100" bind:value={hardness} /><span class="pe-num">{hardness}</span></label>
    {/if}
    {#if tool === 'brush' || tool === 'eraser' || tool === 'smudge'}
      <label>{t('smoothing')} <input type="range" min="0" max="90" bind:value={smoothing} /><span class="pe-num">{smoothing}</span></label>
    {/if}
    {#if tool === 'smudge'}
      <label>{t('strength')} <input type="range" min="1" max="100" bind:value={strength} /><span class="pe-num">{strength}</span></label>
    {/if}
    {#if tool === 'brush' || tool === 'text' || tool === 'picker'}
      <label>{t('color')} <input type="color" bind:value={color} data-pe-color /></label>
    {/if}
    {#if tool === 'text'}
      <label>{t('font')}
        <select bind:value={font}>
          {#each fonts as family (family)}<option value={family}>{family}</option>{/each}
        </select></label
      >
      <label>{t('fontSize')} <input type="number" min="4" max="1000" bind:value={fontSize} class="pe-number" /></label>
      <label><input type="checkbox" bind:checked={bold} /> {t('bold')}</label>
      <span class="pe-hint">{t('textHint')}</span>
    {/if}
    {#if tool === 'selectColor'}
      <label>{t('tolerance')} <input type="range" min="0" max="100" bind:value={tolerance} data-pe-tolerance /><span class="pe-num">{tolerance}</span></label>
      <label><input type="checkbox" bind:checked={contiguous} /> {t('contiguous')}</label>
    {/if}
    {#if tool === 'transform'}
      <button type="button" title={t('flipH')} aria-label={t('flipH')} onclick={() => transformBy(flipH)} data-pe-flip-h><Icon icon={FlipHorizontal2} size={16} /></button>
      <button type="button" title={t('flipV')} aria-label={t('flipV')} onclick={() => transformBy(flipV)}><Icon icon={FlipVertical2} size={16} /></button>
      <button type="button" title={t('rotateLeft')} aria-label={t('rotateLeft')} onclick={() => transformBy((q) => rotate(q, -90))}><Icon icon={RotateCcw} size={16} /></button>
      <button type="button" title={t('rotateRight')} aria-label={t('rotateRight')} onclick={() => transformBy((q) => rotate(q, 90))}><Icon icon={RotateCw} size={16} /></button>
      {#if moving}
        <button type="button" class="pe-text-button" onclick={cancelTransform}>{t('cancel')}</button>
        <button type="button" class="pe-text-button pe-primary" onclick={commitTransform} data-pe-transform-apply>{t('apply')}</button>
      {/if}
      <span class="pe-hint">{t('transformHint')}</span>
    {/if}
    {#if tool === 'selectRect' || tool === 'lasso'}
      <span class="pe-hint">{t('selectHint')}</span>
    {/if}
    {#if tool === 'patch'}
      <span class="pe-hint">{t('patchSourceHint')}</span>
    {/if}
    <span class="pe-spacer"></span>
    <button type="button" class="pe-text-button" onclick={selectAll}>{t('selectAll')}</button>
    <button type="button" class="pe-text-button" onclick={deselect} disabled={!selectionVersion || !doc.selection}>{t('deselect')}</button>
    <button type="button" class="pe-text-button" onclick={invert} data-pe-invert>{t('invert')}</button>
    <label>{t('feather')} <input type="number" min="1" max="200" bind:value={featherRadius} class="pe-number" /></label>
    <button type="button" class="pe-text-button" onclick={feather} disabled={!selectionVersion || !doc.selection}>{t('feather')}</button>
    <button type="button" class="pe-text-button" onclick={contentAwareFill} disabled={busy || !selectionVersion || !doc.selection} data-pe-fill>{t('contentAwareFill')}</button>
    <button type="button" class="pe-text-button" onclick={removeBackground} disabled={busy} data-pe-remove-background
      ><Icon icon={Scissors} size={14} /> {t('removeBackground')}</button
    >
  </div>
  <div class="pe-body">
    <div class="pe-rail" role="toolbar" aria-orientation="vertical" aria-label={t('tools')}>
      {#each TOOLS as item (item.id)}
        <button
          type="button"
          aria-label={t(item.id)}
          title={`${t(item.id)} (${item.key.toUpperCase()})`}
          aria-pressed={tool === item.id}
          data-pe-tool={item.id}
          onclick={() => choose(item.id)}><Icon icon={item.icon} size={18} /></button
        >
      {/each}
    </div>
    <div class="pe-viewport" bind:this={viewport}>
      <canvas
        bind:this={canvas}
        class:pe-busy={busy}
        class:pe-grab={tool === 'hand'}
        data-pe-canvas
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
      ></canvas>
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
              text = null
            }
          }}
          onblur={() => void commitText()}
        ></textarea>
      {/if}
      {#if notice}<p class="pe-notice" aria-live="polite">{notice}</p>{/if}
    </div>
    <aside class="pe-layers" aria-label={t('layers')}>
      <h3>{t('layers')}</h3>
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
            <button
              type="button"
              class="pe-layer-name"
              aria-pressed={index === active}
              onclick={() => {
                doc.active = index
                version++
              }}>{index === 0 && layer.name === 'Background' ? t('background') : layer.name}</button
            >
          </li>
        {/each}
      </ul>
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
        <button type="button" aria-label={t('newLayer')} title={t('newLayer')} onclick={newLayer} data-pe-new-layer><Icon icon={Plus} size={14} /></button>
        {#if openPicture}
          <button type="button" aria-label={t('addPicture')} title={t('addPicture')} onclick={addPicture}><Icon icon={ImagePlus} size={14} /></button>
        {/if}
        <button type="button" aria-label={t('duplicateLayer')} title={t('duplicateLayer')} onclick={() => doc.duplicateLayer()}><Icon icon={Copy} size={14} /></button>
        <button type="button" aria-label={t('moveUp')} title={t('moveUp')} onclick={() => doc.moveLayer(doc.active, doc.active + 1)}><Icon icon={ArrowUp} size={14} /></button>
        <button type="button" aria-label={t('moveDown')} title={t('moveDown')} onclick={() => doc.moveLayer(doc.active, doc.active - 1)}><Icon icon={ArrowDown} size={14} /></button>
        <button type="button" aria-label={t('mergeDown')} title={t('mergeDown')} onclick={() => doc.mergeDown()} disabled={active < 1}><Icon icon={Merge} size={14} /></button>
        <button type="button" aria-label={t('deleteLayer')} title={t('deleteLayer')} onclick={() => doc.removeLayer()} disabled={layersTopFirst.length < 2}><Icon icon={Trash2} size={14} /></button>
      </div>
    </aside>
  </div>
  <div class="pe-status">
    <span>{t('pictureSize', { width: doc.width, height: doc.height })}</span>
    <span class="pe-spacer"></span>
    <button type="button" aria-label={t('zoomOut')} title={t('zoomOut')} onclick={() => (view = zoomAbout(view, step(view.zoom, -1), vw / 2, vh / 2))}>−</button>
    <span class="pe-num" data-pe-zoom>{zoomPercent}%</span>
    <button type="button" aria-label={t('zoomIn')} title={t('zoomIn')} onclick={() => (view = zoomAbout(view, step(view.zoom, 1), vw / 2, vh / 2))}>+</button>
    <button type="button" class="pe-text-button" onclick={() => (view = fit(doc.width, doc.height, vw, vh))}>{t('fit')}</button>
  </div>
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
  .pe-options,
  .pe-status {
    flex: none;
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px 12px;
    padding: 6px 12px;
    border-bottom: 1px solid var(--border);
    background: var(--surface-subtle);
  }
  .pe-status {
    border-bottom: 0;
    border-top: 1px solid var(--border);
    padding: 4px 12px;
    font-size: 12px;
    color: var(--color-text-secondary);
  }
  label {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    white-space: nowrap;
  }
  input[type='range'] {
    width: 96px;
  }
  .pe-number {
    width: 4.5em;
  }
  .pe-num {
    min-width: 2.5em;
    font-variant-numeric: tabular-nums;
  }
  .pe-hint {
    color: var(--color-text-tertiary);
    font-size: 12px;
  }
  .pe-spacer {
    flex: 1;
  }
  button {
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
  button:hover:not(:disabled) {
    background: var(--bg-hover);
  }
  button:disabled {
    cursor: default;
  }
  .pe-text-button {
    border-color: var(--border);
  }
  .pe-primary {
    border: 0;
    background: var(--color-btn-primary);
    color: var(--color-btn-primary-text);
  }
  .pe-primary:hover:not(:disabled) {
    background: var(--color-btn-primary-hover);
  }
  .pe-body {
    flex: 1;
    min-height: 0;
    display: flex;
  }
  .pe-rail {
    flex: none;
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 6px;
    border-inline-end: 1px solid var(--border);
    background: var(--surface-subtle);
  }
  .pe-rail button {
    width: 36px;
    height: 36px;
  }
  .pe-rail button[aria-pressed='true'] {
    background: var(--bg-selected, var(--bg-hover));
    color: var(--accent, var(--color-btn-primary));
    border-color: var(--border-strong);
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
    cursor: crosshair;
  }
  .pe-grab {
    cursor: grab;
  }
  .pe-busy {
    cursor: progress;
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
  .pe-notice {
    position: absolute;
    inset-inline-start: 50%;
    bottom: 12px;
    transform: translateX(-50%);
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
  .pe-layer-name {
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
  @media (max-width: 640px) {
    .pe-layers {
      display: none;
    }
  }
</style>
