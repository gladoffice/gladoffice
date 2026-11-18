<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  /**
   * Edit as a document (docs/spec/viewers.md, E-book): the book as DOCX in a new Docs tab;
   * a menu button of the SVG family's row (shell.md, Editor families).
   */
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

<button type="button" class="gladoffice-menubar-button" disabled={busy} aria-busy={busy} {onclick}
  >{busy ? busyLabel : label}</button
>
{#if status}<span class="eb-status" role="status">{status}</span>{/if}

<style>
  .eb-status {
    color: var(--danger);
  }
</style>
