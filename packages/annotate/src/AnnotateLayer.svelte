<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { annotate } from './state.svelte'
  import { boundsOf, MARK_COLORS, PIN_TEXT, type Mark, type Point, type Rect } from './payload'

  /**
   * Annotate for AI (docs/spec/editors.md): the marks over the page, in screen space,
   * following zoom and pan. While annotating, a drag draws the armed mark and a click
   * with Pin places a pin; the document underneath is not touched.
   */
  let {
    pageId,
    width = undefined,
    zoom,
    toPagePoint,
    toScreen,
  }: {
    pageId: string
    /** a website's or app's preview width: marks belong to the page as drawn there */
    width?: number | undefined
    /** screen px per unit of the page */
    zoom: number
    toPagePoint: (clientX: number, clientY: number) => Point
    /** a point of the page in the layer's own px */
    toScreen: (point: Point) => Point
  } = $props()

  /** the mark being drawn, in the page's units */
  let draft = $state<{ start: Point; points: Point[] } | null>(null)

  const shown = $derived(annotate.active || annotate.faded ? annotate.setOn(pageId, width) : null)
  const path = (points: readonly Point[]) =>
    points
      .map(toScreen)
      .map((p, i) => `${i ? 'L' : 'M'}${p.x} ${p.y}`)
      .join(' ')
  /** a box of the page in the layer's px: a turned page swaps its sides */
  const onScreen = ({ x, y, width, height }: Rect) =>
    boundsOf([toScreen({ x, y }), toScreen({ x: x + width, y: y + height })])

  const draftMark = $derived.by((): Mark | null => {
    if (!draft) return null
    const tool = annotate.tool
    if (tool === 'pin') return null
    if (tool === 'pen')
      return {
        kind: 'pen',
        color: annotate.color,
        box: boundsOf(draft.points),
        points: draft.points,
      }
    const end = draft.points.at(-1) ?? draft.start
    return { kind: tool, color: annotate.color, box: boundsOf([draft.start, end]) }
  })

  const down = (e: PointerEvent) => {
    if (!annotate.active || e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    const point = toPagePoint(e.clientX, e.clientY)
    if (annotate.tool === 'pin') {
      annotate.addPin(pageId, point, width)
      return
    }
    ;(e.currentTarget as Element).setPointerCapture?.(e.pointerId)
    draft = { start: point, points: [point] }
  }
  const move = (e: PointerEvent) => {
    if (!draft) return
    const point = toPagePoint(e.clientX, e.clientY)
    const last = draft.points.at(-1)!
    // about two screen px between kept points
    if (Math.hypot(point.x - last.x, point.y - last.y) * zoom < 2) return
    if (annotate.tool === 'pen') draft.points.push(point)
    else draft.points = [point]
  }
  const up = () => {
    const mark = draftMark
    draft = null
    if (!mark) return
    // a click without a drag makes no highlight
    if (mark.kind !== 'pen' && Math.min(mark.box.width, mark.box.height) * zoom < 4) return
    annotate.addMark(pageId, mark, width)
  }
</script>

{#if shown || annotate.active}
  <svg
    class="layer"
    data-annotate-layer
    data-active={annotate.active || undefined}
    data-faded={(annotate.faded && !annotate.active) || undefined}
    aria-hidden="true"
    onpointerdown={down}
    onpointermove={move}
    onpointerup={up}
    onpointercancel={() => (draft = null)}
  >
    {#each [...(shown?.marks ?? []), ...(draftMark ? [draftMark] : [])] as mark, i (i)}
      {@const color = MARK_COLORS[mark.color]}
      {@const box = onScreen(mark.box)}
      {#if mark.kind === 'pen' && mark.points}
        <path
          d={path(mark.points)}
          fill="none"
          stroke={color}
          stroke-width="3"
          stroke-linecap="round"
          stroke-linejoin="round"
          data-mark="pen"
        />
      {:else if mark.kind === 'ellipse'}
        <ellipse
          cx={box.x + box.width / 2}
          cy={box.y + box.height / 2}
          rx={box.width / 2}
          ry={box.height / 2}
          fill={color}
          fill-opacity="0.14"
          stroke={color}
          stroke-width="2.5"
          data-mark="ellipse"
        />
      {:else}
        <rect
          x={box.x}
          y={box.y}
          width={box.width}
          height={box.height}
          fill={color}
          fill-opacity="0.14"
          stroke={color}
          stroke-width="2.5"
          data-mark="rect"
        />
      {/if}
    {/each}
    {#each shown?.pins ?? [] as pin, i (i)}
      {@const at = toScreen(pin)}
      <g data-pin={i + 1}>
        <circle
          cx={at.x}
          cy={at.y}
          r="11"
          fill={MARK_COLORS[pin.color]}
          stroke={PIN_TEXT}
          stroke-width="2"
        />
        <text
          x={at.x}
          y={at.y}
          fill={PIN_TEXT}
          text-anchor="middle"
          dominant-baseline="central"
          pointer-events="none"
          class="pin-number">{i + 1}</text
        >
      </g>
    {/each}
  </svg>
{/if}

<style>
  .layer {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    overflow: visible;
    pointer-events: none;
    z-index: 15;
  }

  .layer[data-active] {
    pointer-events: auto;
    cursor: crosshair;
    touch-action: none;
  }

  .layer[data-faded] {
    opacity: 0.45;
  }

  .pin-number {
    font: 700 12px/1 var(--font-sans);
  }
</style>
