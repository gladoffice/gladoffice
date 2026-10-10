<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice: the Sheets editor frame (formerly ExcelShell.tsx) in Svelte. -->
<!-- Header (File menu, quick access, ribbon tabs), the ribbon band, the sheet body
     with Univer's container and the status bar, and the open dialog. React renders
     the AI panel into `.sheet-body`; Univer renders into #univer-container. -->
<script lang="ts">
  import { tick, untrack } from 'svelte'
  import FileMenu from '@gladoffice/ui/FileMenu.svelte'
  import { dismissPopover } from '@gladoffice/ui/popover-dismiss'
  import { sheetContextMenuAction } from '../renderer/sheet-context-menu'
  import { RIBBON, type RibbonTabId } from './commands'
  import { getChrome } from './context'
  import Dialogs from './dialogs/Dialogs.svelte'
  import { installGotoButton } from './goto-button'
  import { ICONS } from './icons'
  import { RibbonCollapse } from './ribbon-collapse.svelte'
  import RibbonItem from './RibbonItem.svelte'
  import StatusBar from './StatusBar.svelte'
  import Toast from './Toast.svelte'

  /// The shell's tab strip owns the window controls, so the tab row reserves no
  /// space for them; desktop builds without the strip do.
  const IN_TAB = new URLSearchParams(window.location.search).get('mode') === 'tab'
  const IS_MAC = navigator.platform.toLowerCase().includes('mac')

  const chrome = getChrome()
  const s = $derived(chrome.snapshot)
  const t = $derived(chrome.t)
  const collapse = new RibbonCollapse('ai-sheets-ribbon-collapsed')
  let activeTab: RibbonTabId = $state('Home')
  let statsMenuAt: { x: number; y: number } | null = $state(null)
  const tabs = $derived(RIBBON.filter((tab) => tab.contextual?.(s) ?? true))
  const current = $derived(tabs.find((tab) => tab.id === activeTab) ?? tabs[0]!)
  const groups = $derived(current.groups(chrome.context))

  // Groups that do not fit fold from the right into a "group ▾" button, as in
  // Excel, so no command scrolls out of reach.
  let ribbon: HTMLDivElement
  let folded = $state(0)
  /** large buttons show icons only (their names stay in the tooltip and for screen readers) */
  let compact = $state(false)
  let openGroup = $state<number | null>(null)
  let groupPop = $state<HTMLDivElement | null>(null)
  let popAt = $state({ left: 0, top: 0 })
  let fitting = 0
  // Shrinks in Excel's order: labels under large buttons first, then whole groups
  // from the right, all of them if even one is wider than the window.
  async function fit(): Promise<void> {
    const run = ++fitting
    const overflows = () => ribbon.scrollWidth > ribbon.clientWidth + 1
    folded = 0
    compact = false
    await tick()
    if (run !== fitting || !overflows()) return
    compact = true
    await tick()
    while (run === fitting && folded < groups.length && overflows()) {
      folded++
      await tick()
    }
    // a group that no longer folds has no menu to keep open
    if (run === fitting && openGroup !== null && openGroup < groups.length - folded)
      openGroup = null
  }
  // Refit when the band's content changes: the tab, its group count or the
  // language. Not on every snapshot (each one rebuilds `groups`), which would
  // refold under an open group.
  const fitKey = $derived(`${current.id}|${groups.length}|${chrome.lang}`)
  $effect(() => {
    void fitKey
    untrack(() => {
      openGroup = null
      void fit()
    })
  })
  // Web fonts change the band's width without resizing it.
  $effect(() => {
    const fonts = document.fonts
    if (!fonts) return
    const refit = () => void fit()
    void fonts.ready.then(refit)
    fonts.addEventListener('loadingdone', refit)
    return () => fonts.removeEventListener('loadingdone', refit)
  })
  $effect(() => {
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => void fit())
    observer.observe(ribbon)
    return () => observer.disconnect()
  })
  $effect(() => {
    if (openGroup === null) return
    const opened = openGroup
    return dismissPopover(
      () => (openGroup = null),
      () => [groupPop, ribbon.children[opened]],
    )
  })
  // keep the open group inside the window
  $effect(() => {
    if (!groupPop) return
    const overflow = popAt.left + groupPop.offsetWidth - (window.innerWidth - 8)
    if (overflow > 0) popAt = { ...popAt, left: Math.max(8, popAt.left - overflow) }
  })

  function toggleGroup(index: number, button: HTMLElement): void {
    if (openGroup === index) {
      openGroup = null
      return
    }
    const rect = button.getBoundingClientRect()
    popAt = { left: rect.left, top: rect.bottom + 4 }
    openGroup = index
  }

  // A command closes the group; a button that opens a menu keeps it open.
  function closeAfterCommand(event: MouseEvent): void {
    const button = (event.target as Element).closest('button')
    if (button && !button.hasAttribute('aria-haspopup')) openGroup = null
  }

  // Deselecting the chart while on its contextual tab lands back on Home.
  $effect(() => {
    if (!tabs.some((tab) => tab.id === activeTab)) activeTab = 'Home'
  })
  $effect(() => collapse.listen())
  $effect(() =>
    installGotoButton(
      () => chrome.t('appGoToButtonTitle'),
      () => chrome.run('goto-open'),
    ),
  )
  $effect(() => {
    // Univer owns the footer with the sheet tabs and statistics; a right-click
    // there outside the tab strip opens the statistics menu. On the grid, the
    // browser menu must give way to Univer's own.
    const onContextMenu = (event: MouseEvent): void => {
      const action = sheetContextMenuAction(event.target)
      if (action.statsMenu) {
        event.preventDefault()
        statsMenuAt = { x: event.clientX, y: event.clientY }
      } else if (action.suppressNativeMenu) event.preventDefault()
    }
    document.addEventListener('contextmenu', onContextMenu)
    return () => document.removeEventListener('contextmenu', onContextMenu)
  })
