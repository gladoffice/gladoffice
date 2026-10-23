<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t, watch } from '@/web-svelte/reactive';
  import Button from './Button.svelte';
  import Modal from './Modal.svelte';
  import { COMPRESS_PRESETS as PRESETS, compressPdf } from '@/app/document/compress-action';
  import { useDocumentStore } from '@/app/stores/documentStore';
  import { useUiStore } from '@/app/stores/uiStore';
  let { onClose }: { onClose: () => void } = $props();
  function fmtSize(n: number): string {
    return n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(2)} MB` : `${Math.round(n / 1024)} KB`;
  }
  const document = watch(useDocumentStore);
  const size = $derived(document.current.file?.bytes.length ?? 0);
  let preset: keyof typeof PRESETS = $state('medium');
  let removeMeta = $state(false);
  let flatten = $state(false);
  const submit = async () => {
    const before = size;
    const ok = await compressPdf(preset, {
      removeMetadata: removeMeta,
      flattenAnnotations: flatten,
    });
    if (ok) {
      const after = useDocumentStore.getState().file?.bytes.length ?? 0;
      useUiStore
        .getState()
        .toast(
          'success',
          t('dialogs.compress.result', { before: fmtSize(before), after: fmtSize(after) }),
        );
    }
    onClose();
  };
</script>

<Modal
  title={t('dialogs.compress.title')}
  description={t('dialogs.compress.currentSize', { size: fmtSize(size) })}
  {onClose}
>
  <div class="flex flex-col gap-2">
    {#each ['high', 'medium', 'low'] as value}
      <label class="flex items-center gap-2 text-[13px] text-slate-700">
        <input type="radio" name="preset" {value} bind:group={preset} class="h-3.5 w-3.5" />
        {t(`dialogs.compress.${value}`)}
      </label>
    {/each}
    <div class="mt-2 flex flex-col gap-1">
      <label class="flex items-center gap-2 text-[13px] text-slate-700">
        <input type="checkbox" bind:checked={removeMeta} class="h-3.5 w-3.5" />
        {t('dialogs.compress.removeMetadata')}
      </label>
      <label class="flex items-center gap-2 text-[13px] text-slate-700">
        <input type="checkbox" bind:checked={flatten} class="h-3.5 w-3.5" />
        {t('dialogs.compress.flatten')}
      </label>
    </div>
  </div>
  <div class="mt-4 flex flex-wrap justify-end gap-2">
    <Button onclick={onClose}>{t('common.cancel')}</Button>
    <Button variant="primary" onclick={submit}>{t('dialogs.compress.submit')}</Button>
  </div>
</Modal>
