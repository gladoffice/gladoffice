<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import { getChrome } from '../context'
  import Dropdown from '@gladoffice/ui/svelte/Dropdown.svelte'
  import Dialog from './Dialog.svelte'

  const NONE = -1
  const chrome = getChrome()
  const t = $derived(chrome.t)
  const columns = chrome.actions.sortColumns()
  let hasHeader = $state(true)
  let levels = $state([
    { colIndex: columns[0]?.colIndex ?? NONE, order: 'a' as 'a' | 'd' },
    { colIndex: NONE, order: 'a' as 'a' | 'd' },
    { colIndex: NONE, order: 'a' as 'a' | 'd' },
  ])

  function apply(): void {
    const rules = levels
      .filter((level) => level.colIndex !== NONE)
      .map((level) => `${level.colIndex}${level.order}`)
    // before the command: it may open the offer to load the workbook
    chrome.closeDialog()
    if (rules.length > 0) chrome.run(`sort-custom:${hasHeader ? 1 : 0}:${rules.join(',')}`)
  }
</script>

<Dialog
  label={t('appCustomSort')}
  className="sort-dialog"
  onClose={chrome.closeDialog}
  title={t('appSort')}
>
  <div class="dialog-body">
    <label class="sort-header-check">
      <input type="checkbox" bind:checked={hasHeader} />
      {t('appMyDataHasHeaders')}
    </label>
    {#each levels as level, index (index)}
      <div class="sort-level">
        <span>{t(index === 0 ? 'appSortBy' : 'appThenBy')}</span>
        <Dropdown
          ariaLabel={t(index === 0 ? 'appSortBy' : 'appThenBy')}
          value={String(level.colIndex)}
          options={[
            ...(index > 0 ? [{ value: String(NONE), label: t('appSortNone') }] : []),
            ...columns.map((column) => ({ value: String(column.colIndex), label: column.label })),
          ]}
          onPick={(value) => (level.colIndex = Number(value))}
        />
        <Dropdown
          ariaLabel={t(index === 0 ? 'appSortBy' : 'appThenBy')}
          value={level.order}
          options={[
            { value: 'a', label: t('appSortAsc') },
            { value: 'd', label: t('appSortDesc') },
          ]}
          onPick={(value) => (level.order = value)}
        />
      </div>
    {/each}
  </div>
  <footer class="gladoffice-dialog-actions">
    <button onclick={chrome.closeDialog}>{t('appCancel')}</button>
    <button
      class="gladoffice-dialog-primary"
      disabled={levels.every((level) => level.colIndex === NONE)}
      onclick={apply}>{t('appOk')}</button
    >
  </footer>
</Dialog>
