<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<!-- Excel's Watch Window: a floating, non-modal panel pinning cells whose value and
     formula update live. Values are polled while open: recalculation has no single
     completion event the panel could subscribe to, and the handful of watched cells
     make polling effectively free. -->
<script lang="ts">
  import { onMount } from 'svelte'
  import { formatAddress } from '@gladoffice/xlsx-gateway/domain/cell-address'
  import { watchKey, type WatchCell } from '../../renderer/watch-cells'
  import { getChrome } from '../context'

  let { cells }: { cells: readonly WatchCell[] } = $props()

  const chrome = getChrome()
  const t = $derived(chrome.t)
  const opener = document.activeElement
  let add: HTMLButtonElement
  onMount(() => add.focus())
  function close(): void {
    chrome.actions.closeWatch()
    // the button of a folded ribbon group is gone by now
    if (opener instanceof HTMLElement && opener !== document.body && opener.isConnected)
      opener.focus()
    else chrome.actions.focusGrid()
  }
  let tick = $state(0)
  $effect(() => {
    const timer = setInterval(() => (tick += 1), 800)
    return () => clearInterval(timer)
  })
  // null = the sheet is gone; the row renders struck through
  const rows = $derived.by(() => {
    void tick
    return cells.map((cell) => ({
      key: watchKey(cell),
      address: formatAddress(cell.row, cell.column),
      resolved: chrome.actions.resolveWatch(cell),
    }))
  })
</script>

<div
  class="watch-window"
  role="dialog"
  tabindex="-1"
  aria-label={t('appWatchWindow')}
  onkeydown={(event) => {
    if (event.key === 'Escape') close()
  }}
>
  <header>
    <span class="watch-title">{t('appWatchWindow')}</span>
    <button bind:this={add} class="watch-add" onclick={() => chrome.actions.addWatchSelection()}>
      {t('appWatchAdd')}
    </button>
    <button
      class="watch-close"
      data-command="panel.closeWatch"
      data-tip={t('appClose')}
      aria-label={t('appClose')}
      onclick={close}>✕</button
    >
  </header>
  {#if rows.length === 0}
    <p class="watch-empty">{t('appWatchEmpty')}</p>
  {:else}
    <div class="watch-table-scroll">
      <table class="watch-table">
        <thead>
          <tr>
            <th>{t('appWatchSheet')}</th>
            <th>{t('appWatchCell')}</th>
            <th>{t('appWatchValue')}</th>
            <th>{t('appWatchFormula')}</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {#each rows as row (row.key)}
            <tr class={row.resolved ? '' : 'watch-gone'}>
              <td>{row.resolved?.sheetName ?? '—'}</td>
              <td>{row.address}</td>
              <td>{row.resolved?.value ?? ''}</td>
              <td class="watch-formula">{row.resolved?.formula ?? ''}</td>
              <td>
                <button
                  class="watch-remove"
                  data-tip={t('appDeleteLabel')}
                  aria-label={t('appDeleteLabel')}
                  onclick={() => {
                    chrome.actions.removeWatch(row.key)
                    add.focus()
                  }}>✕</button
                >
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  {/if}
</div>
