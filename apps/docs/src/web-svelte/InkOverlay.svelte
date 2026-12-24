<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import { onDestroy, untrack } from 'svelte'
  import {
    HIGHLIGHTER_ALPHA,
    nextInkId,
    strokeHitTest,
    strokePathD,
    type InkAnnotation,
    type InkPoint,
    type InkStroke,
    type InkTool,
  } from '@gladoffice/docs-core/editor/ink'

  let {
    tool,
    color,
    width,
    zoom,
    annotations,
    onAdd,
    onRemove,
  }: {
    tool: InkTool
    color: string
    width: number
    zoom: number
    annotations: InkAnnotation[]
    onAdd(annotation: InkAnnotation): void
    onRemove(ids: string[]): void
  } = $props()
  let overlay = $state<HTMLDivElement>()
  let anchors = $state<Map<number, InkPoint>>(new Map())
  let live = $state<InkStroke | null>(null)
  /** what the eraser drag has passed over: hidden now, removed in one change at its end */
  let hidden = $state.raw<ReadonlySet<string>>(new Set())
  let gesture: {
    pointer: number
    tool: Exclude<InkTool, 'select'>
    zoom: number
    color: string
    width: number
    points: InkPoint[]
  } | null = null
  let disposed = false
  const zoomFactor = $derived(zoom / 100)

  function measure() {
    if (!overlay) return
    const next = new Map<number, InkPoint>()
    const base = overlay.getBoundingClientRect()
    const page = overlay.closest('.page-wrap') ?? overlay.parentElement
    const blocks = page?.querySelectorAll<HTMLElement>('.ProseMirror > [data-idx]')
    for (const block of blocks ?? []) {
      const index = Number.parseInt(block.dataset.idx ?? '', 10)
      if (!Number.isFinite(index)) continue
      const rect = block.getBoundingClientRect()
      next.set(index, {
        x: (rect.left - base.left) / zoomFactor,
        y: (rect.top - base.top) / zoomFactor,
      })
    }
    anchors = next
  }
  function pickAnchor(start: InkPoint) {
    let best: number | null = null
    let bestTop = -Infinity
    for (const [index, position] of anchors) {
      if (position.y <= start.y && position.y > bestTop) {
        bestTop = position.y
        best = index
      }
    }
    if (best !== null) return best
    let top = Infinity
    for (const [index, position] of anchors) {
      if (position.y < top) {
        top = position.y
        best = index
      }
    }
    return best
  }
  function cancel() {
    const pointer = gesture?.pointer
    gesture = null
    live = null
    if (hidden.size && !disposed) onRemove([...hidden])
    hidden = new Set()
    if (pointer !== undefined && overlay?.hasPointerCapture?.(pointer))
      overlay.releasePointerCapture(pointer)
  }
  $effect(() => {
    void tool
    void zoom
    untrack(cancel)
  })
  $effect(() => {
    void zoomFactor
    const page = overlay?.closest('.page-wrap') ?? overlay?.parentElement
    if (!page) return
    measure()
    const resized = new ResizeObserver(measure)
    const mutated = new MutationObserver(measure)
    resized.observe(page)
    mutated.observe(page, { childList: true, subtree: true, characterData: true })
    return () => {
      resized.disconnect()
      mutated.disconnect()
    }
  })
  onDestroy(() => {
    disposed = true
    cancel()
  })
  function point(event: PointerEvent): InkPoint {
    const rect = overlay!.getBoundingClientRect()
    return {
      x: (event.clientX - rect.left) / zoomFactor,
      y: (event.clientY - rect.top) / zoomFactor,
    }
  }
  function erase(at: InkPoint) {
    if (!gesture) return
    const hits = new Set(hidden)
    for (const annotation of annotations) {
      if (hits.has(annotation.id)) continue
      const position = anchors.get(annotation.anchorIndex)
      if (!position) continue
      const relative = { x: at.x - position.x, y: at.y - position.y }
      if (annotation.stroke) {
        if (strokeHitTest(annotation.stroke, relative, 6)) hits.add(annotation.id)
      } else if (annotation.image) {
        const { offsetXPx: x, offsetYPx: y, widthPx: w, heightPx: h } = annotation.image
        if (relative.x >= x && relative.x <= x + w && relative.y >= y && relative.y <= y + h)
          hits.add(annotation.id)
      }
    }
    if (hits.size > hidden.size) hidden = hits
  }
  function start(event: PointerEvent) {
    if (disposed || tool === 'select' || event.button !== 0 || gesture) return
    event.preventDefault()
    overlay!.setPointerCapture(event.pointerId)
    gesture = {
      pointer: event.pointerId,
      tool,
      zoom,
      color,
      width,
      points: [point(event)],
    }
    if (tool === 'eraser') erase(gesture.points[0])
    else live = { tool, color, width, points: [...gesture.points] }
  }
  function owns(event: PointerEvent) {
    if (gesture && (disposed || gesture.tool !== tool || gesture.zoom !== zoom)) cancel()
    return gesture?.pointer === event.pointerId
  }
  function move(event: PointerEvent) {
    if (!owns(event) || !gesture) return
    const at = point(event)
    if (gesture.tool === 'eraser') {
      erase(at)
      return
    }
    const last = gesture.points.at(-1)!
    if (Math.hypot(at.x - last.x, at.y - last.y) < 0.8) return
    gesture.points.push(at)
    live = {
      tool: gesture.tool,
      color: gesture.color,
      width: gesture.width,
      points: [...gesture.points],
    }
  }
  function finish(event: PointerEvent) {
    if (!owns(event) || !gesture) return
    const completed = gesture
    cancel()
    if (completed.tool === 'eraser') return
    const index = pickAnchor(completed.points[0])
    if (index === null) return
    const position = anchors.get(index)!
    onAdd({
      id: nextInkId(),
      anchorIndex: index,
      stroke: {
        tool: completed.tool,
        color: completed.color,
        width: completed.width,
        points: completed.points.map((point) => ({
          x: point.x - position.x,
          y: point.y - position.y,
        })),
      },
    })
  }
  function abandon(event: PointerEvent) {
    if (owns(event)) cancel()
  }
