<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import { FileSpreadsheet } from 'lucide'
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import { bulkPages, pageFields, parseCsv, toRecords } from '../../utils/bulk'
  import { toast } from '../overlays.svelte'
  import Icon from '../ui/Icon.svelte'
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

  const CODE = 'rounded bg-surface px-1 py-0.5 text-xs text-brand-700'
</script>

<Modal open={ui.dialog === 'bulk'} onClose={close} title={t('Bulk create')} width={520}>
  {#if fields.length === 0}
    <div class="rounded-xl bg-ink-50 p-4 text-sm leading-relaxed text-ink-600">
      <p class="font-semibold text-ink-800">{t('Add fields to this page first')}</p>
      <p class="mt-1">
        {t('Write field names in double curly braces in any text box, e.g.')}
        <code class={CODE}>{'{{Name}}'}</code>
        {t('or')}
        <code class={CODE}>{'{{Date}}'}</code>. {t(
          'Then come back here and paste your list — each row becomes its own page.',
        )}
      </p>
    </div>
  {:else}
    <p class="text-xs leading-relaxed text-ink-500">
      <!-- one space after the label, none between the chips (they have a margin) -->
      {t('Fields on this page:')}
      {#each fields as f (f)}<code
          class="mr-1 rounded px-1 py-0.5 text-[11px] {matched.includes(f)
            ? 'bg-success-soft text-success'
            : 'bg-ink-100 text-ink-600'}">{`{{${f}}}`}</code
        >{/each}
    </p>
    <p class="mt-1 text-xs text-ink-400">
      {t(
        'Paste rows copied from a spreadsheet, or load a CSV. The first row must name the columns.',
      )}
    </p>
    <textarea
      bind:value={raw}
      {placeholder}
      spellcheck="false"
      class="artboard-scroll mt-2 h-36 w-full resize-none rounded-xl border border-ink-200 p-2.5 font-mono text-xs text-ink-800 outline-none focus:border-brand-400"
    ></textarea>
    <div class="mt-2 flex items-center justify-between">
      <button
        type="button"
        onclick={() => fileInput?.click()}
        class="flex items-center gap-1.5 rounded-lg border border-ink-200 px-2.5 py-1.5 text-xs font-semibold text-ink-700 hover:bg-ink-50"
      >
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
      <span class="text-xs tabular-nums text-ink-500">
        {data.records.length > MAX_ROWS
          ? t('{count} rows (first {max})', { count: data.records.length, max: MAX_ROWS })
          : t('{count} rows', { count: data.records.length })}
      </span>
    </div>

    {#if raw.trim() && missing.length > 0}
      <p class="mt-2 rounded-lg bg-warning-soft px-2.5 py-1.5 text-xs text-warning">
        {t('No column for:')}
        {missing.map((f) => `{{${f}}}`).join(', ')} —
        {t('those stay as they are.')}
      </p>
    {/if}

    <label class="mt-3 flex cursor-pointer items-center gap-2 text-xs text-ink-700">
      <input type="checkbox" bind:checked={keepOriginal} class="accent-brand-600" />
      {t('Keep the original page with the {{fields}}')}
    </label>

    <button
      type="button"
      disabled={!rows.length || !matched.length}
      onclick={create}
      class="mt-4 w-full rounded-xl bg-brand-600 py-2.5 text-sm font-semibold text-on-brand transition-colors hover:bg-brand-700 disabled:cursor-default disabled:opacity-50"
    >
      {rows.length && matched.length
        ? t('Create {count} pages', { count: rows.length })
        : t('Paste data with matching column names')}
    </button>
  {/if}
</Modal>
