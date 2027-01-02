<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack } from 'svelte'
  import { currentLang, t } from './i18n/runtime.svelte'
  import { theme } from './lib/theme.svelte'
  import {
    workspace,
    ai,
    activeTab,
    broadcast,
    activate,
    panelOrder,
    fileMenuState,
  } from './lib/workspace.svelte'
  import { messageForError, readHashRoute, showcaseRoute, templateRoute } from './file-kind'
  import { libraryLinkAddress, newRoute } from './new-links'
  import { shellKeydown } from './shell-keys'
  import { regionKeydown, skipToMain } from './skip-link'
  import { kindKey, pageTitle } from './doc-name'
  import Header from './components/Header.svelte'
  import Home from './components/Home.svelte'
  import CrashBoundary from './components/CrashBoundary.svelte'
  import EditorPanel from './components/EditorPanel.svelte'
  import Notices from './components/Notices.svelte'
  import { anyOpen, dialogs } from './lib/dialogs.svelte'
  import { agentDock as dockState, closeAgentDock } from './lib/agent-dock.svelte'
  import DropOverlay from './components/DropOverlay.svelte'
  import { followDialogRoute, homePageRoute, showPage, ui } from './lib/ui.svelte'
  import type { PageId } from './shell-registry'
  import { addressWithoutConvertQuery, convertQuery } from './convert-route'
  import {
    followMusicLibraryRoute,
    musicLibrary,
    musicLibraryLeft,
  } from './lib/music-library.svelte'
  import { followLibraryRoute, libraries, libraryClosed, libraryLeft } from './lib/libraries.svelte'
  import { pageBridge } from './lib/page-bridge.svelte'
  import type { ShellToEditor } from './protocol'
  import { notify } from './lib/notices.svelte'
  import { followInstallRoute, install, installClosed } from './lib/install.svelte'
  import { platform } from '@gladoffice/platform'
  import { setAiMakes } from '@gladoffice/platform/ai-makes'
  import type {} from '@gladoffice/ui/file-menu-host'
  import type { Component } from 'svelte'
  import { lazyOnOpen } from './lib/lazy-on-open.svelte'
  import { firstRunDue, updatePrompts } from './lib/update-prompts.svelte'

  const shellDialogs = lazyOnOpen(
    anyOpen,
    () => import('./components/Dialogs.svelte'),
    (error) => {
      dialogs.close?.answer('cancel')
      dialogs.saveReady?.cancel()
      dialogs.confirm?.answer(undefined)
      dialogs.bridge?.answer(false)
      dialogs.saveFormat?.answer(undefined)
      notify(() => messageForError(error), true)
    },
  )

  // loads while idle (main.ts), or with the first Ctrl+K
  const commandPalette = lazyOnOpen(
    () => ui.paletteOpen,
    () => import('./components/CommandPalette.svelte'),
    (error) => {
      ui.paletteOpen = false
      notify(() => messageForError(error), true)
    },
  )

  // The dock and the AI client load once a provider is configured or the AI button opens
  // the dock (its AI settings), and stay.
  const agentDock = lazyOnOpen(
    () => ai.available || dockState.open,
    () => import('./components/AgentDock.svelte'),
    (error) => {
      closeAgentDock()
      notify(() => t('agentDockLoadFailed', { error: messageForError(error) }), true)
    },
  )

  // The install guide loads the first time it is asked for (docs/spec/shell.md, Install);
  // the desktop app has Updates and storage in its place (docs/spec/desktop.md).
  const installDialog = lazyOnOpen<Component>(
    () => install.open,
    () =>
      platform.app === 'desktop'
        ? import('./components/AppUpdatesDialog.svelte')
        : import('./components/InstallDialog.svelte'),
    (error) => {
      installClosed()
      notify(() => t('installLoadFailed', { error: messageForError(error) }), true)
    },
  )

  // the desktop app's update questions load when first asked (desktop-electron.md, Updates)
  const updateSettingPrompt = lazyOnOpen(
    firstRunDue,
    () => import('./components/UpdateSettingPrompt.svelte'),
    () => (updatePrompts.firstRun = false),
  )
  const updateReadyPrompt = lazyOnOpen(
    () => !!updatePrompts.ready,
    () => import('./components/UpdateReadyPrompt.svelte'),
    () => (updatePrompts.ready = undefined),
  )

  // Settings loads the first time it opens (docs/spec/shell.md, Settings)
  const settingsDialog = lazyOnOpen(
    () => ui.settingsOpen,
    () => import('./components/SettingsDialog.svelte'),
    (error) => {
      ui.settingsOpen = false
      notify(() => t('settingsLoadFailed', { error: messageForError(error) }), true)
    },
  )

  // A page in Home's place loads the first time it opens (docs/spec/viewers.md, Shell; shell.md,
  // Batch convert page; site-content.md, 1; tools.md).
  type Page = Component<{ query?: string; part?: string }>
  const pageLoaders: Record<PageId, () => Promise<{ default: unknown }>> = {
    viewers: () => import('./components/ViewersPage.svelte'),
    convert: () => import('./components/ConvertPage.svelte'),
    content: () => import('./content/ContentPage.svelte'),
    tools: () => import('./tools/ToolsPage.svelte'),
  }
  let pages = $state<Partial<Record<PageId, Page>>>({})
  $effect(() => {
    const id = ui.page
    if (!id || pages[id]) return
    pageLoaders[id]()
      .then((module) => (pages[id] = module.default as Page))
      .catch((error) => {
        ui.page = undefined
        notify(() => t('openFailed', { error: messageForError(error) }), true)
      })
  })
  const HomePage = $derived(ui.page && pages[ui.page])

  // the picture, SVG asset and sound libraries' dialog, loaded when one first opens
  // (docs/spec/libraries.md, 1)
  const libraryDialog = lazyOnOpen(
    () => !!libraries.view,
    () => import('./components/LibraryDialog.svelte'),
    (error) => {
      libraryClosed()
      notify(() => t('libraryLoadFailed', { error: messageForError(error) }), true)
    },
  )
  // Version history loads the first time it opens (docs/spec/version-history.md)
  const versionHistory = lazyOnOpen(
    () => !!ui.versionHistory,
    () => import('./components/VersionHistoryDialog.svelte'),
    (error) => {
      ui.versionHistory = undefined
      notify(() => t('versionsLoadFailed', { error: messageForError(error) }), true)
    },
  )
  // Inspect document loads the first time it opens (docs/spec/office-hidden-data.md, Editors)
  const inspectDocument = lazyOnOpen(
    () => !!ui.inspectDocument,
    () => import('./components/HiddenDataDialog.svelte'),
    (error) => {
      ui.inspectDocument = undefined
      notify(() => t('hiddenDataFailed', { error: messageForError(error) }), true)
    },
  )
  // The music library loads the first time it opens (docs/spec/music-library.md, Shell).
  const musicLibraryHost = lazyOnOpen(
    () => musicLibrary.open,
    () => import('./components/MusicLibraryHost.svelte'),
    (error) => {
      musicLibrary.open = false
      notify(() => t('musicLibraryLoadFailed', { error: messageForError(error) }), true)
    },
  )

  $effect(() => {
    const tab = activeTab()
    // "Report.docx · GladOffice Document" (docs/spec/shell.md, Page title and tooltip)
    document.title = tab
      ? pageTitle(tab.title, tab.dirty, t(kindKey(tab.kind, tab.docKind)))
      : ui.page && ui.pageTitle
        ? `${ui.pageTitle} · GladOffice`
        : t('pageTitle')
  })
  // Editors follow the shell live; untrack keeps a new tab from re-sending to the others.
  // They get the theme in effect, not 'system': a cross-origin isolated frame cannot be
  // trusted to see the system setting (Firefox), and the shell already tracks it.
  $effect(() => {
    const message = { type: 'theme', theme: theme.effective } as const
    untrack(() => broadcast(message))
  })
  $effect(() => {
    const message = { type: 'lang', lang: currentLang() } as const
    untrack(() => broadcast(message))
  })
  $effect(() => {
    const message = {
      type: 'ai',
      available: ai.available,
      pictures: ai.pictures,
      direct: ai.direct,
      prompt: ai.prompt,
      makes: ai.makes,
    } as const
    untrack(() => broadcast(message))
  })
  // the editors in this page (Image) have no message: they read the shell's own root
  $effect(() => setAiMakes(ai.available ? ai.makes : 'none'))
  // annotate mode is offered while an outside AI is connected (docs/spec/ai.md, Annotate for AI)
  $effect(() => {
    const message: ShellToEditor = { type: 'outside-ai', names: [...pageBridge.clients] }
    untrack(() => broadcast(message))
  })

  // What each File menu offers (docs/spec/shell.md, New and Open with): each frame hears its own
  // tab's from its EditorPanel; the editors in this page share one state, the active tab's.
  $effect(() => {
    const tab = activeTab()
    const offer = tab ? fileMenuState(tab) : { fromTemplate: false, openWith: [] }
    globalThis.gladofficeFileMenu = { app: !!platform.app, ...offer }
  })

  /** Back, Forward or an edited address: a tab, Home, or a template link on Home. */
  function followHash(): void {
    // an old library new-link is its library's address (docs/spec/libraries.md, 1)
    const library = libraryLinkAddress(location.hash)
    if (library) history.replaceState(history.state, '', library)
    const route = readHashRoute(location.hash)
    // an address that leaves a library (Settings, Install, a page) voids its choice (libraries.md, 3)
    libraryLeft(location.hash)
    musicLibraryLeft(location.hash)
    // the Install dialog shows over Home; any other address closes it (shell.md, Install › Address)
    if (followInstallRoute(location.hash) || followDialogRoute(route)) {
      activate('home', false)
      return
    }
    // a page card's page shows in Home's place (docs/spec/shell.md, Batch convert page)
    const page = homePageRoute(route)
    if (page) {
      activate('home', false)
      showPage(page, route, convertQuery(location.hash, location.search))
      const plain = addressWithoutConvertQuery(location.href)
      if (plain !== undefined) history.replaceState(history.state, '', plain)
      return
    }
    ui.page = undefined
    // the music library shows over whatever is in front (docs/spec/music-library.md, Shell)
    if (followMusicLibraryRoute(location.hash, `#/${workspace.active}`)) return
    // so do the picture, SVG asset and sound libraries (docs/spec/libraries.md, 1)
    if (followLibraryRoute(location.hash, `#/${workspace.active}`)) return
    // the motion showcase's address opens its documents (docs/spec/motion.md, 9.15)
    const showcase = showcaseRoute(route)
    if (showcase) {
      void import('./lib/showcase').then((m) => m.openMotionShowcase(showcase.key))
      return
    }
    // a new link makes a document (docs/spec/shell.md, New links)
    const created = newRoute(route)
    if (created) {
      void import('./lib/open-link').then((m) => m.openNewLink(created.target))
      return
    }
    const link = templateRoute(route)
    if (link) ui.templateLink = link
    activate(link ? 'home' : route, false)
  }
