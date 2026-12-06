<!--
  @component
  SPDX-License-Identifier: Apache-2.0
  A rectangle's or an ellipse's own handles (docs/spec/svg-editor.md, Shape handles), in
  world space with screen-constant sizes, each on a transparent hit target like the other
  canvas handles. `ShapeHandles` hit-tests their `data-shape-handle`.
-->
<svelte:options namespace="svg" />

<script lang="ts">
  import type { ShapeHandleTarget } from '../../hooks/ShapeHandles.svelte'

  let {
    target,
    zoom,
    coarse = false,
  }: {
    target: ShapeHandleTarget
    zoom: number
    /** a coarse pointer: every hit target is 44 px (docs/spec/svg-editor.md, Look) */
    coarse?: boolean
  } = $props()

  const size = $derived(9 / zoom)
  const hit = $derived((coarse ? 44 : 24) / zoom)
  // later handles are drawn on top: the circles over the squares they may sit on
  const ordered = $derived(
    [...target.handles].sort((a, b) => Number(a.kind === 'circle') - Number(b.kind === 'circle')),
  )
</script>

<g class="shape-handles">
  {#each ordered as handle (handle.name)}
    {#if handle.kind === 'square'}
      <rect
        class="canvas-hit"
        x={handle.world.x - hit / 2}
        y={handle.world.y - hit / 2}
        width={hit}
        height={hit}
        data-shape-handle={handle.name}
      />
    {:else}
      <circle
        class="canvas-hit"
        cx={handle.world.x}
        cy={handle.world.y}
        r={hit / 2}
        data-shape-handle={handle.name}
      />
    {/if}
  {/each}
  {#each ordered as handle (handle.name)}
    {#if handle.kind === 'square'}
      <rect
        class="shape-handle"
        x={handle.world.x - size / 2}
        y={handle.world.y - size / 2}
        width={size}
        height={size}
        data-shape-handle={handle.name}
        vector-effect="non-scaling-stroke"
      />
    {:else}
      <circle
        class="shape-handle"
        cx={handle.world.x}
        cy={handle.world.y}
        r={size / 2}
        data-shape-handle={handle.name}
        vector-effect="non-scaling-stroke"
      />
    {/if}
  {/each}
</g>

<style>
  /* the scale handles' colours swapped (Shape handles) */
  .shape-handle {
    fill: var(--svg-select);
    stroke: var(--svg-handle);
    stroke-width: 1.4;
  }

  [data-shape-handle] {
    cursor: pointer;
  }
</style>
