<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t } from '../../i18n'
  import Modal from '../ui/Modal.svelte'

  /** Insert Table (docs/spec/editors.md, Tables): any number of rows and columns. */
  let {
    open,
    onClose,
    onInsert,
  }: { open: boolean; onClose: () => void; onInsert: (rows: number, cols: number) => void } =
    $props()

  let rows = $state(3)
  let cols = $state(5)
  const clamp = (v: number) => Math.max(1, Math.min(75, Math.round(v) || 1))
</script>

<Modal {open} {onClose} title={t('Insert table')} width={320}>
  <form
    class="flex flex-col gap-3 text-sm"
    data-insert-table-dialog
    onsubmit={(e) => {
      e.preventDefault()
      onInsert(clamp(rows), clamp(cols))
      onClose()
    }}
  >
    <label class="flex items-center justify-between gap-3">
      <span class="text-ink-700">{t('Number of columns')}</span>
      <input
        class="w-20 rounded border border-ink-200 px-2 py-1 text-right tabular-nums"
        type="number"
        min="1"
        max="75"
        data-table-cols
        bind:value={cols}
      />
    </label>
    <label class="flex items-center justify-between gap-3">
      <span class="text-ink-700">{t('Number of rows')}</span>
      <input
        class="w-20 rounded border border-ink-200 px-2 py-1 text-right tabular-nums"
        type="number"
        min="1"
        max="75"
        data-table-rows
        bind:value={rows}
      />
    </label>
    <div class="mt-2 flex justify-end gap-2">
      <button
        type="button"
        class="rounded-lg px-3 py-1.5 text-ink-600 hover:bg-ink-100"
        onclick={onClose}>{t('Cancel')}</button
      >
      <button
        type="submit"
        class="rounded-lg bg-brand-600 px-3 py-1.5 font-semibold text-on-brand hover:bg-brand-700"
        >{t('Insert')}</button
      >
    </div>
  </form>
</Modal>
