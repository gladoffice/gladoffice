<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t } from '@/web-svelte/reactive';
  import { input, field, defaultScope, resolveScope } from './form';
  import PageScopeField from './PageScopeField.svelte';
  import Button from './Button.svelte';
  import Modal from './Modal.svelte';
  import { parsePageRanges, replacePages } from '@/engine/pdfium/pages';
  import { runDocumentOp } from '@/app/document/runDocumentOp';
  import { getPlatform, PDF_FILTER, type OpenedFile } from '@/platform';
  let { onClose }: { onClose: () => void } = $props();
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
    await runDocumentOp('replace', (doc) => replacePages(doc, selected, bytes, source));
    onClose();
  };
</script>

<Modal title={t('dialogs.replace.title')} width="md" {onClose}>
  <div class="column">
    <PageScopeField bind:value={scope} />
    <div class="grid-box">
      <label class={field}>
        <span class="text">{t('dialogs.replace.file')}</span>
        <div class="row">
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
        <span class="text">{t('dialogs.insert.sourcePages')}</span>
        <input placeholder={t('dialogs.insert.allPages')} class={input} bind:value={range} />
        <span class="label-text">
          {t('dialogs.scope.rangePlaceholder')}
        </span>
      </label>
    </div>
  </div>
  <div class="row-2">
    <Button onclick={onClose}>{t('common.cancel')}</Button>
    <Button variant="primary" disabled={!file || !pages?.length} onclick={submit}>
      {t('dialogs.replace.submit')}
    </Button>
  </div>
</Modal>

<style>
  .column {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  .grid-box {
    display: grid;
    grid-template-columns: repeat(1, minmax(0, 1fr));
    gap: 0.75rem;
  }

  @media (width >= 480px) {
    .grid-box {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  .text {
    margin-bottom: 0.25rem;
    display: block;
  }

  .row {
    display: flex;
    gap: 0.5rem;
  }

  .label-text {
    margin-top: 0.25rem;
    display: block;
    font-size: 11px;
    color: var(--text-tertiary);
  }

  .row-2 {
    margin-top: 1rem;
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 0.5rem;
  }
</style>
