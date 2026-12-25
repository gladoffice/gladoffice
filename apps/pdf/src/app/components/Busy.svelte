<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { uiStore } from '@/app/stores/uiStore';
  import { t } from '@/web-svelte/reactive';

  const ui = uiStore;
  const cls = 'busy';
  // Everything outside an open modal dialog is inert, popovers included, so over a
  // dialog the progress (and its Cancel) must be a later modal dialog itself. Without
  // one it stays a popover, which leaves focus where it is (in-place text editing).
  const overDialog = () => document.querySelector('dialog[open]') !== null;
  const keepOpen = (dialog: HTMLDialogElement) => {
    dialog.showModal();
    // Repeated Escape may close a dialog even when cancel is prevented.
    const reopen = () => {
      if (dialog.isConnected) dialog.showModal();
    };
    dialog.addEventListener('close', reopen);
    return () => dialog.removeEventListener('close', reopen);
  };
</script>

{#snippet progress()}
  <div role="status" aria-busy="true" class="status">
    <span class="busy-spinner"></span>
    <span>
      {ui.current.busy === 'textFonts' ? t('status.loadingTextFont') : t('status.working')}
      {#if ui.current.busyDetail}
        <span class="busy-detail" data-testid="busy-detail">{ui.current.busyDetail}</span>
      {/if}
      {#if ui.current.busyCancel}
        <button
          type="button"
          onclick={ui.current.busyCancel}
          class="busy-cancel"
          data-testid="busy-cancel">{t('common.cancel')}</button
        >
      {/if}
    </span>
  </div>
{/snippet}

<!-- over a typed text's quick commit it would take the click that left the text,
     unless an operation waits for that commit: then the click has arrived -->
{#if ui.current.waiting || (ui.current.busy && ui.current.busy !== 'typing')}
  {#if overDialog()}
    <dialog
      {@attach keepOpen}
      oncancel={(event) => event.preventDefault()}
      class={cls}
      aria-label={t('status.working')}
      data-testid="busy"
    >
      {@render progress()}
    </dialog>
  {:else}
    <div
      popover="manual"
      {@attach (element) => element.showPopover()}
      class={cls}
      data-testid="busy"
    >
      {@render progress()}
    </div>
  {/if}
{/if}

<style>
  .status {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    border-radius: var(--radius-lg);
    background-color: var(--surface);
    padding-inline: 1.25rem;
    padding-block: 0.75rem;
    font-size: var(--text-sm);
    line-height: calc(1.25 / 0.875);
    color: var(--text);
    box-shadow:
      0 20px 25px -5px var(--pdf-black-10),
      0 8px 10px -6px var(--pdf-black-10);
  }

  .busy-spinner {
    height: 1rem;
    width: 1rem;
    animation: spin 1s linear infinite;
    border-radius: calc(infinity * 1px);
    border-style: solid;
    border-width: 2px;
    border-color: var(--accent);
    border-top-color: transparent;
  }

  .busy-detail {
    display: block;
    font-size: 12px;
    color: var(--text-muted);
  }

  .busy-cancel {
    margin-top: 0.5rem;
    border-radius: 0.25rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--border-strong);
    padding-inline: 0.75rem;
    padding-block: 0.25rem;
    font-size: var(--text-sm);
    line-height: calc(1.25 / 0.875);
  }

  .busy {
    position: fixed;
    inset: 0;
    z-index: 60;
    margin: 0;
    display: flex;
    height: 100%;
    max-height: none;
    width: 100%;
    max-width: none;
    align-items: center;
    justify-content: center;
    overflow: visible;
    border-style: solid;
    border-width: 0;
    background-color: color-mix(in oklab, var(--surface) 40%, transparent);
    padding: 0;
    color: inherit;
  }

  .busy::backdrop {
    background-color: transparent;
  }
</style>
