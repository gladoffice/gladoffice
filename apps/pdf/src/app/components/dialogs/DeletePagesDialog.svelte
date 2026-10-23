<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t, watch } from '@/web-svelte/reactive';
  import { defaultScope, resolveScope } from './form';
  import PageScopeField from './PageScopeField.svelte';
  import Button from './Button.svelte';
  import Modal from './Modal.svelte';
  import { useDocumentStore } from '@/app/stores/documentStore';
  import { pageActions } from '@/app/document/pageActions';
  let { onClose }: { onClose: () => void } = $props();
  const document = watch(useDocumentStore);
  const pageCount = $derived(document.current.pages.length);
  let scope = $state(defaultScope());
  const pages = $derived(resolveScope(scope));
  const invalid = $derived(!pages || pages.length === 0 || pages.length >= pageCount);
</script>

<Modal title={t('dialogs.delete.title')} testId="delete-dialog" {onClose}>
  <PageScopeField bind:value={scope} />
  {#if pages && pages.length >= pageCount}
    <p class="mt-2 text-[12px] text-red-600">{t('dialogs.delete.keepOne')}</p>
  {/if}
  <div class="mt-4 flex flex-wrap justify-end gap-2">
    <Button onclick={onClose}>{t('common.cancel')}</Button>
    <Button
      variant="danger"
      disabled={invalid}
      testId="delete-submit"
      onclick={() => {
        if (pages) void pageActions.delete(pages).then(onClose);
      }}
    >
      {t('dialogs.delete.submit', { count: pages?.length ?? 0 })}
    </Button>
  </div>
</Modal>
