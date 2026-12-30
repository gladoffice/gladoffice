<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- File › Mail merge… (docs/spec/cli-merge.md, In Docs): a table fills the document's fields,
     one record is shown, and the copies open as one document or are saved as a ZIP. -->
<script lang="ts">
  import type { Lang } from '@gladoffice/i18n'
  import { translate, type TFunc } from '@gladoffice/docs-core/i18n/locale'
  import {
    MAX_MERGE_RECORDS,
    mergeFieldNames,
    recordsForFields,
  } from '@gladoffice/docs-core/mail-merge'
  import { SharedBookmarkError } from '@gladoffice/docs-core/mail-merge-join'
  import { parseCsv, toRecords } from '@gladoffice/platform/table-records'
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import { isPlatformCancellation } from '@gladoffice/platform'
  import type { DocumentController } from '../renderer/document-controller.svelte'
  import { pageHtml } from '../renderer/file-export-more'
  import { mergedDocument, mergedFiles, previewHtml, tableText } from '../renderer/mail-merge'
  import { fileStem } from '../renderer/file-export'
  import Dialog from './Dialog.svelte'

  let { vm, lang, onClose }: { vm: DocumentController; lang: Lang; onClose(): void } = $props()
  const t: TFunc = (key, params) => translate(lang, key, params)

  let source = $state.raw<{ template: Uint8Array; html: string; fields: string[] } | null>(null)
  let raw = $state('')
  let labels = $state(false)
  let at = $state(0)
  let busy = $state(false)
  let error = $state('')
  let fileInput = $state<HTMLInputElement>()

  void load()
  async function load() {
    try {
      // the page first: it waits for a long document to be there as a whole
      const html = await pageHtml(vm.fileCtxRef.current, true)
      const { bytes } = await vm.serializeDocument({ recovery: true })
      source = { template: bytes, html, fields: mergeFieldNames(bytes) }
    } catch (err) {
      fail(err)
    }
  }

  const table = $derived(toRecords(parseCsv(raw)))
  const twice = $derived(
    table.headers.find((name, i) => {
      const same = (each: string) => each.toLowerCase() === name.toLowerCase()
      return !!name && table.headers.findIndex(same) < i
    }),
  )
  const merge = $derived(recordsForFields(source?.fields ?? [], table.headers, table.records))
  const count = $derived(merge.records.length)
  const ready = $derived(
    !!source &&
      count > 0 &&
      count <= MAX_MERGE_RECORDS &&
      twice === undefined &&
      merge.missing.length < source.fields.length,
  )
  const shown = $derived(Math.min(at, count - 1))
  const preview = $derived(
    source && ready ? previewHtml(source.html, merge.records, shown, labels) : '',
  )
  const problem = $derived.by(() => {
    if (error) return error
    if (!raw.trim() || !source) return ''
    if (twice !== undefined) return t('appMergeTwice', { name: twice })
    if (count > MAX_MERGE_RECORDS) return t('appMergeTooMany', { max: MAX_MERGE_RECORDS })
    if (!merge.missing.length) return ''
    return t('appMergeMissing', { fields: merge.missing.map((name) => `{{${name}}}`).join(', ') })
  })

  function fail(err: unknown) {
    if (isPlatformCancellation(err)) return
    error =
      err instanceof SharedBookmarkError
        ? t('appMergeShared')
        : t('appMergeFailed', { error: err instanceof Error ? err.message : String(err) })
  }

  async function run(task: () => Promise<unknown>) {
    if (busy) return
    busy = true
    error = ''
    try {
      await task()
    } catch (err) {
      fail(err)
    } finally {
      busy = false
    }
  }

  const request = () => ({
    template: source!.template,
    stem: fileStem(vm.doc?.fileName ?? ''),
    records: merge.records,
    labels,
  })
  const host = $derived(vm.fileCtxRef.current.host)
  const one = () =>
    run(async () => {
      host.openNew!(await mergedDocument(request()))
      onClose()
    })
  const files = () =>
    run(async () => {
      if (await host.exportFile(await mergedFiles(request()))) onClose()
    })
</script>

