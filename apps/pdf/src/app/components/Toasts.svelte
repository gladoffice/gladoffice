<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { uiStore } from '@/app/stores/uiStore';
  import { watch } from '@/web-svelte/reactive';

  const ui = watch(uiStore);
</script>

{#if ui.current.toasts.length}
  <div popover="manual" {@attach (element) => element.showPopover()} class="toasts">
    {#each ui.current.toasts as toast (toast.id)}
      <button
        type="button"
        onclick={() => uiStore.getState().dismissToast(toast.id)}
        class={[
          'button',
          toast.kind === 'error' ? 'error' : toast.kind === 'success' ? 'success' : 'not-success',
        ]}>{toast.message}</button
      >
    {/each}
  </div>
{/if}

<style>
  .toasts {
    pointer-events: none;
    position: fixed;
    inset: auto;
    right: 1rem;
    bottom: 2.5rem;
    z-index: 50;
    margin: 0;
    display: flex;
    height: auto;
    width: auto;
    flex-direction: column;
    gap: 0.5rem;
    overflow: visible;
    border-style: solid;
    border-width: 0;
    background-color: transparent;
    padding: 0;
    color: inherit;
  }

  .button {
    pointer-events: auto;
    max-width: 24rem;
    border-radius: var(--radius-md);
    padding-inline: 0.75rem;
    padding-block: 0.5rem;
    text-align: left;
    font-size: 13px;
    box-shadow:
      0 10px 15px -3px var(--pdf-black-10),
      0 4px 6px -4px var(--pdf-black-10);
  }

  .error {
    background-color: var(--danger);
    color: var(--pdf-on-accent);
  }

  .success {
    background-color: oklch(59.6% 0.145 163.225);
    color: var(--pdf-on-accent);
  }

  .not-success {
    background-color: var(--text);
    color: var(--surface);
  }
</style>
