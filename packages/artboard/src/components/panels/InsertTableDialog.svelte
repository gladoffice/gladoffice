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
    class="insert-table-dialog"
    data-insert-table-dialog
    onsubmit={(e) => {
      e.preventDefault()
      onInsert(clamp(rows), clamp(cols))
      onClose()
    }}
  >
    <label class="field">
      <span class="field-label">{t('Number of columns')}</span>
      <input class="size-count" type="number" min="1" max="75" data-table-cols bind:value={cols} />
    </label>
    <label class="field">
      <span class="field-label">{t('Number of rows')}</span>
      <input
        class="size-count"
        type="number"
        min="1"
        max="75"
        data-table-rows
        data-command="dialog.insert-table.rows"
        bind:value={rows}
      />
    </label>
    <div class="actions">
      <button
        type="button"
        class="cancel"
        onclick={onClose}
        data-command="dialog.insert-table.Cancel">{t('Cancel')}</button
      >
      <button type="submit" class="insert">{t('Insert')}</button>
    </div>
  </form>
</Modal>

<style>
  .insert-table-dialog {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    font-size: 0.875rem;
    line-height: calc(1.25 / 0.875);
  }

  .field {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
  }

  .field-label {
    color: var(--color-ink-700);
  }

  .size-count {
    width: 5rem;
    border-radius: 0.25rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    padding-inline: 0.5rem;
    padding-block: 0.25rem;
    text-align: right;
    font-variant-numeric: tabular-nums;
  }

  .actions {
    margin-top: 0.5rem;
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
  }

  .cancel {
    border-radius: 0.5rem;
    padding-inline: 0.75rem;
    padding-block: 0.375rem;
    color: var(--color-ink-600);
  }

  @media (hover: hover) {
    .cancel:hover {
      background-color: var(--color-ink-100);
    }
  }

  .insert {
    border-radius: 0.5rem;
    background-color: var(--color-brand-600);
    padding-inline: 0.75rem;
    padding-block: 0.375rem;
    font-weight: 600;
    color: var(--color-on-brand);
  }

  @media (hover: hover) {
    .insert:hover {
      background-color: var(--color-brand-700);
    }
  }
</style>
