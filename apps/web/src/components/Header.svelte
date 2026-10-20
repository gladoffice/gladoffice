<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { tick } from 'svelte'
  import { gladofficeLogo, version } from '../brand'
  import { fileTile, githubMark, icon } from '../icons'
  import { tileKind } from '../file-kind'
  import { currentLang, t } from '../i18n/runtime.svelte'
  import { theme, toggleTheme } from '../lib/theme.svelte'
  import {
    workspace,
    ai,
    activate,
    activeTab,
    closeTab,
    moveTab,
    type Tab,
  } from '../lib/workspace.svelte'
  import { agentDock, toggleAgentDock } from '../lib/agent-dock.svelte'
  import { disconnectPageBridge, pageBridge } from '../lib/page-bridge.svelte'
  import LanguageMenu from './LanguageMenu.svelte'

  let { onAiSettings, onAbout }: { onAiSettings(): void; onAbout(): void } = $props()

  let online = $state(navigator.onLine)
  // An outside AI connected through the browser bridge (docs/spec/browser-bridge.md)
  const bridgeStatus = $derived(
    t('bridgeConnected', {
      name: new Intl.ListFormat(currentLang(), { type: 'unit' }).format(pageBridge.clients),
    }),
  )
  let strip: HTMLElement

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
    const buttons = [...strip.querySelectorAll<HTMLElement>('[role="tab"]')]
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

  function tabKeydown(event: KeyboardEvent, tab: Tab): void {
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
    const buttons = [...strip.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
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

<header class="shell-bar">
  <button
    class="brand"
    aria-label={t('brandHome')}
    title="GladOffice {version}"
    aria-current={workspace.active === 'home' ? 'page' : undefined}
    onclick={() => activate('home')}>{@html gladofficeLogo}</button
  >
  <div class="tab-strip" role="tablist" aria-label={t('openTabs')} bind:this={strip}>
    {#each workspace.tabs as tab (tab.id)}
      <button
        id="tab-{tab.id}"
        class="tab {tab.kind}"
        class:is-dirty={tab.dirty}
        class:is-dragged={drag?.moved && drag.tab === tab}
        role="tab"
        aria-controls="panel-{tab.id}"
        aria-selected={workspace.active === tab.id}
        aria-busy={!tab.mounted && !tab.failure}
        tabindex={workspace.active === tab.id ? 0 : -1}
        title="{tab.title} — {tab.status}"
        aria-keyshortcuts="Control+Shift+ArrowLeft Control+Shift+ArrowRight"
        onpointerdown={(event) => pointerdown(event, tab)}
        onclick={(event) => {
          // the click that ends a drag is not a click
          if (dragged) return void (dragged = false)
          if ((event.target as Element).closest('.tab-close')) void closeTab(tab)
          else activate(tab.id)
        }}
        onauxclick={(event) => {
          if (event.button === 1) {
            event.preventDefault()
            void closeTab(tab)
          }
        }}
        onkeydown={(event) => tabKeydown(event, tab)}
        >{@html fileTile(tileKind(tab.kind, tab.docKind))}<span class="tab-title">{tab.title}</span
        ><span class="dirty-dot" aria-label={t('unsavedChanges')}></span><span
          class="tab-close"
          role="button"
          tabindex="-1"
          aria-label={t('closeTab', { name: tab.title })}>{@html icon('close')}</span
        >{#if tab.download !== undefined}<span
            class="download-track tab-download"
            aria-hidden="true"
            ><span class="download-fill" style:inline-size="{tab.download * 100}%"></span></span
          >{/if}</button
      >
    {/each}
  </div>
  <span class="visually-hidden" role="status">{announcement}</span>
  <div class="shell-tools">
    <span
      class="connection"
      class:is-offline={!online}
      id="connection"
      role="status"
      aria-label={t('connectionStatus')}>{online ? '' : t('offline')}</span
    >
    {#if pageBridge.clients.length}
      <div class="bridge-status" id="bridge-status" title={bridgeStatus}>
        {@html icon('ai')}<span class="bridge-status-text" role="status">{bridgeStatus}</span>
        <button
          class="quiet-button"
          id="bridge-disconnect"
          aria-label={t('bridgeDisconnect')}
          title={t('bridgeDisconnect')}
          onclick={disconnectPageBridge}
          >{@html icon('close')}<span>{t('bridgeDisconnect')}</span></button
        >
      </div>
    {/if}
    <LanguageMenu />
    <button
      class="icon-button"
      id="theme-button"
      aria-label={t(theme.effective === 'dark' ? 'themeIsDark' : 'themeIsLight')}
      title={t(theme.effective === 'dark' ? 'switchToLight' : 'switchToDark')}
      onclick={(event) => toggleTheme(event.currentTarget)}
      >{@html icon(theme.effective === 'dark' ? 'moon' : 'sun')}</button
    >
    {#if activeTab() && (ai.available || agentDock.open)}
      <button
        class="icon-button"
        id="agent-dock-button"
        aria-label={t('agentDock')}
        aria-pressed={agentDock.open}
        aria-controls="agent-dock"
        title={t(agentDock.open ? 'agentDockClose' : 'agentDockOpen')}
        onclick={toggleAgentDock}
        ><svg
          class="icon"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.6"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
          ><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M15 4v16" /></svg
        ></button
      >
    {/if}
    <button
      class="icon-button"
      id="ai-button"
      aria-label={t('aiSettings')}
      title={t('aiSettingsTip')}
      onclick={onAiSettings}>{@html icon('ai')}</button
    >
    <button
      class="icon-button"
      id="about-button"
      aria-label={t('aboutGladOffice')}
      title={t('aboutGladOffice')}
      aria-haspopup="dialog"
      onclick={onAbout}>{@html icon('info')}</button
    >
    <a
      class="icon-button"
      id="github-link"
      href="https://github.com/gladoffice/gladoffice"
      target="_blank"
      rel="noopener noreferrer"
      aria-label={t('github')}
      title={t('github')}>{@html githubMark()}</a
    >
  </div>
</header>
