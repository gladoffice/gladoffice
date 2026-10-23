<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t } from '@/web-svelte/reactive';
  import { input, field, defaultScope, resolveScope } from './form';
  import PageScopeField from './PageScopeField.svelte';
  import Button from './Button.svelte';
  import Modal from './Modal.svelte';
  import { OCR_LANGUAGES } from '@/engine/ocr/languages';
  import { convertActions } from '@/app/convert/convertActions';
  import { useUiStore } from '@/app/stores/uiStore';
  let { onClose }: { onClose: () => void } = $props();
  let lang = $state('eng');
  let scope = $state(defaultScope('all'));
  let skip = $state(true);
  const pages = $derived(resolveScope(scope));
  const submit = async () => {
    if (!pages) return;
    onClose();
    const result = await convertActions.ocr({ langs: [lang], pages, skipPagesWithText: skip });
    if (result)
      useUiStore.getState().toast(
        'success',
        t('dialogs.ocr.done', {
          pages: result.pagesProcessed,
          skipped: result.pagesSkipped,
          words: result.words,
        }),
      );
  };
</script>

<Modal
  title={t('dialogs.ocr.title')}
  description={t('dialogs.ocr.body')}
  testId="ocr-dialog"
  {onClose}
>
  <div class="flex flex-col gap-3">
    <label class={field}>
      <span class="mb-1 block">{t('dialogs.ocr.language')}</span>
      <select class={input} data-testid="ocr-language" bind:value={lang}>
        {#each OCR_LANGUAGES as option (option.code)}
          <option value={option.code}>
            {option.name}
          </option>
        {/each}
      </select>
      {#if lang !== 'eng'}
        <span class="mt-1 block text-[11px] text-slate-400">
          {t('dialogs.ocr.downloadHint')}
        </span>
      {/if}
    </label>
    <PageScopeField bind:value={scope} />
    <label class="flex items-center gap-2 text-[13px] text-slate-700">
      <input type="checkbox" bind:checked={skip} data-testid="ocr-skip" class="h-3.5 w-3.5" />
      {t('dialogs.ocr.skip')}
    </label>
  </div>
  <div class="mt-4 flex flex-wrap justify-end gap-2">
    <Button onclick={onClose}>{t('common.cancel')}</Button>
    <Button variant="primary" disabled={!pages?.length} onclick={submit} testId="ocr-submit">
      {t('dialogs.ocr.submit')}
    </Button>
  </div>
</Modal>
