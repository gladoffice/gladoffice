<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import { tick } from 'svelte'
  import { version } from '../brand'
  import { fileTile, icon } from '../icons'
  import { tileKind } from '../file-kind'
  import { currentLang, t } from '../i18n/runtime.svelte'
  import { theme, toggleTheme } from '../lib/theme.svelte'
  import {
    workspace,
    ai,
    activate,
    activeTab,
    beginRename,
    closeOtherTabs,
    closeTab,
    closeTabsToTheRight,
    closeAllTabs,
    duplicateTab,
    moveTab,
    renameTab,
    type Tab,
    openFiles,
  } from '../lib/workspace.svelte'
  import { openSettings, SETTINGS_ROUTE, ui } from '../lib/ui.svelte'
  import { kindKey, tabTooltip } from '../doc-name'
  import TabMenu, { type TabMenuItem } from './TabMenu.svelte'
  import { agentDock, toggleAgentDock } from '../lib/agent-dock.svelte'
  import { disconnectPageBridge, pageBridge } from '../lib/page-bridge.svelte'
  import TopBar from './TopBar.svelte'
  import { LANGS, platformShortcuts } from '@gladoffice/i18n'
  import { topBarLabels } from '../topbar'
  import { changeLanguage } from '../lib/language-switch'
  import { syncThemeColor, titleBar } from '../lib/title-bar.svelte'
  import WindowControls from './WindowControls.svelte'
  import { infoLinks } from '../site-footer'
  import { INSTALL_ROUTE } from '../install'
  import { appUpdatesEntry, installEntry, openInstall } from '../lib/install.svelte'

  let { onAiSettings }: { onAiSettings(): void } = $props()

  // the Information menu (docs/spec/shell.md, Header): the site's pages in the interface language
  const info = $derived(infoLinks(t, currentLang()))
  // the Open button after the tabs while Home's heading is hidden (shell.md, Settings › Home)
  const openTip = $derived(`${t('openOrDropFile')} (${platformShortcuts('⌘O', currentLang())})`)
  /** the AI assistant's panel icon, on its button and in the narrow bar's Menu */
  const dockIcon =
    '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M15 4v16"/></svg>'

  let online = $state(navigator.onLine)
  // An outside AI connected through the browser bridge (docs/spec/browser-bridge.md)
  const bridgeStatus = $derived(
    t('bridgeConnected', {
      name: new Intl.ListFormat(currentLang(), { type: 'unit' }).format(pageBridge.clients),
    }),
  )
  let strip = $state<HTMLElement>()

  // the browser's window buttons sit on the theme colour while the overlay is on
  $effect(() => {
    void theme.effective
    syncThemeColor(titleBar.overlay)
  })

  // The active tab stays in view (docs/spec/shell.md, Tabs): opening or switching to a tab
  // scrolls the strip, and only the strip (scrollIntoView would move the page too).
  $effect(() => {
    const id = workspace.active
    void workspace.tabs.length
    void tick().then(() => {
      const tab = document.getElementById(`tab-${id}`)
      if (!strip || !tab || !strip.contains(tab)) return
      const area = strip.getBoundingClientRect()
      const box = tab.getBoundingClientRect()
      const by = box.left < area.left ? box.left - area.left : Math.max(0, box.right - area.right)
      if (by) strip.scrollLeft += by
    })
  })

  // Reordering (docs/spec/shell.md, Tabs › Reordering): told to screen readers here.
  let announcement = $state('')
  async function move(tab: Tab, index: number, refocus: boolean): Promise<void> {
    const before = workspace.tabs.indexOf(tab)
    moveTab(tab, index)
    const after = workspace.tabs.indexOf(tab)
    if (after === before) return
    announcement = t('tabMoved', { name: tab.title, n: after + 1, count: workspace.tabs.length })
    // the strip moved the button, which takes its focus away
    if (refocus) {
      await tick()
      document.getElementById(`tab-${tab.id}`)?.focus()
    }
  }

  // A mouse or pen drag moves a tab; under 6 px a press stays a click. Touch scrolls.
  let drag = $state<{ tab: Tab; pointer: number; x: number; moved: boolean }>()
  let dragged = false
  function pointerdown(event: PointerEvent, tab: Tab): void {
    dragged = false
    if (event.button !== 0 || event.pointerType === 'touch') return
    if ((event.target as Element).closest('.tab-close')) return
    drag = { tab, pointer: event.pointerId, x: event.clientX, moved: false }
  }
  function pointermove(event: PointerEvent): void {
    if (!drag || event.pointerId !== drag.pointer) return
    const button = document.getElementById(`tab-${drag.tab.id}`)
    if (!button) return
    if (!drag.moved) {
      if (Math.abs(event.clientX - drag.x) < 6) return
      drag.moved = true
      button.setPointerCapture(event.pointerId)
    }
    const own = button.getBoundingClientRect()
    const buttons = [...strip!.querySelectorAll<HTMLElement>('[role="tab"]')]
    for (const [index, other] of buttons.entries()) {
      if (other === button) continue
      const rect = other.getBoundingClientRect()
      if (event.clientX < rect.left || event.clientX > rect.right) continue
      // past the middle of the tab it is dragged over, from either side
      const middle = rect.left + rect.width / 2
      const past = rect.left > own.left ? event.clientX > middle : event.clientX < middle
      if (past) void move(drag.tab, index, false)
      break
    }
  }
  function pointerup(event: PointerEvent): void {
    if (!drag || event.pointerId !== drag.pointer) return
    dragged = drag.moved
    drag = undefined
  }

  // Names (docs/spec/shell.md, Header › Tabs › Names): the tab's name becomes a field
  const focusTab = (tab: Tab) =>
    void tick().then(() => document.getElementById(`tab-${tab.id}`)?.focus())
  function finishRename(tab: Tab, value: string | undefined): void {
    if (ui.renaming !== tab.id) return
    ui.renaming = undefined
    if (value !== undefined) void renameTab(tab, value)
  }
  let renameOpened = 0
  function renameField(input: HTMLInputElement): void {
    renameOpened = performance.now()
    input.focus()
    // the name without its extension is selected, as file managers do
    const end = input.value.lastIndexOf('.')
    input.setSelectionRange(0, end > 0 ? end : input.value.length)
    // Firefox lets the editor frame take the focus without a blur here: take it back
    const keep = () => {
      if (!input.isConnected || performance.now() - renameOpened > 500) return
      if (document.activeElement?.tagName === 'IFRAME') input.focus()
      requestAnimationFrame(keep)
    }
    requestAnimationFrame(keep)
  }

  // The tab menu (docs/spec/shell.md, Header › Tabs › Tab menu)
  let menu = $state<{ tab: Tab; at: { x: number; y: number } }>()
  function openMenu(tab: Tab, at?: { x: number; y: number }): void {
    if (!at) {
      const rect = document.getElementById(`tab-${tab.id}`)!.getBoundingClientRect()
      at = { x: document.dir === 'rtl' ? rect.right : rect.left, y: rect.bottom + 4 }
    }
    menu = { tab, at }
  }
  function closeMenu(refocus: boolean): void {
    const tab = menu?.tab
    menu = undefined
    if (refocus && tab) focusTab(tab)
  }
  function menuItems(tab: Tab): TabMenuItem[] {
    const index = workspace.tabs.indexOf(tab)
    return [
      { label: t('renameTab'), run: () => beginRename(tab) },
      { label: t('duplicateTab'), disabled: !tab.mounted, run: () => void duplicateTab(tab) },
      { label: t('close'), separatorBefore: true, run: () => void closeTab(tab) },
      {
        label: t('closeOtherTabs'),
        disabled: workspace.tabs.length < 2,
        run: () => void closeOtherTabs(tab),
      },
      {
        label: t('closeTabsRight'),
        disabled: index === workspace.tabs.length - 1,
        run: () => void closeTabsToTheRight(tab),
      },
      { label: t('closeAllTabs'), run: () => void closeAllTabs() },
    ]
  }

  function tabKeydown(event: KeyboardEvent, tab: Tab): void {
    if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
      event.preventDefault()
      openMenu(tab)
      return
    }
    if (event.key === 'Delete') {
      event.preventDefault()
      void closeTab(tab)
      return
    }
    if (
      (event.ctrlKey || event.metaKey) &&
      event.shiftKey &&
      ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)
    ) {
      event.preventDefault()
      const index = workspace.tabs.indexOf(tab)
      const forward = (event.key === 'ArrowRight') !== (document.dir === 'rtl')
      const target =
        event.key === 'Home'
          ? 0
          : event.key === 'End'
            ? workspace.tabs.length - 1
            : index + (forward ? 1 : -1)
      void move(tab, target, true)
      return
    }
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
    const buttons = [...strip!.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
    const index = buttons.indexOf(event.currentTarget as HTMLButtonElement)
    if (index < 0) return
    event.preventDefault()
    // Visual order flips in right-to-left layouts.
    const forward = (event.key === 'ArrowRight') !== (document.dir === 'rtl')
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? buttons.length - 1
          : (index + (forward ? 1 : -1) + buttons.length) % buttons.length
    buttons[next].focus()
    buttons[next].click()
  }
