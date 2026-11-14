<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Blur and Sharpen: Size, Hardness, Strength; Dodge and Burn: Size, Hardness, Range, Exposure. -->
<script lang="ts">
  import type { ToolOptionsProps } from '../context'
  import type { DabHandler, DabState } from './dab'

  let { ctx, handler }: ToolOptionsProps = $props()
  const state = $derived((handler as DabHandler<DabState>).state)
</script>

<label>{ctx.t('size')} <input type="range" min="1" max="300" bind:value={ctx.brush.size} /><span class="pe-num">{ctx.brush.size}</span></label>
<label>{ctx.t('hardness')} <input type="range" min="0" max="100" bind:value={ctx.brush.hardness} /><span class="pe-num">{ctx.brush.hardness}</span></label>
{#if state.range}
  <label
    >{ctx.t('range')}
    <select bind:value={state.range} data-pe-range>
      <option value="shadows">{ctx.t('shadows')}</option>
      <option value="midtones">{ctx.t('midtones')}</option>
      <option value="highlights">{ctx.t('highlights')}</option>
    </select></label
  >
  <label>{ctx.t('exposure')} <input type="range" min="1" max="100" bind:value={state.exposure} /><span class="pe-num">{state.exposure}</span></label>
{:else}
  <label>{ctx.t('strength')} <input type="range" min="1" max="100" bind:value={state.strength} /><span class="pe-num">{state.strength}</span></label>
{/if}
