<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t } from '@/web-svelte/reactive';
  import { getPlatform, type OpenedFile } from '@/platform';
  import { PdfDocument } from '@/engine/pdfium/document';
  import {
    compareDocuments,
    comparePage,
    type ComparisonPreview,
    type PageComparison,
  } from '@/engine/compare';
  import { currentDocumentBytes } from '@/app/editor/editorSession';
  import { documentStore } from '@/app/stores/documentStore';
  import BitmapCanvas from '../BitmapCanvas.svelte';
  import Button from './Button.svelte';
  import Modal from './Modal.svelte';
  import { field, input } from './form';

  let { onClose }: { onClose: () => void } = $props();
  let file = $state.raw<OpenedFile>();
  let password = $state('');
  let error = $state('');
  let progress = $state('');
  let running = $state(false);
  let reports = $state.raw<PageComparison[]>([]);
  let preview = $state.raw<ComparisonPreview>();
  let mode = $state('difference');
  let documents: PdfDocument[] = [];
  let abort: AbortController | null = null;
  const cleanup = () => {
    documents.forEach((d) => d.dispose());
    documents = [];
  };
  $effect(() => () => {
    abort?.abort();
    cleanup();
  });
  const pick = async () => {
    try {
      const [chosen] = await getPlatform().openFiles({
        filters: [{ name: 'PDF', extensions: ['pdf'] }],
      });
      if (chosen) {
        file = chosen;
        reports = [];
        preview = undefined;
        cleanup();
      }
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
  };
  const selectPage = (page: number) => {
    if (documents.length === 2) preview = comparePage(documents[0]!, documents[1]!, page);
  };
  const run = async () => {
    if (!file || running) return;
    const controller = new AbortController();
    abort = controller;
    cleanup();
    running = true;
    error = '';
    reports = [];
    preview = undefined;
    const opened: PdfDocument[] = [];
    try {
      const bytes = await currentDocumentBytes();
      if (!bytes) throw new Error(t('panels.empty'));
      opened.push(await PdfDocument.open(bytes, documentStore.getState().password));
      opened.push(await PdfDocument.open(file.bytes, password));
      controller.signal.throwIfAborted();
      documents = opened;
      const result = await compareDocuments(opened[0]!, opened[1]!, {
        signal: controller.signal,
        onProgress: (p, total) => {
          progress = `${p} / ${total}`;
        },
      });
      controller.signal.throwIfAborted();
      reports = result;
      selectPage(result.find((r) => r.status !== 'same')?.page ?? 0);
    } catch (e) {
      opened.forEach((d) => d.dispose());
      documents = [];
      if (!controller.signal.aborted) error = e instanceof Error ? e.message : String(e);
    } finally {
      if (!controller.signal.aborted) running = false;
    }
  };
</script>

<Modal {onClose} title={t('compare.title')} width="lg" testId="compare-dialog">
  <div class="box">
    <div class="row">
      <Button onclick={pick} disabled={running}>{file?.name ?? t('compare.choose')}</Button>
      <input
        class={input}
        type="password"
        aria-label={t('compare.password')}
        placeholder={t('compare.password')}
        bind:value={password}
        disabled={running}
      />
      <Button variant="primary" onclick={run} disabled={!file || running} testId="compare-run">
        {t('compare.run')}
      </Button>
    </div>
    {#if running}
      <p role="status">{progress}</p>
    {/if}
    {#if error}
      <p role="alert" class="alert">{error}</p>
    {/if}
    {#if reports.length}
      <p class="text">
        {t('compare.summary', {
          changed: reports.filter((r) => r.status !== 'same').length,
          total: reports.length,
        })}
      </p>
      <div class="grid-box">
        <label class={field}>
          <span class="label-text">{t('compare.page')} </span>
          <select
            class={input}
            value={String(preview?.page ?? 0)}
            onchange={(e) => selectPage(Number(e.currentTarget.value))}
          >
            {#each reports as r (r.page)}
              <option value={String(r.page)}>
                {r.page + 1} · {t(`compare.status.${r.status}`)}
              </option>
            {/each}
          </select>
        </label>
        <label class={field}>
          <span class="label-text">{t('compare.view')} </span>
          <select class={input} bind:value={mode}>
            {#each ['difference', 'sideBySide', 'text'] as v}
              <option value={v}>
                {t(`compare.${v}`)}
              </option>
            {/each}
          </select>
        </label>
      </div>
      <p class="box-text">{t('compare.legend')}</p>
      {#if mode === 'text'}
        <div class="box-grid-box">
          <pre class="pre">{preview?.textBefore}
</pre>
          <pre class="pre">{preview?.textAfter}
</pre>
        </div>
      {:else}
        <div class={['box-box', mode === 'sideBySide' && 'side-by-side']}>
          {#if mode === 'sideBySide'}
            <BitmapCanvas bitmap={preview?.before} label={t('compare.before')} />
            <BitmapCanvas bitmap={preview?.after} label={t('compare.after')} />
          {:else}
            <BitmapCanvas bitmap={preview?.difference} label={t('compare.difference')} />
          {/if}
        </div>
      {/if}
    {/if}
  </div>
  <div class="row-2">
    <Button onclick={onClose}>{t('common.close')}</Button>
  </div>
</Modal>

<style>
  :where(.box > :global(:not(:last-child))) {
    margin-block-start: 0;
    margin-block-end: 0.75rem;
  }

  .row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
  }

  .alert {
    font-size: 12px;
    color: var(--danger);
  }

  .text {
    font-size: 12px;
  }

  .grid-box {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.75rem;
  }

  .label-text {
    margin-bottom: 0.25rem;
    display: block;
  }

  .box-text {
    font-size: 11px;
    color: var(--text-muted);
  }

  .box-grid-box {
    display: grid;
    max-height: 380px;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.75rem;
    overflow: auto;
    font-size: 12px;
  }

  .pre {
    white-space: pre-wrap;
  }

  .box-box {
    max-height: 420px;
    overflow: auto;
    border-radius: 0.25rem;
    border-style: solid;
    border-width: 1px;
    background-color: var(--bg-hover-subtle);
    padding: 0.5rem;
  }

  .side-by-side {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.5rem;
  }

  .row-2 {
    margin-top: 1rem;
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 0.5rem;
  }
</style>
