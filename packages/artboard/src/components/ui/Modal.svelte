<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (same author as GladOffice); see NOTICE. Modified by GladOffice. -->
<script lang="ts">
  import type { Snippet } from 'svelte'
  import { wrapTab } from '@gladoffice/ui/dialog-tab'
  import { t } from '../../i18n'

  let {
    open,
    onClose,
    title,
    width = 460,
    children,
    footer,
  }: {
    open: boolean
    onClose: () => void
    title: string
    width?: number
    children: Snippet
    /** the action buttons: with them the title row and the actions stay put and only the
     * content between them scrolls (the shell dialogs' `.shell-dialog-body`) */
    footer?: Snippet
  } = $props()

  const headingId = $props.id()
  let dialog = $state<HTMLDialogElement>()

  // A named modal <dialog> in the top layer: Tab stays inside it (wrapping by hand at its
  // edges, which the browser does not do in the editor's frame) and the page behind is
  // inert. It takes focus on open (its first control, not the close button) and hands it
  // back to whatever had it on close. Escape arrives as the dialog's `cancel` event.
  $effect(() => {
    const node = dialog
    if (!open || !node) return
    const opener = document.activeElement as HTMLElement | null
    if (!node.open) node.showModal()
    const first = node.querySelector<HTMLElement>(
      'input, select, textarea, button:not([data-close]), [tabindex]:not([tabindex="-1"])',
    )
    ;(first ?? node).focus({ preventScroll: true })
    return () => {
      if (node.open) node.close()
      if (opener?.isConnected) opener.focus({ preventScroll: true })
    }
  })

  /** a press on the backdrop (the dialog itself, outside its box) closes it */
  function outside(event: PointerEvent): boolean {
    if (event.target !== dialog || !dialog) return false
    const box = dialog.getBoundingClientRect()
    return (
      event.clientX < box.left ||
      event.clientX > box.right ||
      event.clientY < box.top ||
      event.clientY > box.bottom
    )
  }
</script>

{#if open}
  <dialog
    bind:this={dialog}
    aria-modal="true"
    aria-labelledby={headingId}
    tabindex="-1"
    class="artboard-modal artboard-pop {footer ? 'modal-fixed' : 'modal-plain artboard-scroll'}"
    style:width="{width}px"
    oncancel={(event) => {
      event.preventDefault()
      onClose()
    }}
    onkeydown={(event) => wrapTab(event.currentTarget, event)}
    onpointerdown={(event) => {
      if (outside(event)) onClose()
    }}
  >
    <div class="modal-heading">
      <h2 id={headingId} class="modal-title">{title}</h2>
      <button type="button" data-close onclick={onClose} class="close" aria-label={t('Close')}>
        ✕
      </button>
    </div>
    {#if footer}
      <div class="modal-body artboard-scroll">{@render children()}</div>
      <div class="modal-footer">{@render footer()}</div>
    {:else}
      {@render children()}
    {/if}
  </dialog>
{/if}

<style>
  .modal-plain {
    max-height: 85vh;
    overflow: auto;
    padding: 1.25rem;
  }

  .modal-heading {
    margin-bottom: 1rem;
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .modal-title {
    font-size: 1rem;
    line-height: 1.5;
    font-weight: 700;
    color: var(--color-ink-900);
  }

  .close {
    display: flex;
    height: 1.75rem;
    width: 1.75rem;
    align-items: center;
    justify-content: center;
    border-radius: 0.5rem;
    color: var(--color-ink-400);
  }

  @media (hover: hover) {
    .close:hover {
      color: var(--color-ink-700);
      background-color: var(--color-ink-100);
    }
  }

  /* the browser's dialog box, reset to the panel the editor draws; the old 16px margin of
     the scrim around it stays as the room to the window's edge */
  .artboard-modal {
    border-radius: 1rem;
    background-color: var(--color-surface);
    box-shadow: 0 25px 50px -12px var(--ab-black-25);
    outline-style: none;
    max-width: calc(100vw - 32px);
    margin: auto;
    border: 0;
    color: inherit;
  }
  .artboard-modal::backdrop {
    background-color: color-mix(in oklab, var(--color-scrim) 40%, transparent);
  }
  .modal-fixed {
    --modal-pad: 20px;
    display: flex;
    flex-direction: column;
    max-height: calc(100dvh - 32px);
    overflow: hidden;
    padding: var(--modal-pad) 0 0;
  }
  .modal-fixed .modal-heading {
    flex: none;
    padding-inline: var(--modal-pad);
  }
  .modal-body {
    flex: 1 1 auto;
    min-height: 0;
    overflow-y: auto;
    padding: 0 var(--modal-pad);
  }
  .modal-footer {
    flex: none;
    padding: 12px var(--modal-pad) var(--modal-pad);
  }
  /* short windows: less room around the content */
  @media (max-height: 760px) {
    .modal-fixed {
      --modal-pad: 16px;
    }
    .modal-fixed .modal-heading {
      margin-bottom: 10px;
    }
    .modal-footer {
      padding-top: 8px;
    }
  }
</style>
