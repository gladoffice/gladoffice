// SPDX-License-Identifier: Apache-2.0
import '@gladoffice/platform/trusted-types-default'
import './settings/migrate-on-startup'
// next, before any request: the page's connect-src (architecture.md, Connections narrowed at startup)
import './connect-meta'
// next, before any editor module: zod must not probe for code from strings when an editor defines its schemas
import '@gladoffice/platform/zod-jitless'
import { mount } from 'svelte'
import { localPrefs } from '@gladoffice/platform/local-pref'
import { ownPageRunner } from '@gladoffice/office-convert/page-runner'
import { setFolderWork, setPackageFormats } from '@gladoffice/platform/package-formats'
import '@gladoffice/ui/tokens.css'
// the UI fonts with the page, not in the tokens' chunk that every editor's first open counts
// (docs/spec/shell.md, One UI font); editor.html loads them in editor-runtime.ts
import '@gladoffice/ui/fonts/ui.css'
// the shared form controls and MenuSelect look for the shell and every editor mounted in the
// page (docs/spec/shell.md, UI consistency); Sheets, the one framed editor that uses them,
// inlines its own copy (apps/sheets/src/renderer/styles.css)
import '@gladoffice/ui/form-controls.css'
import '@gladoffice/ui/menu-select.css'
import '@gladoffice/ui/dialog-frame.css'
import './topbar.css'
import './site-footer.css'
import './dialog.css'
import './styles.css'
import './home.css'
import './panels.css'
import '@gladoffice/ui/reduced-motion.css'
import App from './App.svelte'
import { musicLibraryParams, readHashRoute, showcaseRoute, templateRoute } from './file-kind'
import { libraryLinkAddress, newRoute } from './new-links'
import { parseLibraryAddress } from './libraries'
import { setLanguage, t } from './i18n/runtime.svelte'
import { applyDocumentLanguage, resolveLanguage, storeLanguage } from './language'
import { addressWithoutDeepLink, readDeepLink } from './deep-links'
import { notify } from './lib/notices.svelte'
import { followDialogRoute, homePageRoute, showPage, ui } from './lib/ui.svelte'
import { addressWithoutConvertQuery, convertQuery } from './convert-route'
import { followMusicLibraryRoute } from './lib/music-library.svelte'
import { followLibraryRoute } from './lib/libraries.svelte'
import { followInstallRoute, install, watchInstall } from './lib/install.svelte'
import { startErrorReports } from './lib/bug-report'
import {
  activeTab,
  ai,
  confirmReload,
  localVersionsSettled,
  readyToReload,
  reloadRisksWork,
  openFromSystem,
  restoreSession,
  startWorkspace,
  workspace,
} from './lib/workspace.svelte'
import { startIdlePrefetch } from './prefetch'
import { LATE_PACKAGE_FORMATS } from './late-package-formats'
import { readOfflineMode } from './offline-pref'
import { resumesFullDownload } from './install'
import {
  onDesktopOpen,
  onWindowCloseRequested,
  platform,
  setCloudHost,
  setDialogHost,
  setSiteSend,
  type BrowserFileHandle,
} from '@gladoffice/platform'
import { cloudHere } from './cloud/here'
import { sentRoute } from './open-api/channel'
import { askConfirm } from './lib/dialogs.svelte'
import { version } from './brand'
import {
  servesBuild,
  sessionStore,
  STALE_BUILD_EVENT,
  staleChunkHandler,
  watchFailedChunks,
} from './stale-build'
import { listenForBridge, listenForDesktopBridge } from './page-bridge-listener'
import { applyStoredOnReturn, gateAppAi, settingsRefresh, setUsable } from './lib/ai-in-use.svelte'
import { startTitleBar } from './lib/title-bar.svelte'
import { updatePrompts } from './lib/update-prompts.svelte'
import { loadThemeReveal } from './lib/theme.svelte'
import { loadReportPage } from '@gladoffice/platform/error-report'
import { nextPaint } from '@gladoffice/platform/yield-to-main'
import { followMotionLevel } from '@gladoffice/platform/motion-level'
import { migrateStoredAiConfiguration } from './settings/stored-keys'
import { loadQuickBar } from './quickbar/load'

