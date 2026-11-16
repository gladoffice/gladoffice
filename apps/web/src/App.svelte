<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack } from 'svelte'
  import { FEATURE_SVG } from '@gladoffice/platform/features'
  import { currentLang, t } from './i18n/runtime.svelte'
  import { theme } from './lib/theme.svelte'
  import {
    workspace,
    ai,
    activeTab,
    broadcast,
    openFiles,
    saveTab,
    activate,
    panelOrder,
    fileMenuNew,
    fileMenuState,
  } from './lib/workspace.svelte'
  import { messageForError, readHashRoute, showcaseRoute, templateRoute } from './file-kind'
  import { newRoute } from './new-links'
  import { kindKey, pageTitle } from './doc-name'
  import Header from './components/Header.svelte'
  import Home from './components/Home.svelte'
  import CrashBoundary from './components/CrashBoundary.svelte'
  import EditorPanel from './components/EditorPanel.svelte'
  import Notices from './components/Notices.svelte'
  import Dialogs from './components/Dialogs.svelte'
  import AiDialog from './components/AiDialog.svelte'
  import AboutDialog from './components/AboutDialog.svelte'
  import DropOverlay from './components/DropOverlay.svelte'
  import CommandPalette from './components/CommandPalette.svelte'
  import { followDialogRoute, homePageRoute, ui } from './lib/ui.svelte'
  import type { HomePageId } from './shell-registry'
  import { addressWithoutConvertQuery, convertQuery } from './convert-route'
  import { followMusicLibraryRoute, musicLibrary } from './lib/music-library.svelte'
  import { pageBridge } from './lib/page-bridge.svelte'
  import type { ShellToEditor } from './protocol'
  import { notify } from './lib/notices.svelte'
  import { followInstallRoute, install, installClosed } from './lib/install.svelte'
  import { platform } from '@gladoffice/platform'
  import type {} from '@gladoffice/ui/file-menu-host'
  import type { Component } from 'svelte'

  // The dock and the AI client load only once a provider is configured, and stay.
  let AgentDock = $state<Component<{ onAiSettings(): void }>>()
  let dockLoading = false
  $effect(() => {
    if (!ai.available || AgentDock || dockLoading) return
    dockLoading = true
    import('./components/AgentDock.svelte')
      .then((module) => (AgentDock = module.default))
      .catch((error) =>
        notify(() => t('agentDockLoadFailed', { error: messageForError(error) }), true),
      )
      .finally(() => (dockLoading = false))
  })

  // The install guide loads the first time it is asked for (docs/spec/shell.md, Install);
  // the desktop app has Updates and storage in its place (docs/spec/desktop.md).
  let InstallDialog = $state<Component>()
  $effect(() => {
    if (!install.open || InstallDialog) return
    ;(platform.app === 'desktop'
      ? import('./components/AppUpdatesDialog.svelte')
      : import('./components/InstallDialog.svelte')
    )
      .then((module) => (InstallDialog = module.default))
      .catch((error) => {
        installClosed()
        notify(() => t('installLoadFailed', { error: messageForError(error) }), true)
      })
  })

  // A page card's page, Other viewers or Batch convert, loads the first time it opens
  // (docs/spec/viewers.md, Shell; shell.md, Batch convert page).
  const pageLoaders: Record<HomePageId, () => Promise<{ default: unknown }>> = {
    viewers: () => import('./components/ViewersPage.svelte'),
    convert: () => import('./components/ConvertPage.svelte'),
  }
  let pages = $state<Partial<Record<HomePageId, Component<{ query?: string }>>>>({})
  $effect(() => {
    const id = ui.page
    if (!id || pages[id]) return
    pageLoaders[id]()
      .then((module) => (pages[id] = module.default as Component<{ query?: string }>))
      .catch((error) => {
        ui.page = undefined
        notify(() => t('openFailed', { error: messageForError(error) }), true)
      })
  })
  const HomePage = $derived(ui.page && pages[ui.page])

  // The music library loads the first time it opens (docs/spec/music-library.md, Shell).
  // the SVG assets dialog (svg-editor.md, SVG assets), loaded when it first opens
  let SvgAssetsDialog = $state<Component>()
  $effect(() => {
    if (!FEATURE_SVG || !ui.svgAssets || SvgAssetsDialog) return
    import('./components/SvgAssetsDialog.svelte')
      .then((module) => (SvgAssetsDialog = module.default))
      .catch(() => (ui.svgAssets = false))
  })
  let MusicLibraryHost = $state<Component>()
  $effect(() => {
    if (!musicLibrary.open || MusicLibraryHost) return
    import('./components/MusicLibraryHost.svelte')
      .then((module) => (MusicLibraryHost = module.default))
      .catch((error) => {
        musicLibrary.open = false
        notify(() => t('musicLibraryLoadFailed', { error: messageForError(error) }), true)
      })
  })

  $effect(() => {
    const tab = activeTab()
    // "Report.docx · GladOffice Document" (docs/spec/shell.md, Page title and tooltip)
    document.title = tab
      ? pageTitle(tab.title, tab.dirty, t(kindKey(tab.kind, tab.docKind)))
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
    const message = { type: 'ai', available: ai.available, pictures: ai.pictures } as const
    untrack(() => broadcast(message))
  })
  // annotate mode is offered while an outside AI is connected (docs/spec/ai.md, Annotate for AI)
  $effect(() => {
    const message: ShellToEditor = { type: 'outside-ai', names: [...pageBridge.clients] }
    untrack(() => broadcast(message))
  })

  // What each File menu offers (docs/spec/shell.md, New and Open with): every editor frame
  // hears its own tab's; the editors in this page share one File menu state, the active tab's.
  $effect(() => {
    for (const tab of workspace.tabs) {
      if (!tab.mounted) continue
      const message: ShellToEditor = { type: 'file-menu', ...fileMenuState(tab) }
      untrack(() => tab.send(message))
    }
  })
  $effect(() => {
    const tab = activeTab()
    const offer = tab ? fileMenuState(tab) : { fromTemplate: false, openWith: [] }
    globalThis.gladofficeFileMenu = { app: !!platform.app, ...offer }
  })

  /** Back, Forward or an edited address: a tab, Home, or a template link on Home. */
  function followHash(): void {
    const route = readHashRoute(location.hash)
    // the Install dialog shows over Home; any other address closes it (shell.md, Install › Address)
    if (followInstallRoute(location.hash) || followDialogRoute(route)) {
      activate('home', false)
      return
    }
    // a page card's page shows in Home's place (docs/spec/shell.md, Batch convert page)
    const page = homePageRoute(route)
    if (page) {
      activate('home', false)
      ui.page = page
      ui.pageQuery = convertQuery(location.hash, location.search)
      const plain = addressWithoutConvertQuery(location.href)
      if (plain !== undefined) history.replaceState(history.state, '', plain)
      return
    }
    ui.page = undefined
    // the music library shows over whatever is in front (docs/spec/music-library.md, Shell)
    if (followMusicLibraryRoute(location.hash, `#/${workspace.active}`)) return
    // the motion showcase's address opens its documents (docs/spec/motion.md, 9.15)
    const showcase = showcaseRoute(route)
    if (showcase) {
      void import('./lib/showcase').then((m) => m.openMotionShowcase(showcase.key))
      return
    }
    // a new link makes a document (docs/spec/shell.md, New links)
    const created = newRoute(route)
    if (created) {
      void import('./lib/new-link.svelte').then((m) => m.openNewLink(created.target))
      return
    }
    const link = templateRoute(route)
    if (link) ui.templateLink = link
    activate(link ? 'home' : route, false)
  }

  function keydown(event: KeyboardEvent): void {
    // an editor that handled the key itself (Code's own Ctrl+P) wins
    if (!(event.metaKey || event.ctrlKey) || event.altKey || event.defaultPrevented) return
    const key = event.key.toLowerCase()
    const tab = activeTab()
    if (key === 'o') {
      event.preventDefault()
      void openFiles()
    } else if (key === 's' && tab) {
      event.preventDefault()
      void saveTab(tab, event.shiftKey)
    } else if (key === 'p' && !event.shiftKey && tab) {
      // the active editor prints, not the shell
      event.preventDefault()
      tab.send({ type: 'print' })
    } else if (key === 'k') {
      event.preventDefault()
      ui.paletteOpen = true
    } else if (key === 'n' && !event.shiftKey && platform.app && tab) {
      // File › New's key, which only the app receives (docs/spec/shell.md, Keys a browser keeps)
      event.preventDefault()
      void fileMenuNew(tab, false)
    }
  }
