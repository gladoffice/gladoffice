<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import type { Snippet } from 'svelte'

  let {
    label,
    title = label,
    active = false,
    small = false,
    disabled = false,
    onclick,
    class: className = '',
    children,
    ...hooks
  }: {
    label: string
    /** the tooltip, when it says more than the name (a shortcut) */
    title?: string
    active?: boolean
    /** 28 px instead of 32 px: the File row's button height (docs/spec/shell.md) */
    small?: boolean
    disabled?: boolean
    onclick?: (e: MouseEvent) => void
    class?: string
    children: Snippet
    /** `data-*` hooks for tests and the menus that open a toolbar popover */
    [hook: `data-${string}`]: string | boolean | undefined
  } = $props()
</script>

<button
  type="button"
  {title}
  aria-label={label}
  {disabled}
  {onclick}
  {...hooks}
  class="flex {small
    ? 'h-7 w-7'
    : 'h-8 w-8'} shrink-0 items-center justify-center rounded-lg text-ink-700 transition-colors hover:bg-ink-100 disabled:pointer-events-none disabled:opacity-35 {active
    ? 'bg-brand-50 text-brand-600 hover:bg-brand-100'
    : ''} {className}"
>
  {@render children()}
</button>
