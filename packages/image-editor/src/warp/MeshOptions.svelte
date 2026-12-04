<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Mesh warp's options: Grid (patches a side), Cancel and Apply. -->
<script lang="ts">
  import type { ToolOptionsProps } from '../tools/context'
  import { GRIDS, type MeshHandler } from './mesh'

  let { ctx, handler }: ToolOptionsProps = $props()
  const tool = $derived(handler as MeshHandler)
  let grid = $state((() => (handler as MeshHandler).grid)())
  const end = (apply: boolean) =>
    ctx.enqueue(
      () => {
        if (apply) tool.commit?.()
        else tool.cancel?.()
        ctx.exitMode?.()
      },
      { finish: false },
    )
</script>

<label
  >{ctx.t('grid')}
  <select
    bind:value={grid}
    onchange={() => ctx.enqueue(() => tool.setGrid(grid), { finish: false })}
    data-pe-mesh-grid
  >
    {#each GRIDS as n (n)}<option value={n}>{n} × {n}</option>{/each}
  </select></label
>
<span class="pe-pending"
  ><button type="button" class="pe-text-button" onclick={() => end(false)} data-pe-cancel
    >{ctx.t('cancel')}</button
  ><button
    type="button"
    class="pe-text-button pe-primary"
    onclick={() => end(true)}
    data-pe-warp-apply>{ctx.t('apply')}</button
  ></span
>
<span class="pe-hint">{ctx.t('warpHint')}</span>
