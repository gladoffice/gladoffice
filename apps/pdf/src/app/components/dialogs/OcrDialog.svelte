<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { showToast } from '@gladoffice/ui/toast-bus';
  import { lang as uiLanguage, t } from '@/web-svelte/reactive';
  import Select from '@gladoffice/ui/svelte/Select.svelte';
  import { selectField, defaultScope, resolveScope } from './form';
  import PageScopeField from './PageScopeField.svelte';
  import Button from './Button.svelte';
  import Modal from './Modal.svelte';
  import {
    OCR_LANGUAGES,
    rememberedOcrLanguage,
    rememberOcrLanguage,
  } from '@gladoffice/i18n/ocr-languages';
  import { convertActions, ocrDoneToast } from '@/app/convert/convertActions';
  import { recogniserFor } from '@gladoffice/ocr/large-models';
  import { platform } from '@gladoffice/platform';
  import { filesInApp } from '@gladoffice/heavy-files/in-app';
  let { onClose }: { onClose: () => void } = $props();
  const id = $props.id();
  // the last language chosen in either OCR dialog (PDF, image editor), else the UI language's
  let lang = $state(rememberedOcrLanguage(uiLanguage() || 'en'));
  let scope = $state(defaultScope('all'));
  let skip = $state(true);
  const pages = $derived(resolveScope(scope));
  const submit = async () => {
    if (!pages) return;
    onClose();
    const result = await convertActions.ocr({ langs: [lang], pages, skipPagesWithText: skip });
    if (result) {
      const toast = ocrDoneToast(result);
      showToast(toast.text, toast.kind);
    }
  };
</script>

<Modal
  title={t('dialogs.ocr.title')}
  description={t('dialogs.ocr.body')}
  testId="ocr-dialog"
  {onClose}
>
  <div class="pdf-fields">
    <div class={selectField}>
      <span class="pdf-label" id="{id}-language">{t('dialogs.ocr.language')}</span>
      <Select
        data-testid="ocr-language"
        bind:value={lang}
        labelledby="{id}-language"
        options={OCR_LANGUAGES.map((option) => ({ value: option.code, label: option.name }))}
        onchange={() => rememberOcrLanguage(lang)}
      />
      <!-- every language downloads on first use in a browser; the desktop and mobile apps carry them -->
      {#if !filesInApp()}
        <span class="pdf-hint">
          {t('dialogs.ocr.downloadHint')}
        </span>
      {/if}
    </div>
    {#if platform.app === 'desktop' && recogniserFor([lang])}
      {#await import('@gladoffice/cutout/LargerModel.svelte') then { default: LargerModel }}
        <LargerModel id="ocr" lang={() => uiLanguage() || 'en'} />
      {/await}
    {/if}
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
