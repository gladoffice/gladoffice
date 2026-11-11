<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Paint bucket: Tolerance, Contiguous, Opacity, All layers. -->
<script lang="ts">
  import type { BucketHandler } from '../bucket.svelte'
  import type { ToolOptionsProps } from '../context'

  let { ctx, handler }: ToolOptionsProps = $props()
  const state = $derived((handler as BucketHandler).state)
</script>

<label>{ctx.t('tolerance')} <input type="range" min="0" max="100" bind:value={state.tolerance} /><span class="pe-num">{state.tolerance}</span></label>
<label><input type="checkbox" bind:checked={state.contiguous} /> {ctx.t('contiguous')}</label>
<label>{ctx.t('opacity')} <input type="range" min="1" max="100" bind:value={state.opacity} /><span class="pe-num">{state.opacity}</span></label>
<label><input type="checkbox" bind:checked={state.allLayers} /> {ctx.t('allLayers')}</label>
