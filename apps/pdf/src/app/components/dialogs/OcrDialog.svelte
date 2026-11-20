<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t } from '@/web-svelte/reactive';
  import { input, field, defaultScope, resolveScope } from './form';
  import PageScopeField from './PageScopeField.svelte';
  import Button from './Button.svelte';
  import Modal from './Modal.svelte';
  import { t } from '@/app/i18n.svelte';
  import {
    OCR_LANGUAGES,
    rememberedOcrLanguage,
    rememberOcrLanguage,
  } from '@gladoffice/i18n/ocr-languages';
  import { convertActions } from '@/app/convert/convertActions';
  import { uiStore } from '@/app/stores/uiStore';
  import { filesInApp } from '@gladoffice/heavy-files/in-app';
  let { onClose }: { onClose: () => void } = $props();
  // the last language chosen in either OCR dialog (PDF, image editor), else the UI language's
  let lang = $state(rememberedOcrLanguage(lang() || 'en'));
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
  <div class="pdf-fields">
    <label class={field}>
      <span class="pdf-label">{t('dialogs.ocr.language')}</span>
      <select
        class={input}
        data-testid="ocr-language"
        bind:value={lang}
        onchange={() => rememberOcrLanguage(lang)}
      >
        {#each OCR_LANGUAGES as option (option.code)}
          <option value={option.code}>
            {option.name}
          </option>
        {/each}
      </select>
      <!-- every language downloads on first use in a browser; the desktop and mobile apps carry them -->
      {#if !filesInApp()}
        <span class="pdf-hint">
          {t('dialogs.ocr.downloadHint')}
        </span>
      {/if}
    </label>
    <PageScopeField bind:value={scope} />
    <label class="choice">
      <input type="checkbox" bind:checked={skip} data-testid="ocr-skip" class="check" />
      {t('dialogs.ocr.skip')}
    </label>
  </div>
  <div class="gladoffice-dialog-actions">
    <Button onclick={onClose}>{t('common.cancel')}</Button>
    <Button variant="primary" disabled={!pages?.length} onclick={submit} testId="ocr-submit">
      {t('dialogs.ocr.submit')}
    </Button>
  </div>
</Modal>

<style>
  .choice {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 13px;
    color: var(--text);
  }

  .check {
    height: 0.875rem;
    width: 0.875rem;
  }
</style>
