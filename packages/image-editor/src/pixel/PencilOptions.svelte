<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The Pencil's options (docs/spec/image-editor.md, Pixel art): Size in whole pixels. -->
<script lang="ts">
  import SliderField from '@gladoffice/ui/svelte/SliderField.svelte'
  import type { ToolOptionsProps } from '../tools/context'
  import type { PencilHandler } from './pencil.svelte'

  let { ctx, handler }: ToolOptionsProps = $props()
  const state = $derived((handler as PencilHandler).state)
</script>

<SliderField
  label={ctx.t('size')}
  min={1}
  max={64}
  step={1}
  unit="px"
  bind:value={state.size}
  fieldClass="pe-number"
  fieldAttrs={{ 'data-pe-pencil-size': '' }}
/>
