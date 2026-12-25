<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t } from '../../../i18n'
  import { editor } from '../../../store/editorStore.svelte'
  import type { CanvasElement } from '../../../types'
  import type { CanvasDecoration } from '../../../types-fly-through'
  import {
    setFlyThroughStop,
    flyThroughStops,
    type FlyThroughTarget,
  } from '../../../fly-through/edit'
  import FlyThroughStill from '../FlyThroughStill.svelte'
  import { canvasOf } from '../../../fly-through/slides'
  import { flyThroughTrack } from '../../../fly-through/track'
  import {
    CANVAS_DEFAULTS,
    UNIT_FRAME,
    nodeMatrix,
    type Camera,
  } from '../../../fly-through/canvas/camera'
  import {
    artPrefix,
    canvasMapNodes,
    sizedSvg,
    type CanvasNode,
  } from '../../../fly-through/canvas/paint'
  import { decorationSvg } from '../../../fly-through/canvas/art'
  import {
    editableCanvas,
    removeCanvasDecoration,
    setCanvasBoard,
  } from '../../../fly-through/canvas/edit'
  import { createPage } from '../../../utils/factory'
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import { slideFace } from '../../../fly-through/slide-faces'
  import { flyThroughView } from '../state.svelte'
  import { applyGesture, mapCamera, pickedPlace, toPlane, type Gesture, type MapPick } from './map'
  import { canvasMap } from './state.svelte'

  /**
   * The canvas's overview map (docs/spec/fly-through.md, 10.8): over the canvas in Fly-through
   * mode, the whole plane fitted to the view with its boards (their slides as pictures) and
   * decorations. Drag a thing to move it, its corner handle to scale it, its round handle to
   * turn it (Shift: 15° steps); arrows nudge, Delete removes a decoration; one undo step a
   * gesture. Clicking a board makes its slide the current one. The wheel zooms, a drag on the
   * empty plane pans.
   */
  let { target }: { target: FlyThroughTarget } = $props()

  /** the canvas's own box: the map covers it */
  let view = $state<DOMRect | null>(null)
  const measure = () => {
    view = document.querySelector('.artboard-viewport')?.getBoundingClientRect() ?? null
  }
  $effect(() => {
    const viewport = document.querySelector<HTMLElement>('.artboard-viewport')
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null
    if (viewport) observer?.observe(viewport)
    window.addEventListener('resize', measure)
    measure()
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', measure)
    }
  })
  $effect(() => () => canvasMap.reset())

  const own = $derived(editableCanvas(editor.doc, target))
  const flyThrough = $derived(canvasOf(own))
  const world = $derived(own && own.kind !== 'canvas' ? { ...own, slides: 'flat' } : undefined)
  const refs = $derived(flyThroughStops(editor.doc, target))
  const worldTrack = $derived(world && flyThroughTrack(world, refs, editor.doc))
  const track = $derived(
    flyThrough
      ? flyThroughTrack(flyThrough, refs, { width: editor.doc.width, height: editor.doc.height })
      : null,
  )
  const size = $derived(view ? { width: view.width, height: view.height } : null)
  /** held still during a gesture, so the map does not refit under the pointer */
  let held = $state.raw<Camera | null>(null)
  const cam = $derived(
    held ??
      (flyThrough && track && size ? mapCamera(flyThrough, track, size, canvasMap.view) : null),
  )
  // every board, a board without a card (shape none) as its outline, the camera stops' frames
  const nodes = $derived(flyThrough && track ? canvasMapNodes(flyThrough, track) : [])

  /**
   * Add camera stop here (docs/spec/fly-through.md, 11.2): a slide after the current one, with
   * no content, as a camera stop framing what the map shows; one undo step
   */
  function addCameraStop() {
    if (!cam || !size || !track || target.page !== undefined) return
    const k = cam.zoom * cam.unit
    const centre = toPlane(cam, size, size.width / 2, size.height / 2)
    const frameW = track.width / cam.unit
    const scale = Math.max(size.width / k / frameW, size.height / k / UNIT_FRAME)
    const r = (v: number) => Math.round(v * 100) / 100
    const at = editor.pageIndex + 1
    const page = createPage(
      typeof editor.page.background === 'string' ? editor.page.background : '#ffffff',
    )
    editor.mapDocument((d) => {
      const s = editableCanvas(d, target)
      if (!s) return
      d.pages.splice(at, 0, page)
      setFlyThroughStop(d, page.id, { camera: true }, target)
      setCanvasBoard(s, page.id, {
        x: r(centre.x),
        y: r(centre.y),
        ...(r(scale) !== 1 ? { scale: r(scale) } : {}),
      })
    })
    editor.setPageIndex(at)
    canvasMap.pick = { board: page.id }
  }
  const current = $derived(
    target.page === undefined
      ? refs.findIndex((r) => r.id === editor.page.id)
      : Math.max(
          0,
          refs.findIndex((r) => r.id === flyThroughView.section),
        ),
  )

  /** a decoration's markup, once per element object */
  const markups = new WeakMap<CanvasElement, string>()
  const markup = (d: CanvasDecoration, box: CanvasNode) => {
    let svg = markups.get(d.element)
    if (svg === undefined) markups.set(d.element, (svg = decorationSvg(d, `map-${artPrefix(d)}`)))
    return sizedSvg(svg, box.width, box.height)
  }
  /** an attachment that draws a decoration's markup into its node, again when it changes */
  const artOf = (d: CanvasDecoration, box: CanvasNode) => (node: HTMLElement) => {
    node.innerHTML = trustedHtml(markup(d, box))
  }
  /** a board's slide picture (a deck's; a website's sections have none) */
  const face = (index: number) =>
    target.page === undefined ? slideFace(editor.doc, refs[index]?.id) : Promise.resolve(null)

  const pickOf = (box: CanvasNode): MapPick =>
    box.card ? { board: refs[box.card.index]!.id } : { decoration: box.decoration!.element.id }
  const same = (a: MapPick | null, b: MapPick) =>
    !!a &&
    ('board' in a
      ? 'board' in b && a.board === b.board
      : 'decoration' in b && a.decoration === b.decoration)
  const matrix = (box: CanvasNode) => `matrix(${nodeMatrix(cam!, box.node, box, size!).join(',')})`

  /** the selected thing's corners on the view, and its handles */
  const frame = $derived.by(() => {
    const pick = canvasMap.pick
    if (!pick || !cam || !size) return null
    const box = nodes.find((n) => same(pick, pickOf(n)))
    if (!box) return null
    const [a, b, c, d, e, f] = nodeMatrix(cam, box.node, box, size)
    const at = (x: number, y: number) => [a * x + c * y + e, b * x + d * y + f] as const
    const corners = [at(0, 0), at(box.width, 0), at(box.width, box.height), at(0, box.height)]
    const top = at(box.width / 2, 0)
    const centre = at(box.width / 2, box.height / 2)
    const len = Math.hypot(top[0] - centre[0], top[1] - centre[1]) || 1
    const turn = [
      top[0] + ((top[0] - centre[0]) / len) * 24,
      top[1] + ((top[1] - centre[1]) / len) * 24,
    ] as const
    return { corners, scale: corners[2], turn, top }
  })

  type Drag = {
    mode: 'move' | 'scale' | 'turn' | 'pan'
    pick: MapPick | null
    base: {
      x: number
      y: number
      rotation: number
      scale: number
      width?: number
      height?: number
    } | null
    sx: number
    sy: number
    view: { x: number; y: number }
  }
  let drag: Drag | null = null

  const local = (e: PointerEvent | WheelEvent) => ({
    x: e.clientX - (view?.left ?? 0),
    y: e.clientY - (view?.top ?? 0),
  })

  function go(pick: MapPick) {
    if (!('board' in pick)) return
    if (target.page === undefined)
      editor.setPageIndex(editor.doc.pages.findIndex((p) => p.id === pick.board))
    else flyThroughView.section = pick.board
  }

  function start(e: PointerEvent, mode: Drag['mode'], pick: MapPick | null) {
    if (e.button !== 0 || !flyThrough || !track || !cam) return
    e.preventDefault()
    e.stopPropagation()
    ;(e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId)
    root?.focus()
    const p = local(e)
    let base: Drag['base'] = null
    if (pick) {
      canvasMap.pick = pick
      if (mode === 'move') {
        if ('board' in pick) {
          const id = pick.board
          const { boards } = canvasMap
          canvasMap.boards = !e.shiftKey
            ? [id]
            : boards.includes(id)
              ? boards.filter((board) => board !== id)
              : [...boards, id]
        } else canvasMap.boards = []
      }
      go(pick)
      base = pickedPlace(flyThrough, track, pick)
      const el =
        'decoration' in pick
          ? flyThrough.decorations?.find((d) => d.element.id === pick.decoration)?.element
          : undefined
      if (base && el) base = { ...base, width: el.width, height: el.height }
    } else {
      canvasMap.pick = null
      canvasMap.boards = []
    }
    drag = {
      mode,
      pick,
      base,
      sx: p.x,
      sy: p.y,
      view: { x: canvasMap.view.x, y: canvasMap.view.y },
    }
    if (mode !== 'pan') {
      held = cam
      editor.beginGesture()
    }
  }

  function moveTo(e: PointerEvent) {
    if (!drag || !size) return
    const p = local(e)
    if (drag.mode === 'pan') {
      canvasMap.view = {
        ...canvasMap.view,
        x: drag.view.x + p.x - drag.sx,
        y: drag.view.y + p.y - drag.sy,
      }
      return
    }
    const { pick, base } = drag
    if (!pick || !base || !held) return
    const from = toPlane(held, size, drag.sx, drag.sy)
    const to = toPlane(held, size, p.x, p.y)
    let g: Gesture
    if (drag.mode === 'move') g = { dx: to.x - from.x, dy: to.y - from.y }
    else if (drag.mode === 'scale') {
      const d0 = Math.hypot(from.x - base.x, from.y - base.y) || 1
      g = { scale: Math.hypot(to.x - base.x, to.y - base.y) / d0 }
    } else {
      const a0 = Math.atan2(from.y - base.y, from.x - base.x)
      const a1 = Math.atan2(to.y - base.y, to.x - base.x)
      let turn = ((a1 - a0) * 180) / Math.PI
      if (e.shiftKey) turn = Math.round((base.rotation + turn) / 15) * 15 - base.rotation
      g = { turn }
    }
    editor.mapDocument(
      (d) => {
        const s = editableCanvas(d, target)
        if (s) applyGesture(s, pick, base, g)
      },
      { transient: true },
    )
  }

  function end() {
    if (drag && drag.mode !== 'pan') editor.endGesture()
    drag = null
    held = null
  }

  function wheel(e: WheelEvent) {
    if (!size) return
    e.preventDefault()
    const v = canvasMap.view
    const zoom = Math.min(20, Math.max(0.2, v.zoom * Math.exp(-e.deltaY * 0.0015)))
    const p = local(e)
    const sx = p.x - size.width / 2
    const sy = p.y - size.height / 2
    const k = zoom / v.zoom
    canvasMap.view = { zoom, x: sx - (sx - v.x) * k, y: sy - (sy - v.y) * k }
  }

  function key(e: KeyboardEvent) {
    const pick = canvasMap.pick
    if (!pick || !flyThrough || !track) return
    if ((e.key === 'Delete' || e.key === 'Backspace') && 'decoration' in pick) {
      e.preventDefault()
      editor.mapDocument((d) => {
        const s = editableCanvas(d, target)
        if (s) removeCanvasDecoration(s, pick.decoration)
      })
      canvasMap.pick = null
      return
    }
    const step = e.shiftKey ? 100 : 10
    const moves: Record<string, Gesture> = {
      ArrowLeft: { dx: -step },
      ArrowRight: { dx: step },
      ArrowUp: { dy: -step },
      ArrowDown: { dy: step },
    }
    const g = moves[e.key]
    const base = pickedPlace(flyThrough, track, pick)
    if (!g || !base) return
    e.preventDefault()
    editor.mapDocument((d) => {
      const s = editableCanvas(d, target)
      if (s) applyGesture(s, pick, base, g)
    })
  }

  let root = $state<HTMLElement>()

  /** the map sits on the document's body, over the canvas */
  const toBody = (node: HTMLElement) => {
    document.body.append(node)
    return () => node.remove()
  }
