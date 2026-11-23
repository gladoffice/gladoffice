<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The shared slider field (@gladoffice/ui/svelte/SliderField.svelte) for the parts of the
     editor's first open (the options bar's brush row, the brush size, the Layers header): it
     loads right after the first paint, so the first open does not carry it
     (docs/spec/image-editor.md, Budgets). Its props pass through. -->
<script lang="ts" module>
  import { lazyPart } from '@gladoffice/ui/svelte/lazy-part'

  const part = lazyPart(() => import('@gladoffice/ui/svelte/SliderField.svelte'))
</script>

<script lang="ts">
  import type { ComponentProps } from 'svelte'
  import type SliderField from '@gladoffice/ui/svelte/SliderField.svelte'

  let { value = $bindable(0), ...rest }: ComponentProps<typeof SliderField> = $props()
  const Field = $derived(part.need())
</script>

{#if Field}<Field bind:value {...rest} />{/if}
