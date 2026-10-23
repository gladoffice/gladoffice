<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { editor } from '../store/editorStore.svelte'
  import { preview } from '../components/responsive/preview.svelte'
  import { annotate } from './state.svelte'
  import { boundsOf, MARK_COLORS, PIN_TEXT, type Mark, type Point } from './payload'

  /**
   * Annotate for AI (docs/spec/editors.md): the marks over the page, in screen space,
   * following zoom and pan. While annotating, a drag draws the armed mark and a click
   * with Pin places a pin; the document underneath is not touched.
   */
  let { toPagePoint }: { toPagePoint: (clientX: number, clientY: number) => Point } = $props()

  /** the mark being drawn, in page px */
  let draft = $state<{ start: Point; points: Point[] } | null>(null)

  const pageId = $derived(editor.page.id)
  /** a website's or app's preview width: marks belong to the page as drawn there */
  const width = $derived(preview.active ? preview.width : undefined)
  const shown = $derived(
    annotate.active || annotate.faded ? annotate.setOn(pageId, width) : null,
  )
  const sx = (x: number) => editor.pan.x + x * editor.zoom
  const sy = (y: number) => editor.pan.y + y * editor.zoom
  const path = (points: readonly Point[]) =>
    points.map((p, i) => `${i ? 'L' : 'M'}${sx(p.x)} ${sy(p.y)}`).join(' ')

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
    if (Math.hypot(point.x - last.x, point.y - last.y) * editor.zoom < 2) return
    if (annotate.tool === 'pen') draft.points.push(point)
    else draft.points = [point]
  }
  const up = () => {
    const mark = draftMark
    draft = null
    if (!mark) return
    // a click without a drag makes no highlight
    if (mark.kind !== 'pen' && Math.min(mark.box.width, mark.box.height) * editor.zoom < 4) return
    annotate.addMark(pageId, mark, width)
  }
</script>

{#if shown || annotate.active}
  <svg
    class="artboard-annotate-layer"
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
          cx={sx(mark.box.x + mark.box.width / 2)}
          cy={sy(mark.box.y + mark.box.height / 2)}
          rx={(mark.box.width / 2) * editor.zoom}
          ry={(mark.box.height / 2) * editor.zoom}
          fill={color}
          fill-opacity="0.14"
          stroke={color}
          stroke-width="2.5"
          data-mark="ellipse"
        />
      {:else}
        <rect
          x={sx(mark.box.x)}
          y={sy(mark.box.y)}
          width={mark.box.width * editor.zoom}
          height={mark.box.height * editor.zoom}
          fill={color}
          fill-opacity="0.14"
          stroke={color}
          stroke-width="2.5"
          data-mark="rect"
        />
      {/if}
    {/each}
    {#each shown?.pins ?? [] as pin, i (i)}
      <g data-pin={i + 1}>
        <circle
          cx={sx(pin.x)}
          cy={sy(pin.y)}
          r="11"
          fill={MARK_COLORS[pin.color]}
          stroke={PIN_TEXT}
          stroke-width="2"
        />
        <text x={sx(pin.x)} y={sy(pin.y)} fill={PIN_TEXT} class="artboard-annotate-pin-number"
          >{i + 1}</text
        >
      </g>
    {/each}
  </svg>
{/if}
