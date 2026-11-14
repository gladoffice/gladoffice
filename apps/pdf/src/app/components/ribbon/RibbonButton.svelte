<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { ChevronDown, type IconNode } from 'lucide';
  import Icon from '@/web-svelte/Icon.svelte';
  let {
    icon,
    label,
    onclick,
    active,
    disabled,
    size = 'large',
    hint,
    menu,
    testId,
    expanded,
    popoverTarget,
    onkeydown,
  }: {
    icon: IconNode;
    label: string;
    onclick?: (event: MouseEvent) => void;
    active?: boolean;
    disabled?: boolean;
    size?: 'large' | 'small';
    hint?: string;
    menu?: boolean;
    testId?: string;
    expanded?: boolean;
    popoverTarget?: string;
    onkeydown?: (event: KeyboardEvent) => void;
  } = $props();
</script>

<button
  type="button"
  {onclick}
  {onkeydown}
  {disabled}
  aria-pressed={active}
  popovertarget={popoverTarget}
  aria-haspopup={menu ? 'menu' : undefined}
  aria-expanded={expanded}
  data-testid={testId}
  data-tip={label}
  data-tip-detail={hint}
  class={[
    'group ribbon-button',
    '',
    size === 'large' ? 'large' : 'not-large',
    disabled ? 'disabled' : 'not-disabled',
    !disabled && (active ? 'active' : 'not-active'),
  ]}
>
  <Icon {icon} size={size === 'large' ? 24 : 16} strokeWidth={1.75} class="shrink-0" /><span
    class={size === 'large' ? 'text-large' : 'text-not-large'}
  >
    {label}{#if menu}<Icon
        icon={ChevronDown}
        size={10}
        class="ml-0.5 inline-block align-middle"
      />{/if}
  </span>
</button>

<style>
  .ribbon-button {
    display: flex;
    align-items: center;
    border-radius: var(--radius-md);
    border-style: solid;
    border-width: 1px;
    border-color: transparent;
    font-size: 12px;
    line-height: 1.25;
    color: var(--text);
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
    outline-style: none;
    -webkit-user-select: none;
    user-select: none;
  }

  .ribbon-button:focus-visible {
    box-shadow: 0 0 0 2px var(--accent);
  }

  .large {
    height: 66px;
    width: 4rem;
    flex-shrink: 0;
    flex-direction: column;
    justify-content: flex-start;
    gap: 0.25rem;
    padding-inline: 0;
    padding-top: 0.375rem;
  }

  .not-large {
    height: 24px;
    gap: 0.375rem;
    padding-inline: 0.375rem;
  }

  .disabled {
    cursor: default;
  }

  .not-disabled {
    cursor: pointer;
  }

  .active {
    border-color: var(--accent);
    background-color: var(--accent-soft);
    color: var(--accent-dark);
  }

  .not-active:active {
    background-color: var(--border);
  }

  @media (hover: hover) {
    .not-active:hover {
      border-color: var(--border-strong);
      background-color: var(--surface);
    }

    .not-active:hover:active {
      background-color: var(--border);
    }
  }

  .text-large {
    overflow: hidden;
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    width: 100%;
    text-align: center;
    font-size: 11px;
    letter-spacing: -0.025em;
    text-wrap: balance;
    overflow-wrap: break-word;
    hyphens: auto;
    white-space: normal;
  }

  .text-not-large {
    white-space: nowrap;
  }

  .ribbon-button.active {
    border-color: transparent;
    color: var(--text);
  }
</style>
