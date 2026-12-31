<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { whileMounted } from '@gladoffice/ui/while-mounted';
  import { onMount, untrack } from 'svelte';
  import { t, lang } from '@/web-svelte/reactive';
  import { input, field } from './form';
  import Button from './Button.svelte';
  import Modal from './Modal.svelte';
  import DocInfoFields from '@gladoffice/ui/svelte/DocInfoFields.svelte';
  import { fromPdfDate, readMetadata } from '@/engine/pdfium/metadata';
  import { PDF_INFO_FIELDS, readPdfInfo, writePdfInfo, type PdfInfo } from '@/engine/pdfium/info';
  import { readAccessibility, type PdfAccessibility } from '@/engine/pdfium/accessibility';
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
  const meta = untrack(() => (doc ? readMetadata(doc) : null));
  const opened: PdfInfo = untrack(() => (doc ? readPdfInfo(doc) : {}));
  let edited: PdfInfo = $state.raw(opened);
  let creator = $state(meta?.creator ?? '');
  let access = $state.raw<PdfAccessibility>();
  // after the dialog is shown: a long form has many fields to read
  onMount(() => {
    const timer = setTimeout(() => {
      try {
        if (doc && !doc.isDisposed) access = readAccessibility(doc);
      } catch {
        // a damaged form cannot be read through: the dialog goes without the report
      }
    });
    return () => clearTimeout(timer);
  });
  const pageList = (all: number[]) => {
    const some = [...new Set(all)];
    return some.slice(0, 10).join(', ') + (some.length > 10 ? ', …' : '');
  };
  // title and language as the fields above have them now
  const lacks = $derived.by(() => {
    if (!access) return [];
    const { tagged, fieldsWithoutTooltip: fields, pagesWithoutTabOrder: tabs } = access;
    const found = [
      !edited.title?.trim() && t('dialogs.properties.noTitle'),
      !edited.language?.length && t('dialogs.properties.noLanguage'),
      !tagged && t('dialogs.properties.notTagged'),
      fields.length > 0 &&
        t('dialogs.properties.noTooltips', {
          count: fields.length,
          pages: pageList(fields.map((field) => field.page)),
        }),
      tabs.length > 0 && t('dialogs.properties.noTabOrder', { pages: pageList(tabs) }),
    ].filter((text) => text !== false);
    return found.length ? found : [t('dialogs.properties.nothingMissing')];
  });
  const labels = $derived({
    title: t('dialogs.properties.titleField'),
    keywords: t('dialogs.properties.keywords'),
    subject: '',
    category: '',
    company: '',
  });
  const security = $derived.by(() => {
    const { doc } = document.current;
    return {
      encrypted: doc?.m.EPDF_IsEncrypted(doc.handle),
      signatures: doc?.m.FPDF_GetSignatureCount(doc.handle),
    };
  });
  // the fields give a value of spaces only as none, which is no edit
  const text = (value: PdfInfo[keyof PdfInfo]) =>
    typeof value === 'string' && !value.trim() ? '' : value?.length ? JSON.stringify(value) : '';
  const submit = async () => {
    // only what was edited: an author string the list reads in another way stays as it is
    const patch: PdfInfo = Object.fromEntries(
      PDF_INFO_FIELDS.filter((key) => text(edited[key]) !== text(opened[key])).map((key) => [
        key,
        edited[key],
      ]),
    );
    if (creator !== (meta?.creator ?? '')) patch.creator = creator;
    if (!Object.keys(patch).length) return done();
    // the dates stay as they were (docs/format/README.md, Common metadata)
    const written = await runDocumentOp(`properties: ${JSON.stringify(patch)}`, (d) =>
      writePdfInfo(d, patch),
    );
    if (written) done();
  };
  const created = $derived(fromPdfDate(meta?.creationDate ?? ''));
  const modified = $derived(fromPdfDate(meta?.modDate ?? ''));
</script>

{#if doc && file && meta}
  <Modal title={t('dialogs.properties.title')} width="md" testId="properties-dialog" {onClose}>
    <div class="pdf-fields">
      <DocInfoFields
        lang={lang()}
        {labels}
        basic
        values={opened}
        onChange={(info) => (edited = info)}
      />
      <label class={field}>
        <span class="pdf-label">{t('dialogs.properties.creator')}</span>
        <input class={input} data-testid="prop-creator" bind:value={creator} />
      </label>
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
        {#if access}
          <dt class="key">{t('dialogs.properties.accessibility')}</dt>
          <dd data-testid="prop-accessibility">
            {#each lacks as text (text)}<div>{text}</div>{/each}
          </dd>
        {/if}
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