</script>

{#snippet stroke(stroke: InkStroke, position?: InkPoint)}
  <path
    d={strokePathD(stroke.points)}
    transform={position ? `translate(${position.x} ${position.y})` : undefined}
    stroke={`#${stroke.color}`}
    stroke-width={stroke.width}
    stroke-opacity={stroke.tool === 'highlighter' ? HIGHLIGHTER_ALPHA : 1}
    fill="none"
    stroke-linecap="round"
    stroke-linejoin="round"
  />
{/snippet}
<!-- Freehand input; its tool controls are exposed in the Draw ribbon. -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  bind:this={overlay}
  class={`ink-overlay ${tool !== 'select' ? `ink-active ink-tool-${tool}` : ''}`}
  onpointerdown={start}
  onpointermove={move}
  onpointerup={finish}
  onpointercancel={abandon}
  onlostpointercapture={abandon}
>
  <svg class="ink-svg" aria-hidden="true">
    {#each annotations as annotation (annotation.id)}
      {@const position = hidden.has(annotation.id)
        ? undefined
        : anchors.get(annotation.anchorIndex)}
      {#if position && annotation.stroke}
        {@render stroke(annotation.stroke, position)}
      {:else if position && annotation.image?.dataUrl}
        <image
          href={annotation.image.dataUrl}
          x={position.x + annotation.image.offsetXPx}
          y={position.y + annotation.image.offsetYPx}
          width={annotation.image.widthPx}
          height={annotation.image.heightPx}
        />
      {/if}
    {/each}
    {#if live}{@render stroke(live)}{/if}
  </svg>
</div>
