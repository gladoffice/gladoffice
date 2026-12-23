<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Blur and Sharpen: Size, Hardness, Strength; Dodge and Burn: Size, Hardness, Range, Exposure. -->
<script lang="ts">
  import '../../late/words'
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import SliderField from '@gladoffice/ui/svelte/SliderField.svelte'
  import BrushSize from '../BrushSize.svelte'
  import type { ToolOptionsProps } from '../context'
  import type { DabHandler, DabState } from './dab'

  let { ctx, handler }: ToolOptionsProps = $props()
  const uid = $props.id()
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
  <span class="pe-field">
    <span id="{uid}-range">{ctx.t('range')}</span>
    <Select
      bind:value={state.range}
      labelledby="{uid}-range"
      options={[
        { value: 'shadows', label: ctx.t('shadows') },
        { value: 'midtones', label: ctx.t('midtones') },
        { value: 'highlights', label: ctx.t('highlights') },
      ]}
      data-pe-range=""
    />
  </span>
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
