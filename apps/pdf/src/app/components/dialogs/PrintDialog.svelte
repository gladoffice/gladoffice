<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t } from '@/web-svelte/reactive';
  import { input, field, defaultScope, resolveScope } from './form';
  import PageScopeField from './PageScopeField.svelte';
  import Button from './Button.svelte';
  import Modal from './Modal.svelte';
  import { printPages } from '@/app/document/print';
  let { onClose }: { onClose: () => void } = $props();
  let scope = $state(defaultScope('all'));
  let quality: '96' | '150' | '300' = $state('150');
  const pages = $derived(resolveScope(scope));
  const submit = async () => {
    if (!pages) return;
    onClose();
    await printPages(pages, Number(quality));
  };
</script>

<Modal title={t('dialogs.print.title')} testId="print-dialog" {onClose}>
  <div class="column">
    <PageScopeField bind:value={scope} />
    <label class={field}>
      <span class="text">{t('dialogs.print.quality')}</span>
      <select class={input} bind:value={quality}>
        <option value="96">{t('dialogs.print.draft')}</option>
        <option value="150">{t('dialogs.print.normal')}</option>
        <option value="300">{t('dialogs.print.high')}</option>
      </select>
    </label>
    <p class="column-text">{t('dialogs.print.hint')}</p>
  </div>
  <div class="row">
    <Button onclick={onClose}>{t('common.cancel')}</Button>
    <Button variant="primary" disabled={!pages?.length} onclick={submit} testId="print-submit">
      {t('dialogs.print.submit')}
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

  .column-text {
    font-size: 12px;
    color: var(--text-muted);
  }

  .row {
    margin-top: 1rem;
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 0.5rem;
  }
</style>
