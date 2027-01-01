<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { ChevronDown, type IconNode } from 'lucide';
  import Icon from '@gladoffice/ui/svelte/Icon.svelte';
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
    command,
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
    /** The coverage id (docs/testing/coverage/pdf.json): tests select the control by it. */
    command?: string;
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
  data-command={command}
  data-tip={label}
  data-tip-detail={hint}
  class={['ribbon-button', size === 'large' && 'large', !disabled && (active ? 'active' : 'idle')]}
>
  <Icon {icon} size={size === 'large' ? 24 : 16} strokeWidth={1.75} class="ribbon-icon" /><span
    class={size === 'large' ? 'caption-wrap' : 'caption'}
  >
    {label}{#if menu}<Icon icon={ChevronDown} size={10} class="ribbon-chevron" />{/if}
  </span>
</button>

<style>
  .ribbon-button {
    display: flex;
    height: 24px;
    cursor: pointer;
    align-items: center;
    gap: 0.375rem;
    border-radius: var(--radius-md);
    border-style: solid;
    border-width: 1px;
    border-color: transparent;
    padding-inline: 0.375rem;
    font-size: 12px;
    line-height: 1.25;
    color: var(--text);
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
    -webkit-user-select: none;
    user-select: none;
  }

  .large {
    height: 66px;
    /* a word a little wider than the usual button ("Attachments") is not broken */
    width: min-content;
    min-width: 4rem;
    max-width: 4.5rem;
    flex-shrink: 0;
    flex-direction: column;
    justify-content: flex-start;
    gap: 0.25rem;
    padding-inline: 0;
    padding-top: 0.375rem;
  }

  /* The longest whole word sets the width: WebKit counts the caption's as already hyphenated. */
  .large::after {
    content: attr(data-tip);
    visibility: hidden;
    overflow: hidden;
    height: 0;
    margin-top: -0.25rem;
    font-size: 11px;
    letter-spacing: -0.025em;
  }

  /* A pressed button keeps the base border and text colour; only its background changes. */
  .active {
    background-color: var(--accent-soft);
  }

  .idle:active {
    background-color: var(--border);
  }

  @media (hover: hover) {
    .idle:hover {
      border-color: var(--border-strong);
      background-color: var(--surface);
    }

    .idle:hover:active {
      background-color: var(--border);
    }
  }

  .ribbon-button :global(.ribbon-icon) {
    flex-shrink: 0;
  }

  .ribbon-button :global(.ribbon-chevron) {
    margin-left: 0.125rem;
    display: inline-block;
    vertical-align: middle;
  }

  .caption-wrap {
    overflow: hidden;
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    width: 100%;
    text-align: center;
    font-size: 11px;
    letter-spacing: -0.025em;
    text-wrap: balance;
    overflow-wrap: break-word;
    hyphens: auto;
    white-space: normal;
  }

  .caption {
    white-space: nowrap;
  }
</style>
