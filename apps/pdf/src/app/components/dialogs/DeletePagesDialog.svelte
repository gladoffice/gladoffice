<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { whileMounted } from '@gladoffice/ui/while-mounted';
  import { t } from '@/web-svelte/reactive';
  import { defaultScope, resolveScope } from './form';
  import PageScopeField from './PageScopeField.svelte';
  import Button from './Button.svelte';
  import Modal from './Modal.svelte';
  import { documentStore } from '@/app/stores/documentStore';
  import { pageActions } from '@/app/document/pageActions';
  let { onClose }: { onClose: () => void } = $props();
  const done = whileMounted(() => onClose());
  const document = documentStore;
  const pageCount = $derived(document.current.pages.length);
  let scope = $state(defaultScope());
  const pages = $derived(resolveScope(scope));
  const invalid = $derived(!pages || pages.length === 0 || pages.length >= pageCount);
</script>

<Modal title={t('dialogs.delete.title')} testId="delete-dialog" {onClose}>
  <PageScopeField bind:value={scope} />
  {#if pages && pages.length >= pageCount}
    <p class="warning">{t('dialogs.delete.keepOne')}</p>
  {/if}
  <div class="gladoffice-dialog-actions">
    <Button onclick={onClose}>{t('common.cancel')}</Button>
    <Button
      variant="danger"
      disabled={invalid}
      testId="delete-submit"
      onclick={() => {
        if (pages) void pageActions.delete(pages).then((deleted) => deleted && done());
      }}
    >
      {t('dialogs.delete.submit', { count: pages?.length ?? 0 })}
    </Button>
  </div>
</Modal>

<style>
  .warning {
    margin-top: 0.5rem;
    font-size: 12px;
    color: var(--danger);
  }
</style>
