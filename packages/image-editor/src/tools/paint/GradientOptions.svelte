<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Gradient: Type, Colors, Reverse, Opacity. -->
<script lang="ts">
  import '../../late/words'
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import SliderField from '@gladoffice/ui/svelte/SliderField.svelte'
  import type { ToolOptionsProps } from '../context'
  import type { GradientHandler } from '../gradient.svelte'

  let { ctx, handler }: ToolOptionsProps = $props()
  const state = $derived((handler as GradientHandler).state)
  const uid = $props.id()
</script>

<span class="pe-field">
  <span id="{uid}-type">{ctx.t('gradientType')}</span>
  <Select
    bind:value={state.type}
    labelledby="{uid}-type"
    options={[
      { value: 'linear', label: ctx.t('linear') },
      { value: 'radial', label: ctx.t('radial') },
      { value: 'angle', label: ctx.t('angle') },
      { value: 'diamond', label: ctx.t('diamond') },
    ]}
    data-pe-gradient-type=""
  />
</span>
<span class="pe-field">
  <span id="{uid}-colors">{ctx.t('gradientColors')}</span>
  <Select
    bind:value={state.colors}
    labelledby="{uid}-colors"
    options={[
      { value: 'background', label: ctx.t('foregroundToBackground') },
      { value: 'transparent', label: ctx.t('foregroundToTransparent') },
    ]}
  />
</span>
<label><input type="checkbox" bind:checked={state.reverse} /> {ctx.t('reverse')}</label>
<SliderField
  label={ctx.t('opacity')}
  min={1}
  max={100}
  unit="%"
  bind:value={state.opacity}
  fieldClass="pe-number"
  fieldAttrs={{ 'data-pe-opacity': '' }}
/>
