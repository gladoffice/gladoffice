<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { Snippet } from 'svelte';
  let {
    children,
    onclick,
    variant = 'secondary',
    type = 'button',
    disabled,
    testId,
  }: {
    children: Snippet;
    onclick?: () => void;
    variant?: 'primary' | 'secondary' | 'danger';
    type?: 'button' | 'submit';
    disabled?: boolean;
    testId?: string;
  } = $props();
</script>

<button
  {type}
  {onclick}
  {disabled}
  data-testid={testId}
  class={[
    'max-w-full rounded-md px-3.5 py-1.5 text-[13px] font-medium break-words outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-50',
    variant === 'primary' && 'shrink-0 bg-blue-600 text-white hover:bg-blue-700',
    variant === 'secondary' && 'border border-slate-300 bg-white text-slate-800 hover:bg-slate-50',
    variant === 'danger' && 'bg-red-600 text-(--pdf-on-accent) hover:bg-red-700',
  ]}
>
  {@render children()}
</button>
