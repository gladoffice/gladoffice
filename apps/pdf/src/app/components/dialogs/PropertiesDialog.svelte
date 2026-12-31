<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { whileMounted } from '@gladoffice/ui/while-mounted';
  import { untrack } from 'svelte';
  import { t, lang } from '@/web-svelte/reactive';
  import { input, field } from './form';
  import Button from './Button.svelte';
  import Modal from './Modal.svelte';
  import DocInfoFields from '@gladoffice/ui/svelte/DocInfoFields.svelte';
  import { fromPdfDate, readMetadata } from '@/engine/pdfium/metadata';
  import { PDF_INFO_FIELDS, readPdfInfo, writePdfInfo, type PdfInfo } from '@/engine/pdfium/info';
  import type { PdfAccessibility, PdfFigure } from '@/engine/pdfium/accessibility';
  import type { AccessibilityFix } from '@/engine/pdfdoc/accessibility-fix';
  import { rectToDevice } from '@/engine/pdfium/coords';
  import { isEncrypted, userPermissions } from '@/engine/pdfium/security';
  import { runDocumentOp, runNamedOp } from '@/app/document/runDocumentOp';
  import { accessibilityOf, renderPageBitmap } from '@/app/render/pageMirror';
  import { onPages } from '@/app/document/edits';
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
  // after the dialog is shown, as every page is read, and again after each repair
  $effect(() => {
    const of = doc;
    const timer = setTimeout(async () => {
      if (!of || of.isDisposed) return;
      // a damaged file cannot be read through: the dialog goes without the report
      const read = await accessibilityOf(of).catch(() => undefined);
      if (of !== document.current.doc) return;
      access = read;
      mending = false;
    });
    return () => clearTimeout(timer);
  });
  const canMend = $derived(!!doc && !doc.isDisposed && userPermissions(doc).modify);
  /** the first figure without a description; the next one takes its place */
  const figure = $derived(
    canMend && doc && !isEncrypted(doc) ? access?.figuresWithoutAlt[0] : undefined,
  );
  let alt = $state('');
  let altInput = $state<HTMLInputElement>();
  /** until the report is read again: what it names now is mended already */
  let mending = $state(false);
  const mend = async (fix: AccessibilityFix, place: string) => {
    if (mending) return;
    mending = true;
    if (!(await runNamedOp('accessibility', [fix], place))) mending = false;
    else if (fix.figures) {
      alt = '';
      altInput?.focus();
    }
  };
  const describe = (id: number, text?: string) =>
    mend({ figures: [{ id, ...(text ? { alt: text } : {}) }] }, onPages([figure!.page - 1]));
  /** Draws the figure's part of its page. */
  const picture = (canvas: HTMLCanvasElement, { page, rect }: PdfFigure) => {
    const of = doc;
    if (!of || !rect) return;
    const size = Math.max(rect.right - rect.left, rect.top - rect.bottom, 1);
    const { width, height } = of.pageInfo(page - 1);
    // the whole page is drawn: a small figure on a poster stays small
    const scale = Math.min(2, 160 / size, 2000 / Math.max(width, height));
    void renderPageBitmap(of, page - 1, scale)
      .then(({ data, width, height }) => {
        if (of.isDisposed || !canvas.isConnected) return;
        const box = rectToDevice(of, page - 1, rect, scale);
        canvas.width = Math.max(1, box.width);
        canvas.height = Math.max(1, box.height);
        canvas
          .getContext('2d')
          ?.putImageData(new ImageData(data, width, height), -box.left, -box.top);
      })
      .catch(() => canvas.remove());
  };
  const pageList = (all: number[]) => {
    const some = [...new Set(all)];
    return some.slice(0, 10).join(', ') + (some.length > 10 ? ', …' : '');
  };
  // title and language as the fields above have them now
  const lacks = $derived.by(() => {
    if (!access) return [];
    const { tagged, fieldsWithoutTooltip: fields, pagesWithoutText: scans } = access;
    const found = [
      !edited.title?.trim() && t('dialogs.properties.noTitle'),
      !edited.language?.length && t('dialogs.properties.noLanguage'),
      !tagged && t('dialogs.properties.notTagged'),
      scans.length > 0 &&
        t('dialogs.properties.noText', {
          pages: pageList(scans),
          command: `${t('ribbon.tabs.convert')} › ${t('ribbon.convert.ocr')}`,
        }),
      fields.length > 0 &&
        t('dialogs.properties.noTooltips', {
          count: fields.length,
          pages: pageList(fields.map((field) => field.page)),
        }),
    ].filter((text) => text !== false);
    const mendable = access.pagesWithoutTabOrder.length + access.figuresWithoutAlt.length;
    return found.length || mendable ? found : [t('dialogs.properties.nothingMissing')];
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
            {#if access.pagesWithoutTabOrder.length}
              <div class="finding">
                {t('dialogs.properties.noTabOrder', {
                  pages: pageList(access.pagesWithoutTabOrder),
                })}
                {#if canMend}
                  <Button
                    testId="prop-tab-order"
                    disabled={mending}
                    onclick={() =>
                      mend(
                        { tabOrder: 'auto' },
                        onPages(access!.pagesWithoutTabOrder.map((page) => page - 1)),
                      )}>{t('dialogs.properties.setTabOrder')}</Button
                  >
                {/if}
              </div>
            {/if}
            {#if access.figuresWithoutAlt.length}
              <div>
                {t('dialogs.properties.noAlt', {
                  count: access.figuresWithoutAlt.length,
                  pages: pageList(access.figuresWithoutAlt.map(({ page }) => page)),
                })}
              </div>
            {/if}
            {#if figure}
              <form
                class="finding"
                onsubmit={(event) => {
                  event.preventDefault();
                  if (alt.trim()) void describe(figure.id, alt.trim());
                }}
              >
                {#key figure}
                  <canvas width="1" height="1" {@attach (canvas) => picture(canvas, figure)}
                  ></canvas>
                {/key}
                <input
                  class={input}
                  data-testid="prop-figure-alt"
                  aria-label={t('dialogs.properties.figureAlt', { page: figure.page })}
                  placeholder={t('dialogs.properties.figureAlt', { page: figure.page })}
                  maxlength="2000"
                  bind:this={altInput}
                  bind:value={alt}
                />
                <Button type="submit" testId="prop-figure-apply" disabled={mending || !alt.trim()}
                  >{t('common.apply')}</Button
                >
                {#if figure.decorative}
                  <Button
                    testId="prop-figure-decorative"
                    disabled={mending}
                    onclick={() => void describe(figure.id)}
                    >{t('dialogs.properties.decorative')}</Button
                  >
                {/if}
              </form>
            {/if}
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

  .finding {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
    margin-block: 0.25rem;
  }

  .finding input {
    flex: 1 1 100%;
  }
</style>
