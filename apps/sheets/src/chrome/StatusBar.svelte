<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<!-- Spans the sheet column only; the AI dock keeps the full window height. -->
<script lang="ts">
  import { formatNumber } from '../renderer/i18n/numbers'
  import { STATUS_BAR_FUNCS, type StatusBarFunc } from '../renderer/status-bar-stats'
  import { clampZoomPercent, SHEET_ZOOM_MAX, SHEET_ZOOM_MIN } from '../renderer/zoom-range'
  import { normalView, pageBreakView } from './commands'
  import { getChrome } from './context'
  import type { SheetsKey } from './i18n'

  let {
    statsMenuAt = $bindable(null),
  }: {
    /** Where the statistics menu opens (Excel's status bar right-click), or null. */
    statsMenuAt?: { x: number; y: number } | null
  } = $props()

  const chrome = getChrome()
  const s = $derived(chrome.snapshot)
  const t = $derived(chrome.t)
  const STAT_LABEL: Record<StatusBarFunc, SheetsKey> = {
    AVERAGE: 'appStatAverage',
    COUNTA: 'appStatCount',
    COUNT: 'appStatNumericalCount',
    MIN: 'appStatMin',
    MAX: 'appStatMax',
    SUM: 'appStatSum',
  }
  let menu: HTMLDivElement | undefined = $state()
  const zoomText = $derived(formatNumber(s.zoomPercent / 100, chrome.lang, { style: 'percent' }))

  $effect(() => {
    if (!statsMenuAt) return
    const close = (): void => {
      statsMenuAt = null
    }
    const onPress = (event: MouseEvent): void => {
      if (!menu?.contains(event.target as Node)) close()
    }
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') close()
    }
    window.addEventListener('mousedown', onPress)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', onPress)
      window.removeEventListener('keydown', onKey)
    }
  })

  function openStats(event: MouseEvent): void {
    event.preventDefault()
    statsMenuAt = { x: event.clientX, y: event.clientY }
  }
</script>

<footer class="status-bar" oncontextmenu={openStats}>
  <div class="status-left">
    <!-- an ellipsised message keeps the whole text in its tooltip -->
    <span class="status-msg" role="status" aria-live="polite" title={s.statusMessage}
      >{s.statusMessage}</span
    >
  </div>
  <div class="status-right">
    <!-- One-of-N view switcher: a radiogroup, not a second set of View-tab buttons. -->
    <div class="view-switch" role="radiogroup" aria-label={t('appGroupWorkbookViews')}>
      <button
        class="view-btn"
        role="radio"
        data-tip={t('appNormalViewTip')}
        aria-label={t('appNormalViewTip')}
        aria-checked={s.pageLayout.pageBreakPreview !== true}
        onclick={() => chrome.run(normalView(chrome.context))}>▦</button
      >
      <button
        class="view-btn"
        role="radio"
        data-tip={t('appPageBreakPreviewTip')}
        aria-label={t('appPageBreakPreviewTip')}
        aria-checked={s.pageLayout.pageBreakPreview === true}
        onclick={() => chrome.run(pageBreakView(chrome.context))}>┆</button
      >
    </div>
    <button
      class="zoom-btn"
      data-tip={t('appZoomOut')}
      aria-label={t('appZoomOut')}
      onclick={() => chrome.run('zoom-out')}>−</button
    >
    <input
      class="zoom-slider"
      type="range"
      min={SHEET_ZOOM_MIN}
      max={SHEET_ZOOM_MAX}
      value={clampZoomPercent(s.zoomPercent)}
      aria-label={t('appZoomLabel')}
      aria-valuetext={zoomText}
      oninput={(event) => chrome.run(`zoom:${event.currentTarget.value}`)}
    />
    <button
      class="zoom-btn"
      data-tip={t('appZoomIn')}
      aria-label={t('appZoomIn')}
      onclick={() => chrome.run('zoom-in')}>+</button
    >
    <button
      class="zoom-value"
      data-tip={t('appZoomLevel')}
      aria-label={t('appZoomLevel')}
      onclick={() => chrome.run('zoom-open')}>{zoomText}</button
    >
  </div>
</footer>
{#if statsMenuAt}
  <!-- Flips up from the cursor: the status bar sits at the bottom. -->
  <div
    bind:this={menu}
    class="status-stats-menu"
    role="menu"
    style:left="{Math.min(statsMenuAt.x, window.innerWidth - 200)}px"
    style:bottom="{Math.max(8, window.innerHeight - statsMenuAt.y)}px"
  >
    {#each STATUS_BAR_FUNCS as func (func)}
      {@const on = s.statusBarFuncs.includes(func)}
      <button
        type="button"
        role="menuitemcheckbox"
        aria-checked={on}
        onclick={() => chrome.actions.toggleStatusBarFunc(func)}
      >
        <i class="check-box">{on ? '✓' : ''}</i>{t(STAT_LABEL[func])}
      </button>
    {/each}
  </div>
{/if}
