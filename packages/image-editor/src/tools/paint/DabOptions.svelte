<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Blur and Sharpen: Size, Hardness, Strength; Dodge and Burn: Size, Hardness, Range, Exposure. -->
<script lang="ts">
  import SliderField from '@gladoffice/ui/svelte/SliderField.svelte'
  import BrushSize from '../BrushSize.svelte'
  import type { ToolOptionsProps } from '../context'
  import type { DabHandler, DabState } from './dab'

  let { ctx, handler }: ToolOptionsProps = $props()
  const state = $derived((handler as DabHandler<DabState>).state)
</script>

<BrushSize brush={ctx.brush} label={ctx.t('size')} />
<SliderField
  label={ctx.t('hardness')}
  min={0}
  max={100}
  unit="%"
  bind:value={ctx.brush.hardness}
  fieldClass="pe-number"
  fieldAttrs={{ 'data-pe-hardness': '' }}
/>
{#if state.range}
  <label
    >{ctx.t('range')}
    <select bind:value={state.range} data-pe-range>
      <option value="shadows">{ctx.t('shadows')}</option>
      <option value="midtones">{ctx.t('midtones')}</option>
      <option value="highlights">{ctx.t('highlights')}</option>
    </select></label
  >
  <SliderField
    label={ctx.t('exposure')}
    min={1}
    max={100}
    unit="%"
    bind:value={state.exposure}
    fieldClass="pe-number"
    fieldAttrs={{ 'data-pe-exposure': '' }}
  />
{:else}
  <SliderField
    label={ctx.t('strength')}
    min={1}
    max={100}
    unit="%"
    bind:value={state.strength}
    fieldClass="pe-number"
    fieldAttrs={{ 'data-pe-strength': '' }}
  />
{/if}