</script>

<main
  class="app-shell"
  class:copilot-collapsed={!s.aiOpen}
  inert={s.openingWorkbook}
  aria-busy={s.openingWorkbook}
>
  <header class="excel-header {collapse.rootClass}">
    <nav
      class="ribbon-tabs {IN_TAB ? '' : IS_MAC ? 'ribbon-tabs-mac' : 'ribbon-tabs-win'}"
      aria-label={t('appScopeWorkbook')}
      ondblclick={collapse.onTabsDoubleClick}
    >
      <FileMenu
        lang={chrome.lang}
        canSave={s.canSave}
        canSaveAs={s.canSaveAs}
        onOpen={() => window.dispatchEvent(new CustomEvent('gladoffice-open-request'))}
        onSave={() => chrome.actions.save()}
        onSaveAs={() => chrome.actions.saveAs()}
        extraItems={[
          {
            label: t('appMenuExportPdf'),
            separatorBefore: true,
            onSelect: () => chrome.run('export-pdf'),
          },
          { label: t('appMenuExportCsv'), onSelect: () => chrome.run('export-csv') },
          { label: t('appMenuPrint'), shortcut: '⌘P', onSelect: () => chrome.run('print') },
        ]}
      />
      <button
        type="button"
        class="qa-btn"
        data-tip={t('appSaveTitle')}
        aria-label={t('appSaveTitle')}
        disabled={!s.canSave}
        onclick={() => chrome.actions.save()}>{@html ICONS.save}</button
      >
      <button
        type="button"
        class="qa-btn"
        data-tip={t('appUndo')}
        aria-label={t('appUndo')}
        disabled={!s.canUndo}
        onclick={() => chrome.actions.undo()}>{@html ICONS.undo}</button
      >
      <button
        type="button"
        class="qa-btn"
        data-tip={t('appRedo')}
        aria-label={t('appRedo')}
        disabled={!s.canRedo}
        onclick={() => chrome.actions.redo()}>{@html ICONS.redo}</button
      >
      <label class="autosave-toggle" class:on={s.autoSave} data-tip={t('appAutoSaveTip')}>
        <span class="autosave-knob"></span>
        <span class="autosave-text">{t('appAutoSave')}</span>
        <input
          type="checkbox"
          checked={s.autoSave}
          onchange={(event) => chrome.actions.setAutoSave(event.currentTarget.checked)}
        />
      </label>
      <span class="qa-sep" aria-hidden="true"></span>
      {#each tabs as tab (tab.id)}
        <button
          class:active={collapse.tabActive(tab.id === current.id)}
          class:contextual={tab.contextual !== undefined}
          data-tip={collapse.tabTip(tab.id === current.id, {
            collapse: t('appRibbonCollapse'),
            expand: t('appRibbonExpand'),
          })}
          onclick={() => {
            collapse.onTabPress(tab.id === current.id)
            activeTab = tab.id
          }}>{t(tab.label)}</button
        >
      {/each}
      <span class="ribbon-tabs-spacer"></span>
    </nav>
    <div class="ribbon" class:compact data-ribbon-body="" bind:this={ribbon}>
      {#each groups as group, index (`${current.id}-${index}`)}
        {@const label =
          typeof group.label === 'function' ? group.label(chrome.context) : t(group.label)}
        {#if index >= groups.length - folded}
          <section class="ribbon-group folded" aria-label={label}>
            <!-- inside .ribbon-group-content like any control, so the AI gate,
                 which hides groups left without one, keeps it -->
            <div class="ribbon-group-content">
              <button
                type="button"
                class="ribbon-tool ribbon-group-fold"
                aria-haspopup="true"
                aria-expanded={openGroup === index}
                onclick={(event) => toggleGroup(index, event.currentTarget)}
                >{label}{@html ICONS.caret}</button
              >
            </div>
            {#if openGroup === index}
              <!-- Delegation: a button inside receives the click, Enter and Space included. -->
              <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
              <div
                class="ribbon-group-pop"
                role="group"
                aria-label={label}
                style:left="{popAt.left}px"
                style:top="{popAt.top}px"
                bind:this={groupPop}
                onclick={closeAfterCommand}
              >
                <div class="ribbon-group-content">
                  {#each group.items as item, at (at)}<RibbonItem {item} />{/each}
                </div>
              </div>
            {/if}
          </section>
        {:else}
          <!-- No visible group captions; the label stays for assistive tech. -->
          <section class="ribbon-group" aria-label={label}>
            <div class="ribbon-group-content">
              {#each group.items as item, at (at)}<RibbonItem {item} />{/each}
            </div>
          </section>
        {/if}
      {/each}
    </div>
  </header>

  <!-- The AI panel docks on the left (or right), full height under the ribbon. -->
  <div class="sheet-body">
    <div class="sheet-main">
      <section class="workbook-area">
        <div id="univer-container" class="spreadsheet"></div>
        {#if s.emptyCsvNotice}
          <div class="csv-empty-notice" role="status">
            <span>{t('appCsvEmpty')}</span>
            <button type="button" onclick={() => chrome.actions.openWorkbook()}
              >{t('appOpenWorkbookTitle')}</button
            >
            <button
              type="button"
              class="csv-empty-notice-close"
              aria-label={t('appClose')}
              onclick={() => chrome.actions.dismissCsvNotice()}>×</button
            >
          </div>
        {/if}
      </section>
      <StatusBar bind:statsMenuAt />
    </div>
  </div>
  <Dialogs />
</main>
{#if s.openingWorkbook}
  <div class="workbook-opening-screen" role="status" aria-live="polite">
    {t('appOpeningWorkbook')}
  </div>
{/if}
<Toast />
