<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { onMount, type Snippet } from 'svelte'
  import { wrapTab } from '@gladoffice/ui/dialog-tab'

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
  let dialog: HTMLDialogElement
  let closing = false

  // A native modal <dialog> (quality.md, Web platform): Tab stays inside, the page behind
  // is inert and Escape closes it (its keydown, else `cancel`). A control the dialog
  // focused itself keeps the focus; otherwise its first control takes it.
  onMount(() => {
    const document = dialog.ownerDocument
    const chosen = document.activeElement as HTMLElement | null
    const opener = returnFocus ?? chosen
    dialog.showModal()
    if (chosen && dialog.contains(chosen)) chosen.focus({ preventScroll: true })
    else {
      const first = dialog.querySelector<HTMLElement>(
        'input:not(:disabled), textarea:not(:disabled), select:not(:disabled), button:not(:disabled)',
      )
      ;(first ?? dialog).focus({ preventScroll: true })
    }
    return () => {
      // decided before close(): WebKit's close() of the dialog Svelte has already taken
      // off the page hands focus back to the element focused before showModal()
      const active = document.activeElement
      const restore = dialog.contains(active) || active === document.body
      closing = true
      if (dialog.open) dialog.close()
      if (restore && opener?.isConnected) opener.focus({ preventScroll: true })
    }
  })

  /** a press on the backdrop (the dialog itself, outside its box) closes it */
  function outside(event: MouseEvent): boolean {
    if (event.target !== dialog) return false
    const box = dialog.getBoundingClientRect()
    return (
      event.clientX < box.left ||
      event.clientX > box.right ||
      event.clientY < box.top ||
      event.clientY > box.bottom
    )
  }
</script>

<!-- svelte-ignore a11y_no_redundant_roles, a11y_no_noninteractive_element_interactions -->
<dialog
  class={`modal ${className}`}
  bind:this={dialog}
  role="dialog"
  aria-modal="true"
  aria-label={label}
  tabindex="-1"
  oncancel={(event) => {
    event.preventDefault()
    onClose()
  }}
  onclose={() => {
    // without user activation Chromium closes on Escape with no cancel event
    if (!closing) onClose()
  }}
  onmousedown={(event) => {
    if (outside(event)) onClose()
  }}
  onkeydown={(event) => {
    wrapTab(dialog, event)
    // the editor's own window shortcuts never see Escape or Tab while a dialog is open
    if (event.key === 'Escape' || event.key === 'Tab') event.stopPropagation()
    // Escape closes here, not only through cancel: in a search field with text Chromium
    // clears the field and fires no cancel; preventDefault keeps the browser's own cancel
    if (event.key === 'Escape' && !event.isComposing && !event.defaultPrevented) {
      event.preventDefault()
      onClose()
    }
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
