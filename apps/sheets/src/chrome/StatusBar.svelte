<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<!-- Spans the sheet column only; the AI dock keeps the full window height. -->
<script lang="ts">
  import { tick } from 'svelte'
  import { Grid3x3, PanelTopBottomDashed } from 'lucide'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { menuAt } from '@gladoffice/ui/menu-position'
  import ZoomGroup from '@gladoffice/ui/svelte/ZoomGroup.svelte'
  import ShortcutsButton from '@gladoffice/ui/svelte/ShortcutsButton.svelte'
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
  /** the zoom group's tooltips are ScreenTips */
  const tip = (label: string) => ({ 'data-tip': label })
  /** the Keyboard shortcuts list, loaded when first opened (docs/spec/editors.md) */
  let shortcutsOpen = $state(false)
  let menu: HTMLDivElement | undefined = $state()
  /** where focus was when the checklist opened, given back on Escape */
  let opener: HTMLElement | null = null

  // The checklist closes on a press outside it (captured: the grid cancels its pointer
  // events), Escape or any other context menu (docs/spec/editors.md, Docs and Sheets status
  // bar); Chrome.svelte opens it for Univer's statistics strip, openStats for ours.
  $effect(() => {
    if (!statsMenuAt) return
    const close = (): void => {
      statsMenuAt = null
    }
    const onPress = (event: Event): void => {
      if (!menu?.contains(event.target as Node)) close()
    }
    const onContextMenu = (event: Event): void => {
      if (!menu?.contains(event.target as Node)) close()
    }
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      const back = opener
      close()
      if (back?.isConnected) back.focus()
    }
    window.addEventListener('pointerdown', onPress, true)
    window.addEventListener('mousedown', onPress, true)
    window.addEventListener('contextmenu', onContextMenu, true)
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('pointerdown', onPress, true)
      window.removeEventListener('mousedown', onPress, true)
      window.removeEventListener('contextmenu', onContextMenu, true)
      window.removeEventListener('keydown', onKey, true)
    }
  })

  // focus the first choice when it opens, so the keys reach it
  $effect(() => {
    if (!statsMenuAt) return
    opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    void tick().then(() => menu?.querySelector<HTMLElement>('[role="menuitemcheckbox"]')?.focus())
  })

  function openStats(event: MouseEvent): void {
    event.preventDefault()
    // the context-menu key and Shift+F10 come at 0, 0: open by the focused control
    const from =
      event.clientX === 0 && event.clientY === 0 && event.target instanceof Element
        ? event.target.getBoundingClientRect()
        : null
    const at = from ? { x: from.left, y: from.top } : { x: event.clientX, y: event.clientY }
    // (the capture listener above has already closed an open one)
    statsMenuAt = at
  }

  /** ↑ and ↓ move between the choices */
  function menuKey(event: KeyboardEvent): void {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    const items = [...menu!.querySelectorAll<HTMLElement>('[role="menuitemcheckbox"]')]
    const at = items.indexOf(document.activeElement as HTMLElement)
    const step = event.key === 'ArrowDown' ? 1 : -1
    items[(at + step + items.length) % items.length]?.focus()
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
        class="view-btn status-icon-btn"
        role="radio"
        data-tip={t('appNormalViewTip')}
        aria-label={t('appNormalViewTip')}
        aria-checked={s.pageLayout.pageBreakPreview !== true}
        onclick={() => chrome.run(normalView(chrome.context))}><Icon icon={Grid3x3} /></button
      >
      <button
        class="view-btn status-icon-btn"
        role="radio"
        data-tip={t('appPageBreakPreviewTip')}
        aria-label={t('appPageBreakPreviewTip')}
        aria-checked={s.pageLayout.pageBreakPreview === true}
        onclick={() => chrome.run(pageBreakView(chrome.context))}
        ><Icon icon={PanelTopBottomDashed} /></button
      >
    </div>
    <!-- the last control before Zoom out (docs/spec/editors.md, Keyboard shortcuts button);
         no key opens the list, so its tooltip is the name alone -->
    <ShortcutsButton
      label={t('appKeyboardShortcuts')}
      keys=""
      class="status-shortcuts"
      onclick={() => (shortcutsOpen = true)}
    />
    <!-- Sheets has no fit buttons (owner decision, 2026-11-09) -->
    <ZoomGroup
      zoom={clampZoomPercent(s.zoomPercent) / 100}
      min={SHEET_ZOOM_MIN / 100}
      max={SHEET_ZOOM_MAX / 100}
      labels={{
        zoom: t('appZoomLabel'),
        zoomOut: t('appZoomOut'),
        zoomIn: t('appZoomIn'),
        zoomLevel: t('appZoomLevel'),
      }}
      {tip}
      onZoomTo={(zoom) => chrome.run(`zoom:${clampZoomPercent(zoom * 100)}`)}
      onZoomOut={() => chrome.run('zoom-out')}
      onZoomIn={() => chrome.run('zoom-in')}
      class="status-zoom"
      buttonClass="status-icon-btn"
      sliderClass="status-zoom-slider"
      percentClass="status-zoom-percent"
      fieldClass="status-zoom-field"
    />
  </div>
</footer>
{#if shortcutsOpen}
  {#await import('./shortcuts/ShortcutsList.svelte') then { default: ShortcutsList }}
    <ShortcutsList
      lang={chrome.lang}
      {t}
      inApp={chrome.inApp}
      onClose={() => (shortcutsOpen = false)}
    />
  {/await}
{/if}
{#if statsMenuAt}
  <!-- Flips up from the cursor: the status bar sits at the bottom (menuAt). -->
  <div
    bind:this={menu}
    class="status-stats-menu"
    role="menu"
    tabindex="-1"
    onkeydown={menuKey}
    {@attach menuAt(statsMenuAt)}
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
