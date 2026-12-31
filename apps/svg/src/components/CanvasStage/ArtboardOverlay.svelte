<!-- SPDX-License-Identifier: Apache-2.0 -->
<svelte:options namespace="svg" />

<script lang="ts">
  // Each artboard's edge and name on the canvas (docs/spec/svg-editor.md, Artboards). The
  // rectangle itself has no paint to press on, so its name carries its id: the press selects
  // and drags it as one on any other layer.
  import { artboardsOf } from '../../model/artboards'
  import type { Project } from '../../model/types'

  let { project, zoom }: { project: Project; zoom: number } = $props()
</script>

{#each artboardsOf(project) as { id, name, x, y, width, height } (id)}
  <g class="named-artboard">
    <rect
      {x}
      {y}
      {width}
      {height}
      stroke-dasharray="4 3"
      pointer-events="none"
      vector-effect="non-scaling-stroke"
    />
    <text {x} y={y - 5 / zoom} font-size={12 / zoom} data-node-id={id}>{name}</text>
  </g>
{/each}

<style>
  rect {
    fill: none;
    stroke: var(--svg-select);
  }
  text {
    fill: var(--svg-select);
    font-family: var(--font-ui);
    cursor: move;
    user-select: none;
  }
</style>
