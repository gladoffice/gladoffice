<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t } from '@/web-svelte/reactive';
  import Select from '@gladoffice/ui/svelte/Select.svelte';
  import { selectField, defaultScope, resolveScope } from './form';
  import PageScopeField from './PageScopeField.svelte';
  import Button from './Button.svelte';
  import Modal from './Modal.svelte';
  import { printPages } from '@/app/document/print';
  let { onClose }: { onClose: () => void } = $props();
  const id = $props.id();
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
  <div class="pdf-fields">
    <PageScopeField bind:value={scope} />
    <div class={selectField}>
      <span class="pdf-label" id="{id}-quality">{t('dialogs.print.quality')}</span>
      <Select
        bind:value={quality}
        labelledby="{id}-quality"
        options={[
          { value: '96' as const, label: t('dialogs.print.draft') },
          { value: '150' as const, label: t('dialogs.print.normal') },
          { value: '300' as const, label: t('dialogs.print.high') },
        ]}
      />
    </div>
    <p class="hint">{t('dialogs.print.hint')}</p>
  </div>
  <div class="gladoffice-dialog-actions">
    <Button onclick={onClose}>{t('common.cancel')}</Button>
    <Button variant="primary" disabled={!pages?.length} onclick={submit} testId="print-submit">
      {t('dialogs.print.submit')}
    </Button>
  </div>
</Modal>

<style>
  .hint {
    font-size: 12px;
    color: var(--text-muted);
  }
</style>
