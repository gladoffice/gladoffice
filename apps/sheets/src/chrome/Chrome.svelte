<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<!-- Header (File menu, quick access, ribbon tabs), the ribbon band, the sheet body
     with Univer's container and the status bar, and the open dialog. Univer renders
     into #univer-container; the AI assistant is the shell's agent dock. The floating
     panels follow the frame. -->
<script lang="ts">
  import { onFontsLoaded } from '@gladoffice/platform/font-loads'
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import { tick, untrack } from 'svelte'
  import FileMenu from '@gladoffice/ui/FileMenu.svelte'
  import QuickAccess from '@gladoffice/ui/QuickAccess.svelte'
  import { createFocusKeeper } from '@gladoffice/ui/keep-focus'
  import { dismissPopover, leaveClosedMenu } from '@gladoffice/ui/popover-dismiss'
  import { tabListKeydown } from '@gladoffice/ui/tab-keys'
  import { sheetContextMenuAction } from '../renderer/sheet-context-menu'
  import { RIBBON, type RibbonTabId } from './commands'
  import { getChrome } from './context'
  import Dialogs from './dialogs/Dialogs.svelte'
  import Panels from './panels/Panels.svelte'
  import { installGotoButton } from './goto-button'
  import { installUniverNames } from './univer-names'
  import { ICONS } from './icons'
  import { RibbonCollapse } from './ribbon-collapse.svelte'
  import RibbonItem from './RibbonItem.svelte'
  import StatusBar from './StatusBar.svelte'
  import { canCopyEditorError, copyEditorError } from '@gladoffice/platform/error-report'
  import { lazyToastHost } from '@gladoffice/ui/svelte/lazy-part'
  // the shared toast, loaded with the first toast (shell.md, One editor toast)
  const toastHost = lazyToastHost()

  const chrome = getChrome()
  const s = $derived(chrome.snapshot)
  const t = $derived(chrome.t)
  const collapse = new RibbonCollapse('gladoffice.sheets.ribbonCollapsed')
  let activeTab: RibbonTabId = $state('Home')
  let statsMenuAt: { x: number; y: number } | null = $state(null)
  const tabs = $derived(RIBBON.filter((tab) => tab.contextual?.(s) ?? true))
  const current = $derived(tabs.find((tab) => tab.id === activeTab) ?? tabs[0]!)
  const groups = $derived(
    current.id === 'Page Layout' && !chrome.printLayout.need()
      ? []
      : current.groups(chrome.context),
  )

  // Groups that do not fit fold from the right into a "group ▾" button, as in
  // Excel, so no command scrolls out of reach.
  let ribbon: HTMLDivElement
  let header = $state<HTMLElement>()
  let folded = $state(0)
  /** large buttons show icons only (their names stay in the tooltip and for screen readers) */
  let compact = $state(false)
  let openGroup = $state<number | null>(null)
  let groupPop = $state<HTMLDivElement | null>(null)
  let popAt = $state({ left: 0, top: 0 })
  let fitting = 0
  const focus = createFocusKeeper(() => [...ribbon.children])
  // Shrinks in Excel's order: labels under large buttons first, then whole groups from the
  // right.
  async function fit(): Promise<void> {
    const run = ++fitting
    const overflows = () => ribbon.scrollWidth > ribbon.clientWidth + 1
    focus.hold()
    folded = 0
    compact = false
    await tick()
    if (run !== fitting) return
    if (!overflows()) return focus.release()
    compact = true
    await tick()
    while (run === fitting && folded < groups.length && overflows()) {
      folded++
      await tick()
    }
    if (run !== fitting) return
    // a group that no longer folds has no menu to keep open
    if (openGroup !== null && openGroup < groups.length - folded) openGroup = null
    focus.release()
  }
  // A fit still awaiting a tick when the chrome goes away stops there.
  $effect(() => () => {
    fitting += 1
  })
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
  // Web fonts change the band's width without resizing it. A fit draws the folded groups anew,
  // which closes a list open in one, so it waits until the group closes.
  let widthsChanged = $state(false)
  $effect(() => onFontsLoaded(() => (widthsChanged = true)))
  $effect(() => {
    if (!widthsChanged || openGroup !== null) return
    widthsChanged = false
    void untrack(fit)
  })
  $effect(() => {
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => (widthsChanged = true))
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
  // the open group stays inside the window, 8px from its edges
  let popWidth = $state(0)
  let windowWidth = $state(window.innerWidth)
  const popLeft = $derived(Math.max(8, Math.min(popAt.left, windowWidth - 8 - popWidth)))

  function toggleGroup(index: number, button: HTMLElement): void {
    if (openGroup === index) {
      openGroup = null
      return
    }
    const rect = button.getBoundingClientRect()
    popAt = { left: rect.left, top: rect.bottom + 4 }
    openGroup = index
  }

  // A command closes the group; a button that opens a menu or expands a part (a palette's
  // More Colors) keeps it open.
  function closeAfterCommand(event: MouseEvent): void {
    const button = (event.target as Element).closest('button')
    if (button && !button.matches('[aria-haspopup], [aria-expanded]')) openGroup = null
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
  // Univer's unnamed controls (docs/spec/accessibility.md, Names, roles and states)
  $effect(() => {
    // read here, so a language switch names them again
    const names = {
      nameBox: t('nameBox'),
      definedNames: t('definedNames'),
      addSheet: t('addSheet'),
      allSheets: t('allSheets'),
      previousSheets: t('previousSheets'),
      nextSheets: t('nextSheets'),
      cancel: t('appCancel'),
      gridlines: t('appGridlines'),
    }
    return installUniverNames(() => names)
  })
  const opening = $derived(s.openingWorkbook)
  $effect(() => {
    // the inert frame lost the focus the grid took as it was drawn
    if (!opening && document.hasFocus() && document.activeElement === document.body)
      chrome.actions.focusGrid()
  })
  $effect(() => {
    const label = t('appSheetTabs')
    const container = document.getElementById('univer-container')!
    // Univer hard-codes this accessibility label in both footer variants.
    const localizeTabs = () => {
      for (const tabs of container.querySelectorAll(
        '[data-u-comp="slide-tab-bar"], [role="tablist"]:has([aria-controls^="sheet-"])',
      )) {
        if (tabs.getAttribute('aria-label') !== label) tabs.setAttribute('aria-label', label)
      }
    }
    localizeTabs()
    const observer = new MutationObserver(localizeTabs)
    observer.observe(container, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['aria-label'],
    })
    return () => observer.disconnect()
  })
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

<svelte:window bind:innerWidth={windowWidth} />
<main class="app-shell" inert={s.openingWorkbook} aria-busy={s.openingWorkbook}>
  <header class="excel-header {collapse.rootClass}" bind:this={header}>
    <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
    <nav
      class="ribbon-tabs gladoffice-file-row"
      aria-label={t('appScopeWorkbook')}
      ondblclick={collapse.onTabsDoubleClick}
      onkeydown={(event) => {
        // an open menu's Escape does not come here
        if (event.key === 'Escape' && !event.defaultPrevented) chrome.actions.focusGrid()
      }}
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
            command: 'file.export-pdf',
            separatorBefore: true,
            onSelect: () => chrome.run('export-pdf'),
          },
          {
            label: t('appMenuExportCsv'),
            command: 'file.export-csv',
            onSelect: () => chrome.run('export-csv'),
          },
          {
            label: t('appMenuExportTsv'),
            command: 'file.export-tsv',
            onSelect: () => chrome.run('export-tsv'),
          },
          {
            label: t('appMenuExportHtml'),
            command: 'file.export-html',
            onSelect: () => chrome.run('export-html'),
          },
          {
            label: t('appMenuPrint'),
            command: 'file.print',
            shortcut: '⌘P',
            onSelect: () => chrome.run('print'),
          },
          // the workbook's Info (docs/spec/document-info.md, Editors)
          {
            label: t('dlgDocPropsMenu'),
            command: 'file.document-properties',
            onSelect: () => chrome.openDialog({ kind: 'document-properties' }),
          },
        ]}
      />
      <QuickAccess
        lang={chrome.lang}
        screenTips
        canSave={s.canSave}
        canUndo={s.canUndo}
        canRedo={s.canRedo}
        onSave={() => chrome.actions.save()}
        onUndo={() => void chrome.actions.undo()}
        onRedo={() => void chrome.actions.redo()}
        search={() => import('./command-search').then((m) => m.source(chrome, () => header))}
      />
      <div
        class="ribbon-tab-list"
        role="tablist"
        tabindex="-1"
        aria-label={t('appRibbonTabs')}
        onkeydown={(event) =>
          tabListKeydown(
            event,
            [...event.currentTarget.querySelectorAll('button')],
            getComputedStyle(event.currentTarget).direction === 'rtl',
          )}
      >
        {#each tabs as tab (tab.id)}
          <button
            role="tab"
            class="gladoffice-ribbon-tab"
            data-command={`tab.${tab.id}`}
            class:active={collapse.tabActive(tab.id === current.id)}
            aria-selected={tab.id === current.id}
            tabindex={tab.id === current.id ? 0 : -1}
            class:contextual={tab.contextual !== undefined}
            data-tip={collapse.tabTip(
              tab.id === current.id,
              { collapse: t('appRibbonCollapse'), expand: t('appRibbonExpand') },
              chrome.lang,
            )}
            onclick={() => {
              collapse.onTabPress(tab.id === current.id)
              activeTab = tab.id
            }}>{t(tab.label)}</button
          >
        {/each}
      </div>
      <span class="ribbon-tabs-spacer"></span>
    </nav>
    <!-- Delegation: a menu's row receives the click, Enter and Space included. -->
    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_interactive_supports_focus -->
    <div
      class="ribbon"
      class:compact
      data-ribbon-body=""
      role="tabpanel"
      aria-label={t(current.label)}
      bind:this={ribbon}
      onclick={(event) =>
        void leaveClosedMenu(
          event,
          '.menu-select-drop, .sheets-color-pop, .ribbon-group-pop',
          chrome.actions.focusGrid,
        )}
    >
      {#each groups as group, index (`${current.id}-${index}`)}
        {@const label =
          typeof group.label === 'function' ? group.label(chrome.context) : t(group.label)}
        {#if index >= groups.length - folded}
          <section class="ribbon-group folded" role="group" aria-label={label}>
            <!-- inside .ribbon-group-content like any control, so the AI gate,
                 which hides groups left without one, keeps it -->
            <div class="ribbon-group-content">
              <!-- a group of AI controls only folds into an AI control, hidden by the gate too -->
              <button
                type="button"
                class="ribbon-tool ribbon-group-fold"
                class:gladoffice-ai={group.items.every((item) => item.ai === true)}
                aria-haspopup="true"
                aria-expanded={openGroup === index}
                onclick={(event) => toggleGroup(index, event.currentTarget)}
                >{label}{@html trustedHtml(ICONS.caret)}</button
              >
            </div>
            {#if openGroup === index}
              <!-- Delegation: a button inside receives the click, Enter and Space included. -->
              <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
              <div
                class="ribbon-group-pop"
                role="group"
                aria-label={label}
                style:left="{popLeft}px"
                style:top="{popAt.top}px"
                bind:this={groupPop}
                bind:offsetWidth={popWidth}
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
          <section class="ribbon-group" role="group" aria-label={label}>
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
      </section>
      <StatusBar bind:statsMenuAt />
    </div>
  </div>
  <Dialogs />
</main>
<Panels />
{#if s.openingWorkbook}
  <div class="workbook-opening-screen" role="status" aria-live="polite">
    {t('appOpeningWorkbook')}
  </div>
{/if}
{#if toastHost.component}<toastHost.component
    copyError={{ label: t('appCopyErrorDetails'), can: canCopyEditorError, copy: copyEditorError }}
  />{/if}
