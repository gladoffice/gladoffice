<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Shapes: Fill or Outline with a width; Rounded rectangle: Radius; Polygon: Sides; Star: Points; Line and Arrow: Width. -->
<script lang="ts">
  import type { ToolOptionsProps } from '../context'
  import { isLine, type ShapeHandler } from '../shapes.svelte'

  let { ctx, handler }: ToolOptionsProps = $props()
  const tool = $derived(handler as ShapeHandler)
  const state = $derived(tool.state)
  const line = $derived(isLine(tool.kind))
</script>

{#if !line}
  <label
    ><select bind:value={state.outline} aria-label={ctx.t('shapes')} data-pe-shape-style>
      <option value={false}>{ctx.t('fill')}</option>
      <option value={true}>{ctx.t('outline')}</option>
    </select></label
  >
{/if}
{#if line || state.outline}
  <label>{ctx.t('width')} <input type="number" min="1" max="100" bind:value={state.width} class="pe-number" /></label>
{/if}
{#if tool.kind === 'shapeRounded'}
  <label>{ctx.t('radius')} <input type="number" min="0" max="1000" bind:value={state.radius} class="pe-number" /></label>
{:else if tool.kind === 'shapePolygon'}
  <label>{ctx.t('sides')} <input type="number" min="3" max="12" bind:value={state.sides} class="pe-number" /></label>
{:else if tool.kind === 'shapeStar'}
  <label>{ctx.t('points')} <input type="number" min="3" max="12" bind:value={state.points} class="pe-number" /></label>
{/if}
