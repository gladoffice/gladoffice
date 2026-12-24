<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { whileMounted } from '@gladoffice/ui/while-mounted';
  import { untrack } from 'svelte';
  import { t } from '@/web-svelte/reactive';
  import { defaultScope, resolveScope, type PageScopeValue } from './form';
  import PageScopeField from './PageScopeField.svelte';
  import Button from './Button.svelte';
  import Modal from './Modal.svelte';
  import { pageActions } from '@/app/document/pageActions';
  import { documentAllows, documentStore } from '@/app/stores/documentStore';
  let {
    onClose,
    payload,
  }: {
    onClose: () => void;
    payload?: Record<string, unknown>;
  } = $props();
  const done = whileMounted(() => onClose());
  const document = documentStore;
  const pageCount = $derived(document.current.pages.length);
  const preset = untrack(() => payload?.pages as number[] | undefined);
  let scope: PageScopeValue = $state(
    preset ? { scope: 'range', range: preset.map((p) => p + 1).join(',') } : defaultScope(),
  );
  let separate = $state(false);
  let remove = $state(false);
  const pages = $derived(resolveScope(scope));
  const submit = async () => {
    const selected = pages,
      removeAfter = remove,
      count = pageCount;
    if (!selected?.length) return;
    if (!(await pageActions.extract(selected, separate))) return;
    if (removeAfter && selected.length < count) await pageActions.delete(selected);
    done();
  };
</script>

<Modal title={t('dialogs.extract.title')} testId="extract-dialog" {onClose}>
  <div class="pdf-fields">
    <PageScopeField bind:value={scope} />
    <label class="option">
      <input type="checkbox" bind:checked={separate} class="checkbox" />
      {t('dialogs.extract.separate')}
    </label>
    <label class="option">
      <input
        type="checkbox"
        bind:checked={remove}
        disabled={!documentAllows('assemble')}
        class="checkbox"
      />
      {t('dialogs.extract.remove')}
    </label>
  </div>
  <div class="gladoffice-dialog-actions">
    <Button onclick={onClose}>{t('common.cancel')}</Button>
    <Button variant="primary" disabled={!pages?.length} onclick={submit}>
      {t('dialogs.extract.submit')}
    </Button>
  </div>
</Modal>

<style>
  .option {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 13px;
    color: var(--text);
  }

  .checkbox {
    height: 0.875rem;
    width: 0.875rem;
  }
</style>
