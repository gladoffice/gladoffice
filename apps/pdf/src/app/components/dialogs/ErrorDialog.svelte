<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t, watch } from '@/web-svelte/reactive';
  import { useUiStore } from '@/app/stores/uiStore';
  import Button from './Button.svelte';
  import Modal from './Modal.svelte';
  const ui = watch(useUiStore);
  const error = $derived(ui.current.errorDialog);
  const clear = () => useUiStore.getState().clearError();
</script>

{#if error}
  <Modal onClose={clear} title={error.title} testId="error-dialog">
    <p class="text-[13px] text-slate-700">{error.message}</p>
    <div class="mt-4 flex flex-wrap justify-end gap-2">
      <Button variant="primary" onclick={clear}>{t('common.ok')}</Button>
    </div>
  </Modal>
{/if}
