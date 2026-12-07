<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { HTMLInputAttributes } from 'svelte/elements';
  import { input } from './form';
  let {
    value = $bindable(),
    class: className,
    ...rest
  }: Omit<HTMLInputAttributes, 'value' | 'type' | 'oninput'> & { value: number } = $props();
</script>

<input
  {...rest}
  type="number"
  class={[input, className]}
  value={Number.isFinite(value) ? value : ''}
  oninput={(event) => {
    const n = Number(event.currentTarget.value);
    if (Number.isFinite(n)) value = n;
  }}
/>
