<!-- SPDX-License-Identifier: Apache-2.0 -->
<svelte:options namespace="svg" />

<script module lang="ts">
  import type { BBox } from '../../model/geometry'
  import type { ScaleHandle } from '../../hooks/CanvasInteraction.svelte'

  const HANDLES: Array<{ name: ScaleHandle; x: number; y: number; cursor: string }> = [
    { name: 'nw', x: 0, y: 0, cursor: 'nwse-resize' },
    { name: 'n', x: 0.5, y: 0, cursor: 'ns-resize' },
    { name: 'ne', x: 1, y: 0, cursor: 'nesw-resize' },
    { name: 'e', x: 1, y: 0.5, cursor: 'ew-resize' },
    { name: 'se', x: 1, y: 1, cursor: 'nwse-resize' },
    { name: 's', x: 0.5, y: 1, cursor: 'ns-resize' },
    { name: 'sw', x: 0, y: 1, cursor: 'nesw-resize' },
    { name: 'w', x: 0, y: 0.5, cursor: 'ew-resize' },
  ]
</script>

<script lang="ts">
  let { bbox, zoom }: { bbox: BBox; zoom: number } = $props()

  const handleSize = $derived(11 / zoom)
  const centerX = $derived(bbox.x + bbox.width / 2)
  const centerY = $derived(bbox.y + bbox.height / 2)
  const rotateY = $derived(bbox.y - 30 / zoom)
  const anchorArm = $derived(6.5 / zoom)
</script>

<g class="selection-overlay">
  <rect
    class="selection-outline"
    x={bbox.x}
    y={bbox.y}
    width={bbox.width}
    height={bbox.height}
    fill="none"
    pointer-events="none"
    vector-effect="non-scaling-stroke"
  />
  <line
    class="selection-rotate-line"
    x1={centerX}
    y1={bbox.y}
    x2={centerX}
    y2={rotateY}
    pointer-events="none"
    vector-effect="non-scaling-stroke"
  />
  <circle
    class="selection-handle selection-rotate-handle"
    cx={centerX}
    cy={rotateY}
    r={handleSize / 2}
    data-transform-handle="rotate"
    vector-effect="non-scaling-stroke"
  />
  {#each HANDLES as handle (handle.name)}
    <rect
      class="selection-handle"
      x={bbox.x + bbox.width * handle.x - handleSize / 2}
      y={bbox.y + bbox.height * handle.y - handleSize / 2}
      width={handleSize}
      height={handleSize}
      data-transform-handle={handle.name}
      style:cursor={handle.cursor}
      vector-effect="non-scaling-stroke"
    />
  {/each}
  <g class="selection-anchor" pointer-events="none">
    <circle cx={centerX} cy={centerY} r={5 / zoom} vector-effect="non-scaling-stroke" />
    <path
      d="M{centerX - anchorArm} {centerY}H{centerX + anchorArm}M{centerX} {centerY -
        anchorArm}V{centerY + anchorArm}"
      vector-effect="non-scaling-stroke"
    />
  </g>
</g>