</script>

<svelte:window
  onkeydown={(event) => {
    if (
      event.key === 'Escape' &&
      ui.paletteOpen &&
      !commandPalette.component &&
      !event.defaultPrevented
    ) {
      event.preventDefault()
      ui.paletteOpen = false
    }
    shellKeydown(event)
    regionKeydown(event)
  }}
  onhashchange={followHash}
/>

<!-- the first Tab stop, shown only while focused (docs/spec/accessibility.md, Skip link) -->
<a
  class="skip-link"
  href="#panels"
  onclick={(event) => {
    event.preventDefault()
    skipToMain()
  }}>{t(workspace.active === 'home' ? 'skipToContent' : 'skipToEditor')}</a
>
<Header />
<!-- After the header: on phones the notices are a strip above the editor (panels.css) -->
<Notices />
<div class="workspace-body">
  <main id="panels">
    <!-- docs/spec/quality.md, Bug reports: a broken Home never takes the editors with it -->
    <CrashBoundary hidden={workspace.active !== 'home'}><Home staged /></CrashBoundary>
    {#if HomePage && workspace.active === 'home'}<HomePage
        query={ui.pageQuery}
        part={ui.pagePart}
      />{/if}
    <!-- in the order tabs were opened: a moved frame would reload its editor -->
    {#each panelOrder() as tab (tab.id)}
      <EditorPanel {tab} />
    {/each}
  </main>
  {#if agentDock.component}<agentDock.component />{/if}
</div>
<DropOverlay />
{#if shellDialogs.component}<shellDialogs.component />{/if}
{#if installDialog.component}<installDialog.component />{/if}
{#if settingsDialog.component}<settingsDialog.component />{/if}
{#if updateSettingPrompt.component}<updateSettingPrompt.component />{/if}
{#if updateReadyPrompt.component}<updateReadyPrompt.component />{/if}
{#if musicLibraryHost.component && musicLibrary.open}<musicLibraryHost.component />{/if}
{#if libraryDialog.component && libraries.view}<libraryDialog.component />{/if}
{#if versionHistory.component}<versionHistory.component />{/if}
{#if inspectDocument.component}<inspectDocument.component />{/if}
{#if commandPalette.component}<commandPalette.component bind:open={ui.paletteOpen} />{/if}

<style>
  .workspace-body {
    display: flex;
    flex: 1;
    min-height: 0;
  }
  .workspace-body > :global(#panels) {
    min-width: 0;
  }
  .workspace-body > :global(#panels:focus) {
    outline: none;
  }
  .skip-link {
    position: fixed;
    inset-block-start: 8px;
    inset-inline-start: 8px;
    z-index: 1000;
    padding: 8px 14px;
    border-radius: 8px;
    border: 2px solid var(--accent);
    background: var(--surface);
    color: var(--text);
    font-weight: 600;
    text-decoration: none;
    cursor: pointer;
    transform: translateY(calc(-100% - 16px));
  }
  .skip-link:focus-visible {
    /* only here: above the page, its shadow would still reach into it */
    box-shadow: var(--shadow-menu);
    transform: none;
  }
</style>