</script>

<svelte:window onkeydown={keydown} onhashchange={followHash} />

<Header onAiSettings={() => (ui.aiOpen = true)} onAbout={() => (ui.aboutOpen = true)} />
<!-- After the header: on phones the notices are a strip above the editor (styles.css) -->
<Notices />
<div class="workspace-body">
  <main id="panels">
    <!-- docs/spec/quality.md, Bug reports: a broken Home never takes the editors with it -->
    <CrashBoundary hidden={workspace.active !== 'home'}><Home /></CrashBoundary>
    {#if HomePage && workspace.active === 'home'}<HomePage query={ui.pageQuery} />{/if}
    <!-- in the order tabs were opened: a moved frame would reload its editor -->
    {#each panelOrder() as tab (tab.id)}
      <EditorPanel {tab} />
    {/each}
  </main>
  {#if AgentDock}<AgentDock onAiSettings={() => (ui.aiOpen = true)} />{/if}
</div>
<DropOverlay />
<Dialogs />
<AiDialog bind:open={ui.aiOpen} />
<AboutDialog bind:open={ui.aboutOpen} />
{#if InstallDialog}<InstallDialog />{/if}
{#if MusicLibraryHost && musicLibrary.open}<MusicLibraryHost />{/if}
{#if SvgAssetsDialog && ui.svgAssets}<SvgAssetsDialog />{/if}
<CommandPalette bind:open={ui.paletteOpen} onAiSettings={() => (ui.aiOpen = true)} />

<style>
  .workspace-body {
    display: flex;
    flex: 1;
    min-height: 0;
  }
  .workspace-body > :global(#panels) {
    min-width: 0;
  }
</style>
