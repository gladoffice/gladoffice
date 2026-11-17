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
    command,
  }: {
    children: Snippet;
    onclick?: () => void;
    variant?: 'primary' | 'secondary' | 'danger';
    type?: 'button' | 'submit';
    disabled?: boolean;
    testId?: string;
    /** The coverage id (docs/testing/coverage/pdf.json): tests select the button by it. */
    command?: string;
  } = $props();
</script>

<button
  {type}
  {onclick}
  {disabled}
  data-testid={testId}
  data-command={command}
  class={[
    'button',
    variant === 'primary' && 'primary',
    variant === 'secondary' && 'secondary',
    variant === 'danger' && 'danger',
  ]}
>
  {@render children()}
</button>

<style>
  .button {
    max-width: 100%;
    border-radius: var(--radius-md);
    padding-inline: 0.875rem;
    padding-block: 0.375rem;
    font-size: 13px;
    font-weight: 500;
    overflow-wrap: break-word;
    outline-style: none;
  }

  .button:focus-visible {
    box-shadow: 0 0 0 2px var(--accent);
  }

  .primary {
    flex-shrink: 0;
    background-color: var(--accent);
    color: var(--surface);
  }

  @media (hover: hover) {
    .primary:hover {
      background-color: var(--accent-dark);
    }
  }

  .secondary {
    border-style: solid;
    border-width: 1px;
    border-color: var(--border-strong);
    background-color: var(--surface);
    color: var(--text);
  }

  @media (hover: hover) {
    .secondary:hover {
      background-color: var(--surface-subtle);
    }
  }

  .danger {
    background-color: var(--danger);
    color: var(--pdf-on-accent);
  }
</style>