<Dialog {lang} label={t('appMergeTitle')} class="docs-mail-merge" {onClose}>
  {#if source && !source.fields.length}
    <p class="note">{t('appMergeNoFields', { field: '{{Name}}' })}</p>
  {:else}
    <p class="note" id="mail-merge-hint">{t('appMergeHint')}</p>
    <textarea
      bind:value={raw}
      oninput={() => (error = '')}
      placeholder={source ? source.fields.join('\t') : ''}
      aria-labelledby="mail-merge-hint"
      spellcheck="false"
      rows="5"
      data-mail-merge-table></textarea>
    <div class="row">
      <button type="button" disabled={busy} onclick={() => fileInput?.click()}
        >{t('appMergeOpenTable')}</button
      >
      <input
        bind:this={fileInput}
        type="file"
        accept=".xlsx,.xlsm,.csv,.tsv,.txt"
        hidden
        data-mail-merge-file
        onchange={(event) => {
          const input = event.currentTarget
          const file = input.files?.[0]
          if (file) void run(async () => (raw = await tableText(file)))
          input.value = ''
        }}
      />
      {#if ready}
        <span class="steps">
          <button
            type="button"
            aria-label={t('appMergePrevious')}
            disabled={shown === 0}
            onclick={() => (at = shown - 1)}>‹</button
          >
          <span role="status">{t('appMergeRecord', { n: shown + 1, count })}</span>
          <button
            type="button"
            aria-label={t('appMergeNext')}
            disabled={shown >= count - 1}
            onclick={() => (at = shown + 1)}>›</button
          >
        </span>
      {/if}
    </div>
    {#if source?.html.includes('<table')}
      <label class="labels"
        ><input type="checkbox" bind:checked={labels} data-mail-merge-labels />{t(
          'appMergeLabels',
        )}</label
      >
    {/if}
    {#if problem}<p class="problem" role="alert">{problem}</p>{/if}
    {#if preview}
      <!-- the document's own HTML export: no script, on no origin -->
      <iframe
        sandbox=""
        title={t('appMergeRecord', { n: shown + 1, count })}
        srcdoc={trustedHtml(preview)}
      ></iframe>
    {/if}
  {/if}
  <div class="gladoffice-dialog-actions">
    <button type="button" onclick={onClose}>{t('appCancel')}</button>
    {#if !source || source.fields.length}
      <button type="button" disabled={!ready || busy} onclick={files} data-mail-merge-files
        >{t('appMergeFiles')}</button
      >
      {#if host.openNew}
        <button
          type="button"
          class="gladoffice-dialog-primary"
          disabled={!ready || busy}
          onclick={one}
          data-mail-merge-one>{t('appMergeOne')}</button
        >
      {/if}
    {/if}
  </div>
</Dialog>

<style>
  :global(.docs-mail-merge) {
    width: min(640px, calc(100vw - 32px));
  }

  .note,
  .problem {
    margin: 0 0 8px;
    font-size: 13px;
    line-height: 1.5;
  }

  .problem {
    color: var(--warning);
    margin-top: 8px;
  }

  textarea {
    width: 100%;
    box-sizing: border-box;
    resize: vertical;
    font-family: var(--font-mono);
    font-size: 12px;
  }

  .row,
  .steps,
  .labels {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .row {
    justify-content: space-between;
    margin-top: 8px;
  }

  /* the dialog frame shows every input, a hidden one too */
  input[type='file'][hidden] {
    display: none;
  }

  .row button {
    min-height: 28px;
    padding: 0 10px;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-md);
    background: var(--surface);
    color: var(--text);
    font: inherit;
    font-size: 13px;
    white-space: nowrap;
  }

  .row button:hover:not(:disabled) {
    background: var(--hover);
  }

  .steps {
    white-space: nowrap;
    font-size: 13px;
    font-variant-numeric: tabular-nums;
  }

  .labels {
    margin-top: 8px;
    font-size: 13px;
  }

  iframe {
    display: block;
    width: 100%;
    height: min(320px, 40vh);
    margin-top: 8px;
    border: 1px solid var(--border);
    border-radius: 6px;
  }
</style>
