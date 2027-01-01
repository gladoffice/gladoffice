<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { Check } from 'lucide'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import type { HTMLInputAttributes } from 'svelte/elements'

  /** A checkbox with its words. */
  const {
    checked,
    label,
    change,
    ...rest
  }: {
    checked: boolean
    label: string
    change: (on: boolean) => void
  } & HTMLInputAttributes = $props()
</script>

<label class="choice">
  <input
    {...rest}
    type="checkbox"
    class="sr-only"
    {checked}
    onchange={(e) => change(e.currentTarget.checked)}
  />
  <span aria-hidden="true" class="artboard-checkbox" class:on={checked}>
    <Icon icon={Check} size={12} strokeWidth={3} />
  </span>
  {label}
</label>

<style>
  .choice {
    display: flex;
    cursor: pointer;
    align-items: center;
    gap: 0.5rem;
  }

  .sr-only:focus-visible + .artboard-checkbox {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
</style>
