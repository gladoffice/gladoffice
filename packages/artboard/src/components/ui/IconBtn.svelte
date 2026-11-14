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
  class="icon-btn {small ? 'small' : 'not-small'} {active ? 'active' : ''} {className}"
>
  {@render children()}
</button>

<style>
  .icon-btn {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    border-radius: 0.5rem;
    color: var(--color-ink-700);
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  .icon-btn:disabled {
    pointer-events: none;
  }

  @media (hover: hover) {
    .icon-btn:hover {
      background-color: var(--color-ink-100);
    }
  }

  .small {
    height: 1.75rem;
    width: 1.75rem;
  }

  .not-small {
    height: 2rem;
    width: 2rem;
  }

  .active {
    background-color: var(--color-brand-50);
    color: var(--color-brand-600);
  }

  @media (hover: hover) {
    .active:hover {
      background-color: var(--color-brand-100);
    }
  }

  .icon-btn.active {
    color: var(--color-ink-700);
  }

  @media (hover: hover) {
    .icon-btn.active:hover {
      background-color: var(--color-ink-100);
    }
  }
</style>
