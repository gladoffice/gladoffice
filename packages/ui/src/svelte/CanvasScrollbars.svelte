<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { Attachment } from 'svelte/attachments'
  import { dragPan, pagePan, scrollArea, thumb, type ScrollArea } from '../canvas-scroll'

  /**
   * The scrollbars over a canvas that pans by moving its page (docs/spec/editors.md, Canvas
   * scrollbars): the design editors, the image editor and SVG Vector. Placed inside the
   * canvas's positioned box; knows no editor: the canvas's size, the page's box on screen
   * (canvas px), the margin around it and how to pan come in as props. A mouse affordance:
   * hidden from assistive technology, no tab stop, none on a touch-only device.
   */
  let {
    view,
    content,
    margin,
    onPan,
    onWheel,
  }: {
    /** the canvas's size */
    view: { width: number; height: number }
    /** the page on screen, in canvas px */
    content: { x: number; y: number; width: number; height: number }
    /** the space around the page that the area also holds (the editor's fit margin) */
    margin: number
    /** move the page by (dx, dy) canvas px */
    onPan: (dx: number, dy: number) => void
    /** the wheel over a bar, where the canvas does not hear it on the way up */
    onWheel?: (e: WheelEvent) => void
  } = $props()

  type Axis = 'x' | 'y'
  /** a bar's thickness, which also leaves the corner where both meet */
  const BAR = 10
  const AXES: Axis[] = ['x', 'y']

  const areas = $derived({
    x: scrollArea(view.width, content.x, content.width, margin),
    y: scrollArea(view.height, content.y, content.height, margin),
  })
  const length = (axis: Axis) => (axis === 'x' ? view.width : view.height)
  const track = (axis: Axis) =>
    axis === 'x' ? view.width - (areas.y ? BAR : 0) : view.height - (areas.x ? BAR : 0)
  const thumbs = $derived({
    x: areas.x && thumb(view.width, areas.x, track('x')),
    y: areas.y && thumb(view.height, areas.y, track('y')),
  })

  /** the thumb being dragged: the area, track and thumb as at the press, and the pan so far */
  let drag: {
    axis: Axis
    area: ScrollArea
    track: number
    size: number
    from: number
    done: number
  } | null = null
  let dragging = $state<Axis | null>(null)

  const stop = (e: Event) => e.stopPropagation()
  const along = (axis: Axis, e: MouseEvent) => {
    const box = (e.currentTarget as HTMLElement).getBoundingClientRect()
    return axis === 'x' ? e.clientX - box.left : e.clientY - box.top
  }
  const pan = (axis: Axis, by: number) => (axis === 'x' ? onPan(by, 0) : onPan(0, by))

  function press(axis: Axis, e: PointerEvent) {
    // a middle drag pans the canvas, as anywhere on it
    if (e.button === 1) return
    stop(e)
    if (e.button !== 0) return
    e.preventDefault()
    const area = areas[axis]
    const t = thumbs[axis]
    if (!area || !t) return
    const at = along(axis, e)
    if (at < t.at || at > t.at + t.size)
      return pan(axis, pagePan(length(axis), area, at < t.at ? -1 : 1))
    drag = { axis, area, track: track(axis), size: t.size, from: at, done: 0 }
    dragging = axis
    ;(e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId)
  }

  function move(axis: Axis, e: PointerEvent) {
    if (drag?.axis !== axis) return
    const total = dragPan(
      length(axis),
      drag.area,
      drag.track,
      drag.size,
      along(axis, e) - drag.from,
    )
    if (total !== drag.done) pan(axis, total - drag.done)
    drag.done = total
  }

  function release(e: PointerEvent) {
    if (e.button !== 1) stop(e)
    drag = null
    dragging = null
  }

  /**
   * A bar's own listeners, not Svelte's delegated ones: those run at the root, after the
   * canvas's native listeners have heard the event, so they could not keep it from the canvas.
   */
  const listen =
    (axis: Axis): Attachment<HTMLElement> =>
    (el) => {
      const handlers: [string, (e: Event) => void][] = [
        ['pointerdown', (e) => press(axis, e as PointerEvent)],
        ['pointermove', (e) => move(axis, e as PointerEvent)],
        ['pointerup', (e) => release(e as PointerEvent)],
        ['pointercancel', (e) => release(e as PointerEvent)],
        ['click', stop],
        ['dblclick', stop],
        ['contextmenu', (e) => (stop(e), e.preventDefault())],
        ['wheel', (e) => onWheel?.(e as WheelEvent)],
      ]
      for (const [type, fn] of handlers) el.addEventListener(type, fn)
      return () => {
        for (const [type, fn] of handlers) el.removeEventListener(type, fn)
      }
    }
</script>

<div class="canvas-scrollbars" aria-hidden="true" data-canvas-scrollbars>
  {#each AXES as axis (axis)}
    {@const t = thumbs[axis]}
    {#if t}
      <div
        class="canvas-scrollbar {axis}"
        data-canvas-scrollbar={axis}
        style:inset-inline-end={axis === 'x' ? `${areas.y ? BAR : 0}px` : undefined}
        style:bottom={axis === 'y' ? `${areas.x ? BAR : 0}px` : undefined}
        {@attach listen(axis)}
      >
        <div
          class="canvas-scroll-thumb"
          class:dragging={dragging === axis}
          data-canvas-scroll-thumb
          style:left={axis === 'x' ? `${t.at}px` : undefined}
          style:width={axis === 'x' ? `${t.size}px` : undefined}
          style:top={axis === 'y' ? `${t.at}px` : undefined}
          style:height={axis === 'y' ? `${t.size}px` : undefined}
        ></div>
      </div>
    {/if}
  {/each}
</div>

<style>
  .canvas-scrollbars {
    position: absolute;
    inset: 0;
    z-index: 4;
    pointer-events: none;
  }
  /* a touch-only device pans with a finger and shows none */
  @media not (any-pointer: fine) {
    .canvas-scrollbars {
      display: none;
    }
  }
  .canvas-scrollbar {
    position: absolute;
    pointer-events: auto;
    cursor: pointer;
    touch-action: none;
    border-radius: 5px;
  }
  .canvas-scrollbar:hover {
    background: color-mix(in srgb, var(--text-secondary) 12%, transparent);
  }
  .canvas-scrollbar.x {
    bottom: 0;
    inset-inline-start: 0;
    height: 10px;
  }
  .canvas-scrollbar.y {
    top: 0;
    inset-inline-end: 0;
    width: 10px;
  }
  .canvas-scroll-thumb {
    position: absolute;
    border-radius: 3px;
    background: color-mix(in srgb, var(--text-secondary) 45%, transparent);
  }
  .x > .canvas-scroll-thumb {
    top: 2px;
    bottom: 2px;
  }
  .y > .canvas-scroll-thumb {
    left: 2px;
    right: 2px;
  }
  .canvas-scrollbar:hover > .canvas-scroll-thumb,
  .canvas-scroll-thumb.dragging {
    background: color-mix(in srgb, var(--text-secondary) 70%, transparent);
  }
</style>
