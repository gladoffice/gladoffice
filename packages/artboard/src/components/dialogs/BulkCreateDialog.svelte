<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import { FileSpreadsheet } from 'lucide'
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import { bulkPages, pageFields, parseCsv, toRecords } from '../../utils/bulk'
  import { toast } from '../overlays.svelte'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import Modal from '../ui/Modal.svelte'
  import { ui } from '../uiState.svelte'

  /**
   * Bulk create: type {{Name}}-style fields into the page's text, paste or load
   * a spreadsheet (CSV/TSV — copy cells straight from Excel, Numbers or Google
   * Sheets), get one filled page per row.
   */
  const MAX_ROWS = 500

  let raw = $state('')
  let keepOriginal = $state(false)
  let fileInput = $state<HTMLInputElement>()

  const fields = $derived(pageFields(editor.page))
  const data = $derived(toRecords(parseCsv(raw)))
  const matched = $derived(
    fields.filter((f) => data.headers.some((h) => h.toLowerCase() === f.toLowerCase())),
  )
  const missing = $derived(fields.filter((f) => !matched.includes(f)))
  const rows = $derived(data.records.slice(0, MAX_ROWS))
  const placeholder = $derived(
    `${fields.length ? fields.join(',') : 'Name,Role'}\n${fields.map(() => '…').join(',') || 'Ada Lovelace,Engineer'}`,
  )

  const close = () => (ui.dialog = null)

  const create = () => {
    if (!rows.length || !matched.length) return
    const pages = bulkPages(editor.page, rows)
    editor.insertPages(
      pages,
      editor.pageIndex,
      keepOriginal ? {} : { replaceIndex: editor.pageIndex },
    )
    toast(t('{count} pages created', { count: pages.length }), {
      action: { label: t('Undo'), onClick: () => editor.undo() },
    })
    raw = ''
    close()
  }
</script>

<Modal open={ui.dialog === 'bulk'} onClose={close} title={t('Bulk create')} width={520}>
  {#if fields.length === 0}
    <div class="empty-note">
      <p class="empty-title">{t('Add fields to this page first')}</p>
      <p class="empty-text">
        {t('Write field names in double curly braces in any text box, e.g.')}
        <code class="field-code">{'{{Name}}'}</code>
        {t('or')}
        <code class="field-code">{'{{Date}}'}</code>. {t(
          'Then come back here and paste your list — each row becomes its own page.',
        )}
      </p>
    </div>
  {:else}
    <p class="fields-note">
      <!-- one space after the label, none between the chips (they have a margin) -->
      {t('Fields on this page:')}
      {#each fields as f (f)}<code class="field-tag" class:matched={matched.includes(f)}
          >{`{{${f}}}`}</code
        >{/each}
    </p>
    <p class="data-hint">
      {t(
        'Paste rows copied from a spreadsheet, or load a CSV. The first row must name the columns.',
      )}
    </p>
    <textarea
      bind:value={raw}
      {placeholder}
      spellcheck="false"
      class="artboard-scroll data-input"
      data-command="dialog.bulk.data"></textarea>
    <div class="data-row">
      <button type="button" onclick={() => fileInput?.click()} class="import">
        <Icon icon={FileSpreadsheet} size={14} />
        {t('Load CSV…')}
      </button>
      <input
        bind:this={fileInput}
        type="file"
        accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values"
        hidden
        onchange={async (e) => {
          const input = e.currentTarget
          const f = input.files?.[0]
          if (f) raw = await f.text()
          input.value = ''
        }}
      />
      <span class="row-count">
        {data.records.length > MAX_ROWS
          ? t('{count} rows (first {max})', { count: data.records.length, max: MAX_ROWS })
          : t('{count} rows', { count: data.records.length })}
      </span>
    </div>

    {#if raw.trim() && missing.length > 0}
      <p class="warning">
        {t('No column for:')}
        {missing.map((f) => `{{${f}}}`).join(', ')} —
        {t('those stay as they are.')}
      </p>
    {/if}

    <label class="keep-original">
      <input type="checkbox" bind:checked={keepOriginal} class="check" />
      {t('Keep the original page with the {{fields}}')}
    </label>

    <button
      type="button"
      disabled={!rows.length || !matched.length}
      onclick={create}
      class="create"
      data-command="dialog.bulk.Create pages"
    >
      {rows.length && matched.length
        ? t('Create {count} pages', { count: rows.length })
        : t('Paste data with matching column names')}
    </button>
  {/if}
</Modal>

<style>
  .empty-note {
    border-radius: 0.75rem;
    background-color: var(--color-ink-50);
    padding: 1rem;
    font-size: 0.875rem;
    line-height: 1.625;
    color: var(--color-ink-600);
  }

  .empty-title {
    font-weight: 600;
    color: var(--color-ink-800);
  }

  .empty-text {
    margin-top: 0.25rem;
  }

  .fields-note {
    font-size: 0.75rem;
    line-height: 1.625;
    color: var(--color-ink-500);
  }

  .field-tag {
    margin-right: 0.25rem;
    border-radius: 0.25rem;
    padding-inline: 0.25rem;
    padding-block: 0.125rem;
    font-size: 11px;
    background-color: var(--color-ink-100);
    color: var(--color-ink-600);
  }

  .matched {
    background-color: var(--color-success-soft);
    color: var(--color-success);
  }

  .data-hint {
    margin-top: 0.25rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-400);
  }

  .data-input {
    margin-top: 0.5rem;
    height: 9rem;
    width: 100%;
    resize: none;
    border-radius: 0.75rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    padding: 0.625rem;
    font-family:
      ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New',
      monospace;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-800);
    outline-style: none;
  }

  .data-input:focus {
    border-color: var(--color-brand-400);
  }

  .data-row {
    margin-top: 0.5rem;
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .import {
    display: flex;
    align-items: center;
    gap: 0.375rem;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    padding-inline: 0.625rem;
    padding-block: 0.375rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    color: var(--color-ink-700);
  }

  @media (hover: hover) {
    .import:hover {
      background-color: var(--color-ink-50);
    }
  }

  .row-count {
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-500);
    font-variant-numeric: tabular-nums;
  }

  .warning {
    margin-top: 0.5rem;
    border-radius: 0.5rem;
    background-color: var(--color-warning-soft);
    padding-inline: 0.625rem;
    padding-block: 0.375rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-warning);
  }

  .keep-original {
    margin-top: 0.75rem;
    display: flex;
    cursor: pointer;
    align-items: center;
    gap: 0.5rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-700);
  }

  .check {
    accent-color: var(--color-brand-600);
  }

  .create {
    margin-top: 1rem;
    width: 100%;
    border-radius: 0.75rem;
    background-color: var(--color-brand-600);
    padding-block: 0.625rem;
    font-size: 0.875rem;
    line-height: calc(1.25 / 0.875);
    font-weight: 600;
    color: var(--color-on-brand);
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  @media (hover: hover) {
    .create:hover {
      background-color: var(--color-brand-700);
    }
  }

  .field-code {
    border-radius: 0.25rem;
    background-color: var(--color-surface);
    padding-inline: 0.25rem;
    padding-block: 0.125rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-brand-700);
  }
</style>
