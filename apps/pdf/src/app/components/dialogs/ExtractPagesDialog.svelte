<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack } from 'svelte';
  import { t, watch } from '@/web-svelte/reactive';
  import { defaultScope, resolveScope, type PageScopeValue } from './form';
  import PageScopeField from './PageScopeField.svelte';
  import Button from './Button.svelte';
  import Modal from './Modal.svelte';
  import { pageActions } from '@/app/document/pageActions';
  import { documentStore } from '@/app/stores/documentStore';
  let {
    onClose,
    payload,
  }: {
    onClose: () => void;
    payload?: Record<string, unknown>;
  } = $props();
  const document = watch(documentStore);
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
    const ok = await pageActions.extract(selected, separate);
    if (ok && removeAfter && selected.length < count) await pageActions.delete(selected);
    onClose();
  };
</script>

<Modal title={t('dialogs.extract.title')} testId="extract-dialog" {onClose}>
  <div class="column">
    <PageScopeField bind:value={scope} />
    <label class="label">
      <input type="checkbox" bind:checked={separate} class="checkbox-input" />
      {t('dialogs.extract.separate')}
    </label>
    <label class="label">
      <input type="checkbox" bind:checked={remove} class="checkbox-input" />
      {t('dialogs.extract.remove')}
    </label>
  </div>
  <div class="row">
    <Button onclick={onClose}>{t('common.cancel')}</Button>
    <Button variant="primary" disabled={!pages?.length} onclick={submit}>
      {t('dialogs.extract.submit')}
    </Button>
  </div>
</Modal>

<style>
  .column {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  .label {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 13px;
    color: var(--text);
  }

  .checkbox-input {
    height: 0.875rem;
    width: 0.875rem;
  }

  .row {
    margin-top: 1rem;
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 0.5rem;
  }
</style>
