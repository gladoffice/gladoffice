<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { useUiStore } from '@/app/stores/uiStore';
  import { watch } from '@/web-svelte/reactive';

  const ui = watch(useUiStore);
</script>

{#if ui.current.toasts.length}
  <div
    popover="manual"
    {@attach (element) => element.showPopover()}
    class="pointer-events-none fixed inset-auto bottom-10 right-4 z-50 m-0 flex h-auto w-auto flex-col gap-2 overflow-visible border-0 bg-transparent p-0 text-inherit"
  >
    {#each ui.current.toasts as toast (toast.id)}
      <button
        type="button"
        onclick={() => useUiStore.getState().dismissToast(toast.id)}
        class={[
          'pointer-events-auto max-w-sm rounded-md px-3 py-2 text-left text-[13px] shadow-lg',
          toast.kind === 'error'
            ? 'bg-red-600 text-(--pdf-on-accent)'
            : toast.kind === 'success'
              ? 'bg-emerald-600 text-(--pdf-on-accent)'
              : 'bg-slate-800 text-white',
        ]}>{toast.message}</button
      >
    {/each}
  </div>
{/if}
