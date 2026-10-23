<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { useUiStore } from '@/app/stores/uiStore';
  import { t, watch } from '@/web-svelte/reactive';

  const ui = watch(useUiStore);
</script>

{#if ui.current.busy}
  <div
    popover="manual"
    {@attach (element) => element.showPopover()}
    class="fixed inset-0 z-[60] m-0 flex h-full w-full items-center justify-center overflow-visible border-0 bg-white/40 p-0 text-inherit"
    data-testid="busy"
  >
    <div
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
  </div>
{/if}