// The desktop quick bar's window loads this page as `?quickbar` (desktop.md, Quick bar and file
// manager menus) and gets the bar, not the shell. One page, so the bar takes no chunks of its
// own out of the shell's: as quickbar.html, a second entry, it put the shell's initial
// JavaScript over its 150 KB. This module's evaluation must still end: the bar's chunks import
// from the shell's entry chunk, which an await that never settles would hold forever.
if (new URLSearchParams(location.search).has('quickbar')) void loadQuickBar()
else {
  // the shared converter runner, owned by the shell before any editor iframe imports the converter
  ownPageRunner()
  // the formats a package folder asks (docs/spec/gladdoc.md, Ownership)
  setPackageFormats(LATE_PACKAGE_FORMATS)
  setFolderWork(() => import('./folder-work').then(({ folderWork }) => folderWork))
  // before anything awaits: Chromium offers its install prompt once, early
  watchInstall()
  startErrorReports(
    () => activeTab()?.kind,
    () => workspace.tabs.map((tab) => tab.title),
  )
  // a deep link's language and template (docs/spec/shell.md, Deep links), used once: they leave
  // the address before anything reads it, so a reload or Back never uses them again
  const deepLink = readDeepLink(location.search)
  const plainAddress = addressWithoutDeepLink(location.href)
  if (plainAddress !== undefined) history.replaceState(history.state, '', plainAddress)
  // saved as a choice in the language menu is (blocked storage still uses it for this visit)
  if (deepLink.lang) storeLanguage(deepLink.lang)
  // An outside AI's messages and the local agents (docs/spec/browser-bridge.md, Hop D): in a
  // browser the page listens before anything awaits, since the extension's content script says
  // `ext_ready` once, at document_idle; the bridge loads on the first message, once the shell
  // is up. The desktop app listens below; the mobile app has no bridge (docs/spec/mobile.md).
  let shellUp = () => {}
  const shellStarted = new Promise<void>((resolve) => (shellUp = resolve))
  if (!platform.app)
    listenForBridge(window, () =>
      shellStarted
        .then(() => import('./lib/page-bridge.svelte'))
        .then((bridge) => bridge.loadWindowBridge()),
    )
  // The shell never waits for browser storage: another window may be writing a very large recovery
  // copy, which holds up every read of it.
  const aiMoved = platform.keychain ? undefined : migrateStoredAiConfiguration(platform.settings)
  // Strings load before anything renders; English needs no extra request.
  const language = await setLanguage(deepLink.lang ?? resolveLanguage())
  // The address is read only now, in the task that mounts the shell (whose hashchange listener
  // follows every later change): one changed while the strings loaded had no listener and was
  // lost, the shell opening the address it had left (shell.md, Session recovery).

  // an old library new-link is its library's address (docs/spec/libraries.md, 1)
  const startupLibraryLink = libraryLinkAddress(location.hash)
  if (startupLibraryLink) history.replaceState(history.state, '', startupLibraryLink)
  const startupRoute = readHashRoute(location.hash)
  // `#/install` opens the Install dialog over Home (shell.md, Install › Address)
  const startupDialog = followInstallRoute(location.hash) || followDialogRoute(startupRoute)
  // a template link opens on Home, whatever tab the session had in front
  const startupLink = templateRoute(startupRoute)
  // the motion showcase's address opens its documents once the session is back (motion.md, 9.15)
  const startupShowcase = showcaseRoute(startupRoute)
  // the music library's address opens Home with the library over it (music-library.md, Shell)
  const startupMusicLibrary = musicLibraryParams(location.hash) !== undefined
  // so do the picture, SVG asset and sound libraries (libraries.md, 1)
  const startupLibrary = parseLibraryAddress(location.hash) !== undefined
  // a page card's address opens its page in Home's place (shell.md, Batch convert page); the
  // page's query may sit on the search, as a host redirect leaves it (conversions.md, 10.4)
  const startupPage = homePageRoute(startupRoute)
  const startupPageQuery = convertQuery(location.hash, location.search)
  const pageAddress = startupPage && addressWithoutConvertQuery(location.href)
  if (pageAddress !== undefined) history.replaceState(history.state, '', pageAddress)
  // a new link makes a document once the session is back (shell.md, New links)
  // a deep link's template wins over a new link's kind: one document, never two
  const startupNew = deepLink.template || deepLink.format ? undefined : newRoute(startupRoute)
  // a file another website sent, once the session is back too (open-api.md, 3): asked for once
  const startupSent = sentRoute(startupRoute)
  if (startupSent) history.replaceState(history.state, '', '#/home')
  applyDocumentLanguage(language)
  // the icons' hover motion plays only at full motion (shell.md, Icon hover motion)
  followMotionLevel()
  // the top bar is the title bar of the desktop app and the installed app (shell.md, Header)
  startTitleBar()
  const appRoot = document.querySelector('#app')!
  // the HTML's own first paint, replaced in the same task (shell.md, Home › Heading first)
  appRoot.replaceChildren()
  mount(App, { target: appRoot })
  startWorkspace()
  shellUp()
  // after the first paint, in one chunk: the app's rule for middle, Ctrl and ⌘ clicks (shell.md,
  // Links to routes), the libraries' search in any language (libraries.md, 9) and the bar's
  // icon motion and tab wheel (bar-extras.ts), the service worker's registration, and what a
  // later click needs at once: a bug report's text and the theme toggle's circle
  const serviceWorker = () => import('./service-worker')
  setTimeout(() => {
    void loadReportPage()
    void loadThemeReveal()
    void import('./middle-click').then((module) => module.followMiddleClicks())
    void import('./library-search').then((module) => module.provideLibrarySearch())
    void import('./bar-extras')
    void import('./components/CommandPalette.svelte')
    void serviceWorker().then(({ registerServiceWorker }) =>
      registerServiceWorker(
        function offer(apply: () => void) {
          notify(
            () => t('updateReady'),
            false,
            {
              label: () => t('reload'),
              run: () => {
                void confirmReload().then(async (yes) => {
                  if (!yes) return
                  if (await readyToReload()) apply()
                  else offer(apply)
                })
              },
            },
            { key: 'new-release' },
          )
        },
        (error) =>
          notify(
            () =>
              error === undefined ? t('offlineCacheFull') : t('offlineCacheFailed', { error }),
            true,
          ),
        platform.app,
      ),
    )
  }, 500)
  // an editor's question or message is the shell's own dialog, in every mode (shell.md, UI consistency)
  setDialogHost({
    confirm: (message, labels) =>
      askConfirm({
        message,
        confirm: labels?.confirm || t('ok'),
        ...(labels?.title ? { title: labels.title } : {}),
      }),
    alert: async (message, title) =>
      void (await askConfirm({
        message,
        confirm: t('ok'),
        alone: true,
        ...(title ? { title } : {}),
      })),
  })
  // a Drive file's handle reads and writes through the shell alone (docs/spec/cloud-storage.md)
  if (cloudHere)
    setCloudHost({
      read: async (...file) => (await import('./cloud/host')).read(...file),
      write: async (...file) => (await import('./cloud/host')).write(...file),
    })
  // and a file another website sent goes back through the page it came by (docs/spec/open-api.md)
  setSiteSend(async (...file) => (await import('./open-api/shell')).sendToSite(...file))
  // the desktop app's endpoint: the bridge loads on the app's first mail
  if (platform.app === 'desktop')
    void import('@gladoffice/platform/desktop-network')
      .then(({ desktopBridgeChannel }) =>
        listenForDesktopBridge(desktopBridgeChannel(), (channel) =>
          import('./lib/page-bridge.svelte').then((bridge) => bridge.loadDesktopBridge(channel)),
        ),
      )
      .catch((error: unknown) => console.error('GladOffice could not start the bridge', error))

  // a browser tab preloads the main editors after 10 s idle; an installed app prefetches
  // editors for offline use; the app shells prefetch nothing (shell.md, No editor before the first open)
  startIdlePrefetch(
    install.installed,
    {
      openKinds: () => workspace.tabs.map((tab) => tab.kind),
      opening: () => {
        const tab = activeTab()
        return !!tab && !tab.mounted && !tab.failure
      },
    },
    platform.app,
  )
  // the installed app with the full offline choice resumes its download while idle (shell.md,
  // Install); blocked storage reads as light
  if (
    resumesFullDownload({
      app: platform.app,
      standalone: install.installed,
      mode: readOfflineMode(localPrefs),
    })
  )
    requestAnimationFrame(
      () =>
        void import('./lib/offline-mode.svelte').then(({ startFullDownload }) =>
          startFullDownload(),
        ),
    )

  // A window opened before a release asks for lazy chunks the release removed
  // (docs/spec/architecture.md, A release removes the previous release's lazy chunks).
  // The recovery copies come after the worker's takeover, so they hold edits made meanwhile.
  const reloadNow = () =>
    void readyToReload().then((yes) => (yes ? location.reload() : offerReload()))
  // loaded after the first paint, as a rule long before a stale chunk; if its own load fails,
  // the reload goes on as when the takeover gives up
  const takeNewestWorker = () => serviceWorker().then((module) => module.takeNewestWorker())
  const reloadForNewRelease = () =>
    void takeNewestWorker()
      .catch(() => undefined)
      .then(reloadNow)
  const offerReload = () =>
    notify(
      () => t('newVersionReload'),
      false,
      {
        label: () => t('reload'),
        run: () => {
          void confirmReload().then((yes) => {
            if (yes) reloadForNewRelease()
          })
        },
      },
      { key: 'new-release' },
    )
  const onStaleChunk = staleChunkHandler({
    build: `${version} ${new URL(import.meta.url).pathname}`,
    storage: sessionStore(),
    dirty: reloadRisksWork,
    online: () => navigator.onLine,
    // past the service worker (it leaves a URL with a query to the network) and any cache
    release: () =>
      fetch(new URL(`./?release=${Date.now()}`, document.baseURI), { cache: 'no-store' })
        .then((answer) =>
          answer.ok ? answer.text().then((html) => !servesBuild(html, import.meta.url)) : undefined,
        )
        .catch(() => undefined),
    takeOver: () => takeNewestWorker(),
    reload: reloadNow,
    offer: offerReload,
  })
  watchFailedChunks(window, () => void onStaleChunk())
  window.addEventListener(STALE_BUILD_EVENT, onStaleChunk)

  // Loaded after first paint: the shell bundle never carries the AI client.
  void Promise.all([import('@gladoffice/ai-web/settings'), aiMoved])
    .then(
      ([
        {
          gateProvider,
          getConfiguration,
          modelReadsPictures,
          noEndpoint,
          onConfigurationChange,
          providerMakes,
          rereadStored,
          usableConfiguration,
        },
      ]) => {
        // an outside session still finishing its last call keeps the provider closed too
        // (docs/spec/ai.md, One AI at a time)
        gateAppAi(gateProvider)
        const configure = async () => {
          const configuration = await getConfiguration()
          ai.pictures = !configuration || modelReadsPictures(configuration) !== false
          // a local agent and copy prompt run the panel only (docs/spec/ai-acp.md,
          // docs/spec/ai-copy-prompt.md)
          ai.direct = !noEndpoint(configuration?.provider)
          // copy prompt keeps the direct controls, which copy a prompt instead (ai-copy-prompt.md, 5)
          ai.prompt = configuration?.provider === 'prompt'
          ai.makes = providerMakes(configuration)
          // only a usable configuration in use shows the assistant (docs/spec/ai.md,
          // Usable configuration; One AI at a time)
          return usableConfiguration(configuration)
        }
        const refresh = () => settingsRefresh(configure().then(setUsable, () => setUsable(false)))
        onConfigurationChange(refresh)
        refresh()
        applyStoredOnReturn(() => rereadStored().then(configure))
      },
    )
    .catch(() => {
      /* AI stays hidden if its settings cannot load. */
    })
  if (startupLink) ui.templateLink = startupLink
  if (startupMusicLibrary) followMusicLibraryRoute(location.hash)
  if (startupLibrary) followLibraryRoute(location.hash)
  if (startupPage) showPage(startupPage, startupRoute, startupPageQuery)
  void restoreSession(
    startupDialog ||
      startupLink ||
      startupShowcase ||
      startupMusicLibrary ||
      startupLibrary ||
      startupPage ||
      startupNew ||
      startupSent ||
      deepLink.template ||
      deepLink.format
      ? 'home'
      : startupRoute,
  ).then(() => {
    // after Home's heading has painted (docs/spec/shell.md, Home › Heading first)
    if (startupNew)
      void nextPaint()
        .then(() => import('./lib/open-link'))
        .then((m) => m.openNewLink(startupNew.target))
    const template = deepLink.template
    if (template) void import('./lib/open-link').then((m) => m.openTemplateLink(template))
    // a blank format (in a style), unless a template was named: one document, never two
    const { format, style } = deepLink
    if (format && !template)
      void import('./lib/open-link').then((m) => m.openFormatLink(format, style))
    if (startupSent) void import('./open-api/shell').then((m) => m.openSent(startupSent))
    if (startupShowcase)
      void import('./lib/showcase').then((m) => m.openMotionShowcase(startupShowcase.key))
  })

  if (platform.app === 'desktop') {
    void onDesktopOpen(openFromSystem)
    // the quick bar's recent files, the Region and the update checks
    void import('./lib/desktop-startup').then((m) => m.startDesktop(updatePrompts))
  }
  // any close of the window asks about unsaved changes, then waits for a version a save is
  // still making, local or git (desktop-electron.md, Unsaved changes on close; git-folder.md,
  // Saving; version-history.md, What is kept)
  if (platform.app === 'desktop')
    void onWindowCloseRequested(
      () =>
        Promise.all([
          localVersionsSettled(),
          platform.gitFolder && import('./git-folder/shell').then((git) => git.versionsSettled()),
        ]),
      () => import('./lib/workspace/close-window').then((close) => close.closeUnsavedTabs()),
    ).catch((error: unknown) => console.error('GladOffice could not hold the window close', error))
  ;(
    window as Window & {
      launchQueue?: {
        setConsumer(consumer: (params: { files: BrowserFileHandle[] }) => void): void
      }
    }
  ).launchQueue?.setConsumer(({ files }) => void openFromSystem(files))
}
