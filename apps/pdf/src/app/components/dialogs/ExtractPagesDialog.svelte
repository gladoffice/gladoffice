<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack } from 'svelte';
  import { t, watch } from '@/web-svelte/reactive';
  import { defaultScope, resolveScope, type PageScopeValue } from './form';
  import PageScopeField from './PageScopeField.svelte';
  import Button from './Button.svelte';
  import Modal from './Modal.svelte';
  import { pageActions } from '@/app/document/pageActions';
  import { useDocumentStore } from '@/app/stores/documentStore';
  let {
    onClose,
    payload,
  }: {
    onClose: () => void;
    payload?: Record<string, unknown>;
  } = $props();
  const document = watch(useDocumentStore);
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
  <div class="flex flex-col gap-3">
    <PageScopeField bind:value={scope} />
    <label class="flex items-center gap-2 text-[13px] text-slate-700">
      <input type="checkbox" bind:checked={separate} class="h-3.5 w-3.5" />
      {t('dialogs.extract.separate')}
    </label>
    <label class="flex items-center gap-2 text-[13px] text-slate-700">
      <input type="checkbox" bind:checked={remove} class="h-3.5 w-3.5" />
      {t('dialogs.extract.remove')}
    </label>
  </div>
  <div class="mt-4 flex flex-wrap justify-end gap-2">
    <Button onclick={onClose}>{t('common.cancel')}</Button>
    <Button variant="primary" disabled={!pages?.length} onclick={submit}>
      {t('dialogs.extract.submit')}
    </Button>
  </div>
</Modal>
