<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Paint bucket: Tolerance, Contiguous, Opacity, All layers. -->
<script lang="ts">
  import '../../late/words'
  import SliderField from '@gladoffice/ui/svelte/SliderField.svelte'
  import type { BucketHandler } from '../bucket.svelte'
  import type { ToolOptionsProps } from '../context'
  import { lateText } from '../../late/strings.svelte'

  let { ctx, handler }: ToolOptionsProps = $props()
  const state = $derived((handler as BucketHandler).state)
</script>

<SliderField
  label={ctx.t('tolerance')}
  min={0}
  max={100}
  unit="%"
  bind:value={state.tolerance}
  fieldClass="pe-number"
  fieldAttrs={{ 'data-pe-tolerance': '' }}
/>
<label><input type="checkbox" bind:checked={state.contiguous} /> {ctx.t('contiguous')}</label>
<SliderField
  label={ctx.t('opacity')}
  min={1}
  max={100}
  unit="%"
  bind:value={state.opacity}
  fieldClass="pe-number"
  fieldAttrs={{ 'data-pe-opacity': '' }}
/>
<label><input type="checkbox" bind:checked={state.allLayers} /> {ctx.t('allLayers')}</label>
<label
  ><input type="checkbox" bind:checked={state.antiAlias} data-pe-bucket-antialias />
  {lateText(ctx.lang ?? 'en', 'antiAlias')}</label
>
