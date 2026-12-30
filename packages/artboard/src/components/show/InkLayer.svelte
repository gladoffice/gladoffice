<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { ShowTools } from './tools.svelte'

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
  let drawing = $state<string | null>(null)

  const at = (e: PointerEvent) => {
    const r = svg!.getBoundingClientRect()
    return {
      x: Math.round(((e.clientX - r.left) / r.width) * width),
      y: Math.round(((e.clientY - r.top) / r.height) * height),
    }
  }
  const down = (e: PointerEvent) => {
    if (tools.tool !== 'pen') return
    e.preventDefault()
    e.stopPropagation()
    svg!.setPointerCapture(e.pointerId)
    const p = at(e)
    // a line of no length: a tap leaves a dot
    drawing = `M${p.x} ${p.y} L${p.x} ${p.y}`
  }
  const move = (e: PointerEvent) => {
    if (tools.tool === 'laser') tools.laser = { page, ...at(e) }
    if (drawing === null) return
    const p = at(e)
    drawing += ` L${p.x} ${p.y}`
  }
  const up = (e: PointerEvent) => {
    if (drawing === null) return
    e.stopPropagation()
    tools.addStroke(page, drawing)
    drawing = null
  }
  const stroke = $derived(Math.max(3, width / 320))
</script>

<svg
  bind:this={svg}
  data-show-ink
  viewBox="0 0 {width} {height}"
  preserveAspectRatio="none"
  style="position:absolute;inset:0;width:100%;height:100%;overflow:visible"
  style:pointer-events={interactive && tools.tool !== 'arrow' ? 'auto' : 'none'}
  style:cursor={tools.tool === 'pen' ? 'crosshair' : tools.tool === 'laser' ? 'none' : undefined}
  onpointerdown={interactive ? down : undefined}
  onpointermove={interactive ? move : undefined}
  onpointerup={interactive ? up : undefined}
  onpointerleave={interactive
    ? () => {
        if (tools.tool === 'laser') tools.laser = null
      }
    : undefined}
  onclick={(e) => {
    // with the pen or the laser, a click does not turn the page
    if (tools.tool !== 'arrow') e.stopPropagation()
  }}
  role="presentation"
>
  {#each [...(tools.ink[page] ?? []), ...(drawing ? [drawing] : [])] as d, i (i)}
    <path
      {d}
      data-ink-stroke
      fill="none"
      stroke="var(--show-ink, #e81123)"
      stroke-width={stroke}
      stroke-linecap="round"
      stroke-linejoin="round"
    />
  {/each}
  {#if tools.tool === 'laser' && tools.laser?.page === page}
    <circle
      data-laser
      cx={tools.laser.x}
      cy={tools.laser.y}
      r={stroke * 2.2}
      fill="var(--show-laser, #ff2020)"
      opacity="0.9"
    />
  {/if}
</svg>
