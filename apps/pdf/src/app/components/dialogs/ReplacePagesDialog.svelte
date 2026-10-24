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
  <div class="flex flex-col gap-3">
    <PageScopeField bind:value={scope} />
    <div class="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2">
      <label class={field}>
        <span class="mb-1 block">{t('dialogs.replace.file')}</span>
        <div class="flex gap-2">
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
        <span class="mb-1 block">{t('dialogs.insert.sourcePages')}</span>
        <input placeholder={t('dialogs.insert.allPages')} class={input} bind:value={range} />
        <span class="mt-1 block text-[11px] text-slate-400">
          {t('dialogs.scope.rangePlaceholder')}
        </span>
      </label>
    </div>
  </div>
  <div class="mt-4 flex flex-wrap justify-end gap-2">
    <Button onclick={onClose}>{t('common.cancel')}</Button>
    <Button variant="primary" disabled={!file || !pages?.length} onclick={submit}>
      {t('dialogs.replace.submit')}
    </Button>
  </div>
</Modal>
