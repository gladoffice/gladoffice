<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { ui } from '../uiState.svelte'
  import { penOpacity } from '../../utils/ink'
  import { LASER, LASER_OPACITY, laserRadius, showPen } from './ink-look'
  import type { ShowStroke, ShowTools } from './tools.svelte'

  /**
   * The pen's ink and the laser dot over one slide, in page px. Interactive where the
   * presenter points (Present, presenter view); a mirror in the audience window.
   */
  let {
    tools,
    page,
    width,
    height,
    interactive = false,
  }: {
    tools: ShowTools
    page: string
    width: number
    height: number
    interactive?: boolean
  } = $props()

  let svg = $state<SVGSVGElement>()
  let drawing = $state<ShowStroke | null>(null)

  const at = (e: PointerEvent) => {
    const r = svg!.getBoundingClientRect()
    return {
      x: Math.round(((e.clientX - r.left) / r.width) * width),
      y: Math.round(((e.clientY - r.top) / r.height) * height),
    }
  }
  const down = (e: PointerEvent) => {
    const { tool } = tools
    if (tool !== 'pen' && tool !== 'highlighter') return
    e.preventDefault()
    e.stopPropagation()
    svg!.setPointerCapture(e.pointerId)
    const p = at(e)
    // a line of no length: a tap leaves a dot
    const d = `M${p.x} ${p.y} L${p.x} ${p.y}`
    drawing = tool === 'highlighter' ? { d, highlighter: true } : { d }
    ui.talk?.penDown()
  }
  const move = (e: PointerEvent) => {
    if (tools.tool === 'laser') tools.laser = { page, ...at(e) }
    if (drawing === null) return
    const p = at(e)
    drawing.d += ` L${p.x} ${p.y}`
  }
  const up = (e: PointerEvent) => {
    if (drawing === null) return
    e.stopPropagation()
    tools.addStroke(page, drawing)
    drawing = null
  }
  const laser = $derived(tools.tool === 'laser' && tools.laser?.page === page ? tools.laser : null)

  // a talk being recorded (design-slide-tools.md, Record a talk)
  $effect(() => {
    if (interactive) ui.talk?.strokes(page, tools.ink[page] ?? [])
  })
  $effect(() => {
    if (interactive) ui.talk?.laser(laser)
  })
</script>

<svg
  bind:this={svg}
  data-show-ink
  viewBox="0 0 {width} {height}"
  preserveAspectRatio="none"
  style="position:absolute;inset:0;width:100%;height:100%;overflow:visible"
  style:pointer-events={interactive && tools.tool !== 'arrow' ? 'auto' : 'none'}
  style:cursor={tools.tool === 'laser' ? 'none' : tools.tool === 'arrow' ? undefined : 'crosshair'}
  onpointerdown={interactive ? down : undefined}
  onpointermove={interactive ? move : undefined}
  onpointerup={interactive ? up : undefined}
  onpointerleave={interactive
    ? () => {
        if (tools.tool === 'laser') tools.laser = null
      }
    : undefined}
  onclick={(e) => {
    // with a tool, a click does not turn the page
    if (tools.tool !== 'arrow') e.stopPropagation()
  }}
  role="presentation"
>
  {#each [...(tools.ink[page] ?? []), ...(drawing ? [drawing] : [])] as stroke, i (i)}
    {@const pen = showPen(stroke.highlighter, width)}
    <path
      d={stroke.d}
      data-ink-stroke
      fill="none"
      stroke={pen.color}
      stroke-width={pen.width}
      opacity={penOpacity(pen)}
      stroke-linecap="round"
      stroke-linejoin="round"
    />
  {/each}
  {#if laser}
    <circle
      data-laser
      cx={laser.x}
      cy={laser.y}
      r={laserRadius(width)}
      fill="var(--show-laser, {LASER})"
      opacity={LASER_OPACITY}
    />
  {/if}
</svg>
