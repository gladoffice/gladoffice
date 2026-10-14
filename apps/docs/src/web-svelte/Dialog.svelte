<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { onMount, type Snippet } from 'svelte'
  import { focusOutsideModal, trapTab } from '../renderer/modal-behavior'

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
  let backdrop: HTMLDivElement
  let dialog: HTMLDivElement

  function keydown(event: KeyboardEvent) {
    if (event.isComposing) return
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      onClose()
    } else if (event.key === 'Tab') {
      trapTab(dialog, event)
      event.stopPropagation()
    }
  }

  onMount(() => {
    const document = dialog.ownerDocument
    const window = document.defaultView!
    const opener = returnFocus ?? (document.activeElement as HTMLElement | null)
    if (!dialog.contains(document.activeElement)) {
      const first = dialog.querySelector<HTMLElement>(
        'input:not(:disabled), textarea:not(:disabled), select:not(:disabled), button:not(:disabled)',
      )
      ;(first ?? dialog).focus({ preventScroll: true })
    }
    const outsideEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented && focusOutsideModal(backdrop))
        keydown(event)
    }
    window.addEventListener('keydown', outsideEscape)
    return () => {
      window.removeEventListener('keydown', outsideEscape)
      if (
        opener?.isConnected &&
        (backdrop.contains(document.activeElement) || document.activeElement === document.body)
      ) {
        opener.focus({ preventScroll: true })
      }
    }
  })
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="modal-backdrop"
  bind:this={backdrop}
  onmousedown={(event) => {
    if (event.target === backdrop) onClose()
  }}
>
  <div
    class={`modal ${className}`}
    bind:this={dialog}
    role="dialog"
    aria-modal="true"
    aria-label={label}
    tabindex="-1"
    onkeydown={keydown}
  >
    <h2>{label}</h2>
    {@render children()}
  </div>
</div>

<style>
  .modal-backdrop {
    box-sizing: border-box;
    padding: 12px;
    z-index: 200;
  }

  .modal {
    box-sizing: border-box;
    min-width: 0;
    max-width: 100%;
    max-height: 100%;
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
