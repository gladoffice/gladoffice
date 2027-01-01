<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md. -->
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
    /** the paragraph's, for an arrow about the document (shell.md, Right to left) */
    dir?: 'ltr' | 'rtl'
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
  class="icon-btn {className}"
  class:small
  class:active
>
  {@render children()}
</button>

<style>
  .icon-btn {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    height: 2rem;
    width: 2rem;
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

  .small {
    height: 1.75rem;
    width: 1.75rem;
  }

  /* the tint shows at rest; the text stays ink and hover keeps the plain hover */
  .active {
    background-color: var(--color-brand-50);
  }

  @media (hover: hover) {
    .icon-btn:hover {
      background-color: var(--color-ink-100);
    }
  }
</style>
