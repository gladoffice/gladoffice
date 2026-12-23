<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The magnetic lasso's options: Width, Contrast and Frequency (docs/spec/image-editor.md). -->
<script lang="ts">
  import '../../late/words'
  import SliderField from '@gladoffice/ui/svelte/SliderField.svelte'
  import type { ToolOptionsProps } from '../context'
  import type { MagneticHandler } from '../magnetic'

  let { ctx, handler }: ToolOptionsProps = $props()
  const o = $derived((handler as MagneticHandler).state)
</script>

<SliderField
  label={ctx.t('width')}
  min={1}
  max={40}
  bind:value={o.width}
  fieldClass="pe-number"
  fieldAttrs={{ 'data-pe-magnetic-width': '' }}
/>
<SliderField
  label={ctx.t('contrast')}
  min={1}
  max={100}
  unit="%"
  bind:value={o.contrast}
  fieldClass="pe-number"
  fieldAttrs={{ 'data-pe-magnetic-contrast': '' }}
/>
<SliderField
  label={ctx.t('frequency')}
  min={0}
  max={100}
  bind:value={o.frequency}
  fieldClass="pe-number"
  fieldAttrs={{ 'data-pe-magnetic-frequency': '' }}
/>
<span class="pe-hint">{ctx.t('magneticHint')}</span>
