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
    variant === 'primary' && 'primary gladoffice-dialog-primary',
    variant === 'secondary' && 'secondary',
    variant === 'danger' && 'danger',
  ]}
>
  {@render children()}
</button>

<style>
  /* In a footer (gladoffice-dialog-actions) the shared dialog frame draws the button; in the
     dialog's body it keeps this look, the same values. */
  .button {
    max-width: 100%;
    overflow-wrap: break-word;
  }

  :global(:not(.gladoffice-dialog-actions)) > .button {
    border-radius: var(--radius-md);
    padding-inline: 0.875rem;
    padding-block: 0.375rem;
    font-size: 13px;
    font-weight: 500;
  }

  :global(:not(.gladoffice-dialog-actions)) > .primary {
    flex-shrink: 0;
    background-color: var(--accent);
    color: var(--surface);
  }

  @media (hover: hover) {
    :global(:not(.gladoffice-dialog-actions)) > .primary:hover {
      background-color: var(--accent-dark);
    }
  }

  :global(:not(.gladoffice-dialog-actions)) > .secondary {
    border-style: solid;
    border-width: 1px;
    border-color: var(--border-strong);
    background-color: var(--surface);
    color: var(--text);
  }

  @media (hover: hover) {
    :global(:not(.gladoffice-dialog-actions)) > .secondary:hover {
      background-color: var(--surface-subtle);
    }
  }

  /* a destructive primary keeps the danger colour */
  .danger {
    border-color: var(--danger);
    background-color: var(--danger);
    color: var(--pdf-on-accent);
  }
</style>