</script>

{#if view && size && cam && flyThrough && !flyThroughView.previewing}
  <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions (the map takes the arrow keys and Delete for the selected board or decoration) -->
  <div
    bind:this={root}
    class="canvas-map"
    {@attach toBody}
    data-canvas-map
    role="application"
    aria-label={t('Canvas map|canvas fly-through')}
    tabindex="0"
    style:left="{view.left}px"
    style:top="{view.top}px"
    style:width="{view.width}px"
    style:height="{view.height}px"
    style:background={world ? 'var(--color-ink-100)' : (flyThrough.plane ?? CANVAS_DEFAULTS.plane)}
    onpointerdown={(e) => start(e, 'pan', null)}
    onpointermove={moveTo}
    onpointerup={end}
    onpointercancel={end}
    onwheel={wheel}
    onkeydown={key}
  >
    {#if world && worldTrack}
      <div class="map-world" aria-hidden="true">
        <FlyThroughStill
          flyThrough={world}
          track={worldTrack}
          t={Math.max(0, current)}
          width={editor.doc.width}
          height={editor.doc.height}
        />
      </div>
    {/if}
    {#each nodes as box (box.key)}
      <div
        class="node"
        class:card={!!box.card && !box.card.camera}
        class:bare={box.card?.shape === 'none' && !box.card.camera}
        class:camera={!!box.card?.camera}
        class:current={box.card?.index === current}
        class:selected={box.card && canvasMap.boards.includes(refs[box.card.index]!.id)}
        data-canvas-node={box.key}
        style:width="{box.width}px"
        style:height="{box.height}px"
        style:transform={matrix(box)}
        style:background={box.card?.shape === 'none' ? undefined : box.card?.fill}
        style:border-radius={box.card ? `${box.card.radius}px` : undefined}
        onpointerdown={(e) => start(e, 'move', pickOf(box))}
        role="presentation"
      >
        {#if box.card && !box.card.camera}
          {#await face(box.card.index) then src}
            {#if src && box.card.shape === 'circle' && track}
              <!-- a circle's slide is the frame inscribed in it -->
              {@const d = Math.hypot(track.width, track.height)}
              <img
                {src}
                alt=""
                draggable="false"
                style:left="{(50 * (d - track.width)) / d}%"
                style:top="{(50 * (d - track.height)) / d}%"
                style:width="{(100 * track.width) / d}%"
                style:height="{(100 * track.height) / d}%"
              />
            {:else if src}<img {src} alt="" draggable="false" />{/if}
          {/await}
        {:else if box.decoration}
          <!-- the decoration's own SVG (pageToSvg), set by an attachment: an {@html} block here
               broke the whole map in a built app (a Svelte runtime error, 2026-11-28) -->
          <div class="art" {@attach artOf(box.decoration, box)}></div>
        {/if}
      </div>
    {/each}
    {#each nodes as box (box.key)}
      {#if box.card}
        {@const [a, b, c, d, e, f] = nodeMatrix(cam, box.node, box, size)}
        <span class="num" style:left="{a * 24 + c * 24 + e}px" style:top="{b * 24 + d * 24 + f}px"
          >{box.card.index + 1}</span
        >
      {/if}
    {/each}
    {#if target.page === undefined}
      <button
        type="button"
        class="artboard-btn-ghost add-camera"
        data-canvas-add="camera"
        onpointerdown={(e) => e.stopPropagation()}
        onclick={addCameraStop}
      >
        {t('Add camera stop here')}
      </button>
    {/if}
    {#if frame}
      <svg class="frame" width={size.width} height={size.height} aria-hidden="true">
        <polygon points={frame.corners.map((p) => p.join(',')).join(' ')} />
        <line x1={frame.top[0]} y1={frame.top[1]} x2={frame.turn[0]} y2={frame.turn[1]} />
      </svg>
      <button
        type="button"
        class="handle scale"
        data-canvas-handle="scale"
        aria-label={t('Scale|canvas map')}
        style:left="{frame.scale[0]}px"
        style:top="{frame.scale[1]}px"
        onpointerdown={(e) => start(e, 'scale', canvasMap.pick)}
      ></button>
      <button
        type="button"
        class="handle turn"
        data-canvas-handle="turn"
        aria-label={t('Turn|canvas map')}
        style:left="{frame.turn[0]}px"
        style:top="{frame.turn[1]}px"
        onpointerdown={(e) => start(e, 'turn', canvasMap.pick)}
      ></button>
    {/if}
  </div>
{/if}

<style>
  .canvas-map {
    position: fixed;
    overflow: hidden;
    z-index: 5;
    touch-action: none;
    cursor: grab;
    outline: none;
  }
  .canvas-map:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }
  .map-world {
    position: absolute;
    inset: 0;
    pointer-events: none;
  }
  .node {
    position: absolute;
    left: 0;
    top: 0;
    transform-origin: 0 0;
    overflow: visible;
    cursor: move;
  }
  .node.card {
    overflow: hidden;
    box-shadow: var(--shadow-menu);
  }
  /* a board without a card: only what the camera frames */
  .node.bare {
    box-shadow: none;
    outline: 2px dashed var(--color-brand-400);
  }
  .node.current {
    outline: 3px solid var(--color-brand-400);
  }
  .node.selected {
    outline: 3px solid var(--color-brand-600);
  }
  /* a camera stop: a framing, not a card (fly-through.md, 11.2) */
  .node.camera {
    border: 2px dashed var(--color-brand-600);
    box-sizing: border-box;
  }
  .add-camera {
    position: absolute;
    left: 0.75rem;
    top: 0.75rem;
    z-index: 2;
    padding: 0.375rem 0.75rem;
    border: 1px solid var(--color-ink-200);
    border-radius: 0.375rem;
    background: var(--color-surface);
    color: var(--color-ink-700);
    font: 500 12px/1.2 var(--font-ui);
    cursor: pointer;
  }
  .add-camera:hover {
    border-color: var(--color-brand-400);
  }
  .art {
    display: contents;
  }
  .node img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
  }
  .num {
    position: absolute;
    pointer-events: none;
    font: 600 12px/1 var(--font-ui);
    padding: 3px 6px;
    border-radius: 999px;
    background: var(--color-brand-600);
    color: var(--color-btn-primary-text);
  }
  .frame {
    position: absolute;
    inset: 0;
    pointer-events: none;
    overflow: visible;
  }
  .frame polygon,
  .frame line {
    fill: none;
    stroke: var(--color-brand-600);
    stroke-width: 1.5;
  }
  .handle {
    position: absolute;
    width: 14px;
    height: 14px;
    margin: -7px 0 0 -7px;
    padding: 0;
    border: 2px solid var(--color-brand-600);
    background: var(--color-surface);
    cursor: pointer;
  }
  .handle.turn {
    border-radius: 50%;
  }
</style>
