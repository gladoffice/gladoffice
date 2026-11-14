<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t } from '@/web-svelte/reactive';
  import { input, field, defaultScope, resolveScope } from './form';
  import PageScopeField from './PageScopeField.svelte';
  import Button from './Button.svelte';
  import Modal from './Modal.svelte';
  import { OCR_LANGUAGES } from '@/engine/ocr/languages';
  import { convertActions } from '@/app/convert/convertActions';
  import { uiStore } from '@/app/stores/uiStore';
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
      uiStore.getState().toast(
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
  <div class="column">
    <label class={field}>
      <span class="text">{t('dialogs.ocr.language')}</span>
      <select class={input} data-testid="ocr-language" bind:value={lang}>
        {#each OCR_LANGUAGES as option (option.code)}
          <option value={option.code}>
            {option.name}
          </option>
        {/each}
      </select>
      {#if lang !== 'eng'}
        <span class="label-text">
          {t('dialogs.ocr.downloadHint')}
        </span>
      {/if}
    </label>
    <PageScopeField bind:value={scope} />
    <label class="label">
      <input type="checkbox" bind:checked={skip} data-testid="ocr-skip" class="ocr-skip" />
      {t('dialogs.ocr.skip')}
    </label>
  </div>
  <div class="row">
    <Button onclick={onClose}>{t('common.cancel')}</Button>
    <Button variant="primary" disabled={!pages?.length} onclick={submit} testId="ocr-submit">
      {t('dialogs.ocr.submit')}
    </Button>
  </div>
</Modal>

<style>
  .column {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  .text {
    margin-bottom: 0.25rem;
    display: block;
  }

  .label-text {
    margin-top: 0.25rem;
    display: block;
    font-size: 11px;
    color: var(--text-tertiary);
  }

  .label {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 13px;
    color: var(--text);
  }

  .ocr-skip {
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
