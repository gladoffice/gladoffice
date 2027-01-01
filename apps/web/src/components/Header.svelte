<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts" module>
  type Span = { left: number; right: number }
  /**
   * How far the strip scrolls to show the active tab with the strip's inline padding, which
   * holds its foot curves (docs/spec/shell.md, Tabs › Look): the nearer edge; a tab wider
   * than the strip shows its inline start, the left edge, or the right one in RTL.
   */
  export function tabScroll(area: Span, box: Span, pad: number, rtl: boolean): number {
    const left = box.left - pad - area.left
    const right = box.right + pad - area.right
    if (rtl) return right > 0 ? right : Math.max(right, Math.min(0, left))
    return left < 0 ? left : Math.min(left, Math.max(0, right))
  }
</script>

<script lang="ts">
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import { tick } from 'svelte'
  import { version } from '../brand'
  import { fileTile, icon, movingIcon } from '../icons'
  import { tileKind } from '../file-kind'
  import { currentLang, t } from '../i18n/runtime.svelte'
  import { theme, toggleTheme } from '../lib/theme.svelte'
  import {
    ai,
    workspace,
    activate,
    beginRename,
    closeOtherTabs,
    closeTab,
    closeTabsToTheRight,
    closeAllTabs,
    duplicateTab,
    moveTab,
    renameTab,
    type Tab,
  } from '../lib/workspace.svelte'
  import { openSettings, SETTINGS_ROUTE, ui } from '../lib/ui.svelte'
  import { kindKey, tabTooltip } from '../doc-name'
  import type { TabMenuItem } from './TabMenu.svelte'
  import { playbackShare } from '../lib/tab-playback'
  import NewTabMenu from './NewTabMenu.svelte'
  import { agentDock, toggleAgentDock } from '../lib/agent-dock.svelte'
  import { disconnectPageBridge, pageBridge } from '../lib/page-bridge.svelte'
  import TopBar from './TopBar.svelte'
  import { LANGS } from '@gladoffice/i18n'
  import { topBarLabels } from '../topbar'
  import { changeLanguage } from '../lib/language-switch'
  import { syncThemeColor, titleBar } from '../lib/title-bar.svelte'
  import WindowControls from './WindowControls.svelte'
  import { isComposing } from '@gladoffice/ui/composing'
  import { infoLinks } from '../site-footer'
  import { INSTALL_ROUTE } from '../install'
  import { appUpdatesEntry, installEntry, openInstall } from '../lib/install.svelte'

  // the Information menu (docs/spec/shell.md, Header): the site's pages in the interface language
  const info = $derived(infoLinks(t, currentLang()))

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
    syncThemeColor(titleBar.overlay, workspace.active !== 'home')
  })

  // The active tab stays in view (docs/spec/shell.md, Tabs): opening or switching to a tab
  // scrolls the strip, and only the strip (scrollIntoView would move the page too); so does
  // a change of the strip's width, such as a narrowed window.
  function revealActive(): void {
    // the active tab, or its name field while it is renamed (renaming activates it)
    const tab =
      document.getElementById(`tab-${workspace.active}`) ?? strip?.querySelector('.tab-rename')
    if (!strip || !tab || !strip.contains(tab)) return
    const style = getComputedStyle(strip)
    const pad = parseFloat(style.paddingLeft) || 0
    const by = tabScroll(
      strip.getBoundingClientRect(),
      tab.getBoundingClientRect(),
      pad,
      style.direction === 'rtl',
    )
    if (by) strip.scrollLeft += by
  }
  $effect(() => {
    void workspace.active
    void workspace.tabs.length
    void tick().then(revealActive)
  })
  $effect(() => {
    const node = strip
    if (!node || typeof ResizeObserver === 'undefined') return
    // measured in the next frame: a layout read inside the callback can force the layout
    // WebKit held back for a loading stylesheet, which it reports as a ResizeObserver loop error
    const observer = new ResizeObserver(() => requestAnimationFrame(revealActive))
    observer.observe(node)
    return () => observer.disconnect()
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
  aiOpen={agentDock.open}
  aiReady={ai.available}
  onAiSettings={(event) => {
    event.preventDefault()
    toggleAgentDock(ai.available)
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
  bind:strip
>
  {#snippet afterTabs()}
    <NewTabMenu />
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
            if (isComposing(event)) return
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
            // the open tab's editor is not handed the focus again: a double click's late
            // hand-over took it from the name field the double click opens
            else if (workspace.active !== tab.id) activate(tab.id)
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
            ><bdi>{tab.title}</bdi></span
          >{#if tab.saving}<span class="tab-saving" role="img" aria-label={t('statusSaving')}
            ></span>{:else}<span class="dirty-dot" aria-label={t('unsavedChanges')}
            ></span>{/if}{#if tab.playback}<span class="tab-playback-slot" aria-hidden="true"
            ></span>{:else if tab.playing}<span
              class="tab-playing"
              role="img"
              aria-label={t('playingAudio')}>{@html trustedHtml(icon('playing'))}</span
            >{/if}{#if playbackShare(tab.playback) !== undefined}<span
              class="tab-progress"
              aria-hidden="true"
              style:transform="scaleX({playbackShare(tab.playback)})"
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
        {#if tab.playback}
          {#await import('./TabPlayback.svelte') then playback}
            <playback.default {tab} />
          {/await}
        {/if}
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
          >{@html trustedHtml(movingIcon('close'))}<span>{t('bridgeDisconnect')}</span></button
        >
      </div>
    {/if}
  {/snippet}
  {#snippet windowControls()}
    <!-- on Windows the system draws them (docs/spec/desktop.md, Window frame) -->
    {#if titleBar.frame === 'own' && !titleBar.overlay}
      <WindowControls />
    {/if}
  {/snippet}
</TopBar>

{#if menu}
  {#await import('./TabMenu.svelte') then context}
    <context.default
      label={menu?.tab.title ?? ''}
      items={menu ? menuItems(menu.tab) : []}
      at={menu?.at ?? { x: 0, y: 0 }}
      onClose={closeMenu}
    />
  {/await}
{/if}
