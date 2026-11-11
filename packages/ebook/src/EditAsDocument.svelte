<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  /** Edit as a document (docs/spec/viewers.md, E-book): the book as DOCX in a new Docs tab. */
  let {
    label,
    busyLabel,
    status = '',
    busy = false,
    onclick,
  }: {
    label: string
    busyLabel: string
    status?: string
    busy?: boolean
    onclick: () => void
  } = $props()
</script>

<button type="button" class="eb-edit" disabled={busy} {onclick}>{busy ? busyLabel : label}</button>
{#if status}<span class="eb-status" role="status">{status}</span>{/if}

<style>
  .eb-edit {
    font: inherit;
    color: inherit;
    background: transparent;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    padding: var(--space-1) var(--space-2);
    cursor: pointer;
  }
  .eb-edit:hover {
    background: var(--bg-hover);
  }
  .eb-edit:disabled {
    cursor: progress;
    opacity: 0.7;
  }
  .eb-status {
    color: var(--danger);
  }
</style>
