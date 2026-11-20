<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Mesh warp's options: Grid (patches a side), Cancel and Apply. -->
<script lang="ts">
  import { lateText } from '../late/strings.svelte'
  import type { ToolOptionsProps } from '../tools/context'
  import { GRIDS, type MeshHandler } from './mesh'

  let { ctx, handler }: ToolOptionsProps = $props()
  const tool = $derived(handler as MeshHandler)
  let grid = $state((() => (handler as MeshHandler).grid)())
  const end = (apply: boolean) => {
    if (apply) tool.commit?.()
    else tool.cancel?.()
    ctx.exitMode?.()
  }
</script>

<label
  >{ctx.t('grid')}
  <select bind:value={grid} onchange={() => tool.setGrid(grid)} data-pe-mesh-grid>
    {#each GRIDS as n (n)}<option value={n}>{n} × {n}</option>{/each}
  </select></label
>
<span class="pe-pending"
  ><button type="button" class="pe-text-button" onclick={() => end(false)} data-pe-cancel>{ctx.t('cancel')}</button
  ><button type="button" class="pe-text-button pe-primary" onclick={() => end(true)} data-pe-warp-apply>{ctx.t('apply')}</button></span
>
<span class="pe-hint">{lateText(ctx.lang ?? 'en', 'warpHint')}</span>
