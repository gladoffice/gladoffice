<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { whileMounted } from '@gladoffice/ui/while-mounted';
  import { t } from '@/web-svelte/reactive';
  import { input, field, defaultScope, resolveScope } from './form';
  import PageScopeField from './PageScopeField.svelte';
  import Button from './Button.svelte';
  import Modal from './Modal.svelte';
  import { parsePageRanges } from '@/engine/pdfium/pages';
  import { pageActions } from '@/app/document/pageActions';
  import { getPlatform, PDF_FILTER, type OpenedFile } from '@/platform';
  let { onClose }: { onClose: () => void } = $props();
  const done = whileMounted(() => onClose());
  let scope = $state(defaultScope());
  let file: OpenedFile | null = $state.raw(null);
  let range = $state('');
  const pages = $derived(resolveScope(scope));
  const submit = async () => {
    if (!pages?.length || !file) return;
    const source = range.trim()
      ? (parsePageRanges(range, Number.MAX_SAFE_INTEGER) ?? undefined)
      : undefined;
    const selected = pages,
      bytes = file.bytes;
    if (await pageActions.replace(selected, bytes, source)) done();
  };
</script>

<Modal title={t('dialogs.replace.title')} width="md" {onClose}>
  <div class="pdf-fields">
    <PageScopeField bind:value={scope} />
    <div class="pdf-pair">
      <label class={field}>
        <span class="pdf-label">{t('dialogs.replace.file')}</span>
        <div class="picker">
          <input
            readonly
            placeholder={t('dialogs.insert.noFile')}
            class={input}
            value={file?.name ?? ''}
          />
          <Button
            onclick={() =>
              void getPlatform()
                .openFiles({ filters: [PDF_FILTER] })
                .then((f) => f[0] && (file = f[0]))}
          >
            {t('common.browse')}
          </Button>
        </div>
      </label>
      <label class={field}>
        <span class="pdf-label">{t('dialogs.insert.sourcePages')}</span>
        <input placeholder={t('dialogs.insert.allPages')} class={input} bind:value={range} />
        <span class="pdf-hint">
          {t('dialogs.scope.rangePlaceholder')}
        </span>
      </label>
    </div>
  </div>
  <div class="gladoffice-dialog-actions">
    <Button onclick={onClose}>{t('common.cancel')}</Button>
    <Button variant="primary" disabled={!file || !pages?.length} onclick={submit}>
      {t('dialogs.replace.submit')}
    </Button>
  </div>
</Modal>

<style>
  .picker {
    display: flex;
    gap: 0.5rem;
  }
</style>
