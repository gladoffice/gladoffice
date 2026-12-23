<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md. Modified by GladOffice. -->
<script lang="ts">
  import type { Snippet } from 'svelte'
  import { modal, onBackdrop } from '@gladoffice/ui/modal'
  import { t } from '../../i18n'

  let {
    open,
    onClose,
    title,
    width = 460,
    large = false,
    children,
    footer,
  }: {
    open: boolean
    onClose: () => void
    title: string
    width?: number
    /** the gallery frame's size (docs/spec/gallery-frame.md, The frame) in place of `width`;
     * its rule lives in the lazy dialog that asks for it (ResizeDialog), not in this
     * first-open CSS */
    large?: boolean
    children: Snippet
    /** the action buttons: with them the title row and the actions stay put and only the
     * content between them scrolls (the shell dialogs' `.shell-dialog-body`) */
    footer?: Snippet
  } = $props()

  const headingId = $props.id()

  // A named modal <dialog> in the top layer (@gladoffice/ui/modal): Tab stays inside it, the
  // page behind is inert, Escape closes it, it takes focus on open (its first control, not
  // the close button) and hands it back to whatever had it on close.
</script>

{#if open}
  <dialog
    use:modal={onClose}
    aria-modal="true"
    aria-labelledby={headingId}
    tabindex="-1"
    class="artboard-modal gladoffice-dialog artboard-pop {footer
      ? 'modal-fixed'
      : 'modal-plain artboard-scroll'}"
    class:modal-large={large}
    style:width={large ? undefined : `${width}px`}
    onpointerdown={(event) => {
      if (onBackdrop(event.currentTarget, event)) onClose()
    }}
  >
    <div class="gladoffice-dialog-header">
      <h2 id={headingId} class="gladoffice-dialog-title">{title}</h2>
      <button
        type="button"
        data-close
        onclick={onClose}
        class="gladoffice-dialog-close"
        aria-label={t('Close')}
      ></button>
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
  /* The one dialog frame (docs/spec/shell.md, UI consistency): the values of
     packages/ui/src/dialog-frame.css, which the island does not load (its first-open CSS has
     a byte budget); Modal-frame.test.ts keeps them equal. A dialog's actions row is
     `gladoffice-dialog-actions`, the primary last with `gladoffice-dialog-primary`. */
  .artboard-modal {
    box-sizing: border-box;
    max-width: calc(100vw - 32px);
    margin: auto;
    padding: 20px;
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    background: var(--surface);
    color: var(--text);
    box-shadow: var(--shadow-modal-strong);
    outline: 0;
  }
  .artboard-modal::backdrop {
    background: var(--color-bg-overlay);
  }
  .modal-plain {
    max-height: 85vh;
    overflow: auto;
  }
  .gladoffice-dialog-header {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 0 0 16px;
  }
  .gladoffice-dialog-title {
    flex: 1;
    min-width: 0;
    font-size: var(--text-lg);
    font-weight: 600;
    line-height: 1.3;
  }
  .gladoffice-dialog-close {
    position: relative;
    flex: none;
    width: 28px;
    height: 28px;
    margin-block: -4px;
    margin-inline-end: -6px;
    border-radius: var(--radius-md);
    color: var(--text-secondary);
  }
  .gladoffice-dialog-close::before,
  .gladoffice-dialog-close::after {
    content: '';
    position: absolute;
    top: 50%;
    left: 50%;
    width: 16px;
    height: 1.5px;
    border-radius: 1px;
    background: currentColor;
    transform: translate(-50%, -50%) rotate(45deg);
  }
  .gladoffice-dialog-close::after {
    transform: translate(-50%, -50%) rotate(-45deg);
  }
  @media (forced-colors: active) {
    .gladoffice-dialog-close::before,
    .gladoffice-dialog-close::after {
      background: ButtonText;
    }
  }
  .gladoffice-dialog-close:hover {
    background: var(--hover);
    color: var(--text);
  }
  .artboard-modal :global(.gladoffice-dialog-actions) {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 8px;
    margin: 20px 0 0;
  }
  .artboard-modal :global(.gladoffice-dialog-actions button) {
    min-height: 32px;
    padding: 0 16px;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-md);
    background: var(--surface);
    color: var(--text);
    font-size: var(--text-md);
    font-weight: 500;
  }
  .artboard-modal :global(.gladoffice-dialog-actions button:hover:not(:disabled)) {
    background: var(--hover);
  }
  .artboard-modal :global(.gladoffice-dialog-actions .gladoffice-dialog-primary) {
    border-color: var(--accent);
    background: var(--accent);
    color: var(--on-accent, var(--surface));
    font-weight: 600;
  }
  .artboard-modal
    :global(.gladoffice-dialog-actions .gladoffice-dialog-primary:hover:not(:disabled)) {
    border-color: var(--accent-dark, var(--accent));
    background: var(--accent-dark, var(--accent));
  }
  /* with a footer, only the content between the title bar and the actions scrolls */
  .modal-fixed {
    display: flex;
    flex-direction: column;
    max-height: calc(100dvh - 32px);
    overflow: hidden;
    padding: 20px 0 0;
  }
  .modal-fixed .gladoffice-dialog-header {
    flex: none;
    padding-inline: 20px;
  }
  .modal-body {
    flex: 1 1 auto;
    min-height: 0;
    overflow-y: auto;
    padding: 0 20px;
  }
  .modal-footer {
    flex: none;
    padding: 0 20px 20px;
  }
</style>
