<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { Snippet } from 'svelte'
  import { modal, onBackdrop } from '@gladoffice/ui/modal'

  let {
    label,
    class: className = '',
    onClose,
    children,
    returnFocus,
  }: {
    label: string
    class?: string
    onClose: () => void
    children: Snippet
    returnFocus?: HTMLElement | null
  } = $props()
</script>

<!-- A native modal <dialog> (@gladoffice/ui/modal, quality.md, Web platform): Tab stays
     inside, the page behind is inert, Escape closes it and neither reaches the editor's
     shortcuts. A control the dialog focused itself keeps the focus; otherwise its first
     control takes it. A press on the backdrop closes it. Its native controls take the
     shared form look (`gladoffice-form`, docs/spec/shell.md, UI consistency). -->
<!-- svelte-ignore a11y_no_redundant_roles, a11y_no_noninteractive_element_interactions -->
<dialog
  class={`modal gladoffice-form ${className}`}
  use:modal={{ onClose: () => onClose(), returnFocus }}
  role="dialog"
  aria-modal="true"
  aria-label={label}
  tabindex="-1"
  onmousedown={(event) => {
    if (onBackdrop(event.currentTarget, event)) onClose()
  }}
>
  <h2>{label}</h2>
  {@render children()}
</dialog>

<style>
  /* the browser's dialog box, reset to the card; 12px of the window stay around it */
  .modal {
    box-sizing: border-box;
    min-width: 0;
    max-width: calc(100% - 24px);
    max-height: calc(100% - 24px);
    margin: auto;
    border: 0;
    color: inherit;
    overflow: auto;
  }

  @media (max-width: 540px) {
    .modal {
      padding: 16px;
    }

    .modal :global(.font-dialog-row),
    .modal :global(.modal-actions),
    .modal :global(.pgnum-row),
    .modal :global(.dlg-tabs) {
      flex-wrap: wrap;
    }

    .modal :global(.font-dialog-row > label) {
      flex-basis: 120px;
    }

    .modal :global(.font-check) {
      white-space: normal;
    }

    .modal :global(.table-properties-grid) {
      grid-template-columns: minmax(0, 1fr);
    }
  }
</style>
