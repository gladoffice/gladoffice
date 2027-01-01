<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import {
    CELLS_CHOICES,
    DEFAULT_CELLS_CHOICE,
    type CellsChoice,
    type CellsMode,
  } from '../../renderer/insert-delete-cells'
  import { getChrome } from '../context'
  import type { SheetsKey } from '../i18n'
  import Dialog from './Dialog.svelte'

  let { mode }: { mode: CellsMode } = $props()

  const LABEL_KEYS: Record<CellsMode, Record<CellsChoice, SheetsKey>> = {
    insert: {
      'shift-horizontal': 'dlgCellsShiftRight',
      'shift-vertical': 'dlgCellsShiftDown',
      'entire-row': 'dlgCellsEntireRow',
      'entire-column': 'dlgCellsEntireColumn',
    },
    delete: {
      'shift-horizontal': 'dlgCellsShiftLeft',
      'shift-vertical': 'dlgCellsShiftUp',
      'entire-row': 'dlgCellsEntireRow',
      'entire-column': 'dlgCellsEntireColumn',
    },
  }
  const chrome = getChrome()
  const t = $derived(chrome.t)
  const title = $derived(t(mode === 'insert' ? 'dlgInsertCellsTitle' : 'dlgDeleteCellsTitle'))
  let choice: CellsChoice = $state(DEFAULT_CELLS_CHOICE)

  function apply(): void {
    // before the command: it may open the offer to load the workbook
    chrome.closeDialog()
    chrome.actions.applyCells(mode, choice)
  }
</script>

<Dialog
  label={title}
  className="cells-dialog"
  onClose={chrome.closeDialog}
  onkeydown={(event) => {
    // Buttons keep their own Enter (Cancel must not apply).
    if (event.key === 'Enter' && !(event.target instanceof HTMLButtonElement)) {
      event.preventDefault()
      apply()
    }
  }}
  {title}
>
  <div class="dialog-body cells-dialog-body" role="radiogroup" aria-label={title}>
    {#each CELLS_CHOICES as option (option)}
      <label class="dialog-check">
        <input
          type="radio"
          name="insert-delete-cells"
          data-autofocus={option === DEFAULT_CELLS_CHOICE ? '' : undefined}
          checked={choice === option}
          onchange={() => (choice = option)}
        />
        {t(LABEL_KEYS[mode][option])}
      </label>
    {/each}
  </div>
  <div class="gladoffice-dialog-actions">
    <button onclick={chrome.closeDialog}>{t('dlgCancel')}</button>
    <button class="gladoffice-dialog-primary" onclick={apply}>{t('dlgOk')}</button>
  </div>
</Dialog>
