<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { uiStore } from '@/app/stores/uiStore';
  import { t, watch } from '@/web-svelte/reactive';

  const ui = watch(uiStore);
  const cls =
    'fixed inset-0 z-[60] m-0 flex h-full max-h-none w-full max-w-none items-center justify-center overflow-visible border-0 bg-white/40 p-0 text-inherit backdrop:bg-transparent';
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
  <div
    role="status"
    aria-busy="true"
    class="flex items-center gap-3 rounded-lg bg-white px-5 py-3 text-sm text-slate-700 shadow-xl"
  >
    <span class="h-4 w-4 animate-spin rounded-full border-2 border-blue-600 border-t-transparent"
    ></span>
    <span>
      {ui.current.busy === 'textFonts' ? t('status.loadingTextFont') : t('status.working')}
      {#if ui.current.busyDetail}
        <span class="block text-[12px] text-slate-500" data-testid="busy-detail"
          >{ui.current.busyDetail}</span
        >
      {/if}
      {#if ui.current.busyCancel}
        <button
          type="button"
          onclick={ui.current.busyCancel}
          class="mt-2 rounded border border-slate-300 px-3 py-1 text-sm"
          data-testid="busy-cancel">{t('common.cancel')}</button
        >
      {/if}
    </span>
  </div>
{/snippet}

{#if ui.current.busy}
  {#if overDialog()}
    <dialog
      {@attach keepOpen}
      oncancel={(event) => event.preventDefault()}
      class={cls}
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