</script>

<svelte:window
  ononline={() => (online = true)}
  onoffline={() => (online = false)}
  onpointermove={pointermove}
  onpointerup={pointerup}
  onpointercancel={pointerup}
/>

<TopBar
  labels={topBarLabels(t)}
  {version}
  lang={currentLang()}
  languages={LANGS.map((code) => ({ code, href: `#/${workspace.active}` }))}
  effectiveTheme={theme.effective}
  homeHref="./"
  aiHref="#/ai-settings"
  installHref={installEntry() || appUpdatesEntry() ? INSTALL_ROUTE : undefined}
  {info}
  homeActive={workspace.active === 'home'}
  onHome={(event) => {
    event.preventDefault()
    activate('home')
  }}
  onLanguage={changeLanguage}
  onTheme={(event) => toggleTheme(event.currentTarget)}
  onAiSettings={(event) => {
    event.preventDefault()
    onAiSettings()
  }}
  onInstall={(event) => {
    event.preventDefault()
    openInstall()
  }}
  settingsHref={SETTINGS_ROUTE}
  onSettings={(event) => {
    event.preventDefault()
    openSettings()
  }}
  dragRegion={titleBar.frame !== undefined}
  bind:strip
>
  {#snippet afterTabs()}
    {#if !ui.homeHeading}
      <button
        class="icon-button"
        id="bar-open-button"
        type="button"
        data-opens-document
        aria-label={openTip}
        title={openTip}
        onclick={() => openFiles()}
        ><svg
          class="icon"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.6"
          stroke-linecap="round"
          aria-hidden="true"><path d="M5 12h14M12 5v14" /></svg
        ></button
      >
    {/if}
  {/snippet}
  {#snippet tabs()}
    {#each workspace.tabs as tab (tab.id)}
      {#if ui.renaming === tab.id}
        <input
          class="tab tab-rename"
          value={tab.title}
          aria-label={t('renameTabField', { name: tab.title })}
          spellcheck="false"
          style:inline-size="{Math.min(36, Math.max(12, tab.title.length + 2))}ch"
          use:renameField
          onkeydown={(event) => {
            if (event.key === 'Enter') finishRename(tab, event.currentTarget.value)
            else if (event.key === 'Escape') finishRename(tab, undefined)
            else return
            event.preventDefault()
            focusTab(tab)
          }}
          onblur={(event) => {
            // the click that opened it (a double click) also asked the editor for the
            // focus, which an editor frame takes a moment later: the field keeps it
            const input = event.currentTarget
            if (performance.now() - renameOpened < 500)
              return void setTimeout(() => {
                if (document.activeElement?.tagName === 'IFRAME' && ui.renaming === tab.id)
                  input.focus()
                else if (document.activeElement !== input) finishRename(tab, input.value)
              })
            finishRename(tab, input.value)
          }}
        />
      {:else}
        <button
          id="tab-{tab.id}"
          class="tab {tab.kind}"
          class:is-dirty={tab.dirty}
          class:is-dragged={drag?.moved && drag.tab === tab}
          role="tab"
          aria-controls="panel-{tab.id}"
          aria-selected={workspace.active === tab.id}
          aria-busy={(!tab.mounted && !tab.failure) || tab.saving}
          tabindex={workspace.active === tab.id ? 0 : -1}
          title={tabTooltip(tab.title, tab.status, t(kindKey(tab.kind, tab.docKind)))}
          aria-keyshortcuts="Delete Control+Shift+ArrowLeft Control+Shift+ArrowRight"
          onpointerdown={(event) => pointerdown(event, tab)}
          onclick={(event) => {
            // the click that ends a drag is not a click
            if (dragged) return void (dragged = false)
            if ((event.target as Element).closest('.tab-close')) void closeTab(tab)
            else activate(tab.id)
          }}
          ondblclick={(event) => {
            if (!(event.target as Element).closest('.tab-close')) beginRename(tab)
          }}
          oncontextmenu={(event) => {
            event.preventDefault()
            // the context menu key already opened it under the tab
            if (menu?.tab !== tab) openMenu(tab, { x: event.clientX, y: event.clientY })
          }}
          onauxclick={(event) => {
            if (event.button === 1) {
              event.preventDefault()
              void closeTab(tab)
            }
          }}
          onkeydown={(event) => tabKeydown(event, tab)}
          >{@html trustedHtml(fileTile(tileKind(tab.kind, tab.docKind)))}<span class="tab-title"
            >{tab.title}</span
          >{#if tab.playing}<span class="tab-playing" role="img" aria-label={t('playingAudio')}
              >{@html trustedHtml(icon('playing'))}</span
            >{/if}{#if tab.saving}<span class="tab-saving" role="img" aria-label={t('statusSaving')}
            ></span>{:else}<span class="dirty-dot" aria-label={t('unsavedChanges')}
            ></span>{/if}<span
            class="tab-close"
            aria-hidden="true"
            title={t('closeTab', { name: tab.title })}>{@html trustedHtml(icon('close'))}</span
          >{#if tab.download !== undefined}<span
              class="download-track tab-download"
              aria-hidden="true"
              ><span class="download-fill" style:inline-size="{tab.download * 100}%"></span></span
            >{/if}</button
        >
      {/if}
    {/each}
  {/snippet}
  {#snippet status()}
    <span class="visually-hidden" role="status">{announcement}</span>
    <span
      class="connection"
      class:is-offline={!online}
      id="connection"
      role="status"
      aria-label={t('connectionStatus')}>{online ? '' : t('offline')}</span
    >
    {#if pageBridge.clients.length}
      <div class="bridge-status" id="bridge-status" title={bridgeStatus}>
        {@html trustedHtml(icon('ai'))}<span class="bridge-status-text" role="status"
          >{bridgeStatus}</span
        >
        <button
          class="quiet-button"
          id="bridge-disconnect"
          aria-label={t('bridgeDisconnect')}
          title={t('bridgeDisconnect')}
          onclick={disconnectPageBridge}
          >{@html trustedHtml(icon('close'))}<span>{t('bridgeDisconnect')}</span></button
        >
      </div>
    {/if}
  {/snippet}
  {#snippet menuItems()}
    {#if activeTab() && (ai.available || agentDock.open)}
      <button
        class="bar-menu-item"
        type="button"
        data-bar-item
        role="menuitemcheckbox"
        tabindex="-1"
        aria-checked={agentDock.open}
        onclick={toggleAgentDock}>{@html trustedHtml(dockIcon)}<span>{t('agentDock')}</span></button
      >
    {/if}
  {/snippet}
  {#snippet agent()}
    {#if activeTab() && (ai.available || agentDock.open)}
      <button
        class="icon-button"
        id="agent-dock-button"
        aria-label={t('agentDock')}
        aria-pressed={agentDock.open}
        aria-controls="agent-dock"
        title={t(agentDock.open ? 'agentDockClose' : 'agentDockOpen')}
        onclick={toggleAgentDock}>{@html trustedHtml(dockIcon)}</button
      >
    {/if}
  {/snippet}
  {#snippet windowControls()}
    {#if titleBar.frame === 'own'}
      <WindowControls />
    {/if}
  {/snippet}
</TopBar>

{#if menu}
  <TabMenu
    label={menu?.tab.title ?? ''}
    items={menu ? menuItems(menu.tab) : []}
    at={menu?.at ?? { x: 0, y: 0 }}
    onClose={closeMenu}
  />
{/if}
