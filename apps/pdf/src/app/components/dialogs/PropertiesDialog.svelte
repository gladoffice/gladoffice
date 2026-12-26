<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { whileMounted } from '@gladoffice/ui/while-mounted';
  import { untrack } from 'svelte';
  import { t, lang } from '@/web-svelte/reactive';
  import { input, field } from './form';
  import Button from './Button.svelte';
  import Modal from './Modal.svelte';
  import { fromPdfDate, readMetadata, writeMetadata, type Metadata } from '@/engine/pdfium/metadata';
  import { runDocumentOp } from '@/app/document/runDocumentOp';
  import { documentStore } from '@/app/stores/documentStore';
  let { onClose }: { onClose: () => void } = $props();
  const done = whileMounted(() => onClose());
  function fmtSize(n: number, lang: string): string {
    return n > 1024 * 1024
      ? `${(n / 1024 / 1024).toLocaleString(lang, { maximumFractionDigits: 2 })} MB`
      : `${Math.round(n / 1024).toLocaleString(lang)} KB`;
  }
  const document = documentStore;
  const doc = $derived(document.current.doc);
  const file = $derived(document.current.file);
  const pages = $derived(document.current.pages);
  // The dialog is mounted fresh each time it opens, so reading once is enough.
  let meta: Metadata | null = $state(untrack(() => (doc ? readMetadata(doc) : null)));
  const original = untrack(() => JSON.stringify(meta));
  const security = $derived.by(() => {
    const { doc } = document.current;
    return {
      encrypted: doc?.m.EPDF_IsEncrypted(doc.handle),
      signatures: doc?.m.FPDF_GetSignatureCount(doc.handle),
    };
  });
  const submit = async () => {
    const text = JSON.stringify(meta);
    if (text === original) return done();
    const { title, author, subject, keywords, creator } = meta!;
    const written = await runDocumentOp(`properties: ${text}`, (d) =>
      // the dates stay as they were (docs/format/README.md, Common metadata)
      writeMetadata(d, { title, author, subject, keywords, creator }),
    );
    if (written) done();
  };
  const created = $derived(fromPdfDate(meta?.creationDate ?? ''));
  const modified = $derived(fromPdfDate(meta?.modDate ?? ''));
</script>

{#if doc && file && meta}
  <Modal title={t('dialogs.properties.title')} width="md" testId="properties-dialog" {onClose}>
    <div class="pdf-fields">
      <label class={field}>
        <span class="pdf-label">{t('dialogs.properties.titleField')}</span>
        <input data-testid="prop-title" class={input} bind:value={meta.title} />
      </label>
      <div class="pdf-pair">
        <label class={field}>
          <span class="pdf-label">{t('dialogs.properties.author')}</span>
          <input class={input} bind:value={meta.author} />
        </label>
        <label class={field}>
          <span class="pdf-label">{t('dialogs.properties.subject')}</span>
          <input class={input} bind:value={meta.subject} />
        </label>
      </div>
      <div class="pdf-pair">
        <label class={field}>
          <span class="pdf-label">{t('dialogs.properties.keywords')}</span>
          <input class={input} bind:value={meta.keywords} />
        </label>
        <label class={field}>
          <span class="pdf-label">{t('dialogs.properties.creator')}</span>
          <input class={input} bind:value={meta.creator} />
        </label>
      </div>
      <dl class="info">
        <dt class="key">{t('dialogs.properties.file')}</dt>
        <dd>{file.name}</dd>
        <dt class="key">{t('dialogs.properties.size')}</dt>
        <dd>{fmtSize(file.bytes.length, lang())}</dd>
        <dt class="key">{t('dialogs.properties.pages')}</dt>
        <dd>
          {pages.length} · {Math.round(pages[0]?.width ?? 0)} ×
          {Math.round(pages[0]?.height ?? 0)} pt
        </dd>
        <dt class="key">{t('dialogs.properties.producer')}</dt>
        <dd>{meta.producer || '—'}</dd>
        <dt class="key">{t('dialogs.properties.created')}</dt>
        <dd>{created ? created.toLocaleString(lang()) : meta.creationDate || '—'}</dd>
        <dt class="key">{t('dialogs.properties.modified')}</dt>
        <dd>{modified ? modified.toLocaleString(lang()) : meta.modDate || '—'}</dd>
        <dt class="key">{t('dialogs.properties.security')}</dt>
        <dd>
          {security.encrypted
            ? t('dialogs.properties.encrypted')
            : t('dialogs.properties.notEncrypted')}
        </dd>
        <dt class="key">{t('dialogs.properties.signatures')}</dt>
        <dd>{security.signatures}</dd>
      </dl>
    </div>
    <div class="gladoffice-dialog-actions">
      <Button onclick={onClose}>{t('common.cancel')}</Button>
      <Button variant="primary" onclick={submit} testId="prop-submit">
        {t('common.ok')}
      </Button>
    </div>
  </Modal>
{/if}

<style>
  .info {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    column-gap: 1rem;
    row-gap: 0.25rem;
    border-radius: 0.25rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--border);
    padding: 0.5rem;
    font-size: 12px;
    overflow-wrap: anywhere;
  }

  .key {
    color: var(--text-muted);
  }
</style>
