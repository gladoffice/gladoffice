<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack } from 'svelte';
  import { t, watch, lang } from '@/web-svelte/reactive';
  import { input, field } from './form';
  import Button from './Button.svelte';
  import Modal from './Modal.svelte';
  import {
    fromPdfDate,
    readMetadata,
    toPdfDate,
    writeMetadata,
    type Metadata,
  } from '@/engine/pdfium/metadata';
  import { runDocumentOp } from '@/app/document/runDocumentOp';
  import { useDocumentStore } from '@/app/stores/documentStore';
  let { onClose }: { onClose: () => void } = $props();
  function fmtSize(n: number, lang: string): string {
    return n > 1024 * 1024
      ? `${(n / 1024 / 1024).toLocaleString(lang, { maximumFractionDigits: 2 })} MB`
      : `${Math.round(n / 1024).toLocaleString(lang)} KB`;
  }
  const document = watch(useDocumentStore);
  const doc = $derived(document.current.doc);
  const file = $derived(document.current.file);
  const pages = $derived(document.current.pages);
  // The dialog is mounted fresh each time it opens, so reading once is enough.
  let meta: Metadata | null = $state(untrack(() => (doc ? readMetadata(doc) : null)));
  const security = $derived.by(() => {
    const { doc } = document.current;
    return {
      encrypted: doc?.m.EPDF_IsEncrypted(doc.handle),
      signatures: doc?.m.FPDF_GetSignatureCount(doc.handle),
    };
  });
  const submit = async () => {
    const metadata = { ...meta! };
    await runDocumentOp('properties', (d) =>
      writeMetadata(d, {
        title: metadata.title,
        author: metadata.author,
        subject: metadata.subject,
        keywords: metadata.keywords,
        creator: metadata.creator,
        modDate: toPdfDate(new Date()),
      }),
    );
    onClose();
  };
  const created = $derived(fromPdfDate(meta?.creationDate ?? ''));
  const modified = $derived(fromPdfDate(meta?.modDate ?? ''));
</script>

{#if doc && file && meta}
  <Modal title={t('dialogs.properties.title')} width="md" testId="properties-dialog" {onClose}>
    <div class="flex flex-col gap-3">
      <label class={field}>
        <span class="mb-1 block">{t('dialogs.properties.titleField')}</span>
        <input data-testid="prop-title" class={input} bind:value={meta.title} />
      </label>
      <div class="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2">
        <label class={field}>
          <span class="mb-1 block">{t('dialogs.properties.author')}</span>
          <input class={input} bind:value={meta.author} />
        </label>
        <label class={field}>
          <span class="mb-1 block">{t('dialogs.properties.subject')}</span>
          <input class={input} bind:value={meta.subject} />
        </label>
      </div>
      <div class="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2">
        <label class={field}>
          <span class="mb-1 block">{t('dialogs.properties.keywords')}</span>
          <input class={input} bind:value={meta.keywords} />
        </label>
        <label class={field}>
          <span class="mb-1 block">{t('dialogs.properties.creator')}</span>
          <input class={input} bind:value={meta.creator} />
        </label>
      </div>
      <dl
        class="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 rounded border border-slate-200 p-2 text-[12px] [overflow-wrap:anywhere]"
      >
        <dt class="text-slate-500">{t('dialogs.properties.file')}</dt>
        <dd>{file.name}</dd>
        <dt class="text-slate-500">{t('dialogs.properties.size')}</dt>
        <dd>{fmtSize(file.bytes.length, lang())}</dd>
        <dt class="text-slate-500">{t('dialogs.properties.pages')}</dt>
        <dd>
          {pages.length} · {Math.round(pages[0]?.width ?? 0)} ×
          {Math.round(pages[0]?.height ?? 0)} pt
        </dd>
        <dt class="text-slate-500">{t('dialogs.properties.producer')}</dt>
        <dd>{meta.producer || '—'}</dd>
        <dt class="text-slate-500">{t('dialogs.properties.created')}</dt>
        <dd>{created ? created.toLocaleString(lang()) : meta.creationDate || '—'}</dd>
        <dt class="text-slate-500">{t('dialogs.properties.modified')}</dt>
        <dd>{modified ? modified.toLocaleString(lang()) : meta.modDate || '—'}</dd>
        <dt class="text-slate-500">{t('dialogs.properties.security')}</dt>
        <dd>
          {security.encrypted
            ? t('dialogs.properties.encrypted')
            : t('dialogs.properties.notEncrypted')}
        </dd>
        <dt class="text-slate-500">{t('dialogs.properties.signatures')}</dt>
        <dd>{security.signatures}</dd>
      </dl>
    </div>
    <div class="mt-4 flex flex-wrap justify-end gap-2">
      <Button onclick={onClose}>{t('common.cancel')}</Button>
      <Button variant="primary" onclick={submit} testId="prop-submit">
        {t('common.ok')}
      </Button>
    </div>
  </Modal>
{/if}
