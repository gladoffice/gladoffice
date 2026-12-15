// SPDX-License-Identifier: Apache-2.0
import '@gladoffice/platform/trusted-types-default'
import './settings/migrate-on-startup'
// next, before any request: the page's connect-src (architecture.md, Connections narrowed at startup)
import './connect-meta'
// next, before any editor module: zod must not probe for code from strings when an editor defines its schemas
import './zod-jitless'
import { mount } from 'svelte'
import { localPrefs } from '@gladoffice/platform/local-pref'
import { pageRunner } from '@gladoffice/office-convert/frame'
// the package formats a folder save asks, each loaded on its first save (docs/spec/gladdoc.md)
import './package-formats'
import '@gladoffice/ui/tokens.css'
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
import App from './App.svelte'
import { musicLibraryParams, readHashRoute, showcaseRoute, templateRoute } from './file-kind'
import { libraryLinkAddress, newRoute } from './new-links'
import { parseLibraryAddress } from './libraries'
import { setLanguage, t } from './i18n/runtime.svelte'
import { applyDocumentLanguage, resolveLanguage, storeLanguage } from './language'
import { addressWithoutDeepLink, readDeepLink } from './deep-links'
import { notify } from './lib/notices.svelte'
import { followDialogRoute, homePageRoute, ui } from './lib/ui.svelte'
import { addressWithoutConvertQuery, convertQuery } from './convert-route'
import { followMusicLibraryRoute } from './lib/music-library.svelte'
import { followLibraryRoute } from './lib/libraries.svelte'
import { followInstallRoute, install, watchInstall } from './lib/install.svelte'
import { startErrorReports } from './lib/bug-report'
import {
  activeTab,
  ai,
  confirmReload,
  hasUnsavedWork,
  prepareReload,
  openFile,
  openFromSystem,
  restoreSession,
  startWorkspace,
  workspace,
} from './lib/workspace.svelte'
import { startIdlePrefetch } from './prefetch'
import { readOfflineMode } from './offline-pref'
import { resumesFullDownload } from './install'
import { askFirstRunIfUnanswered, followUpdates } from './lib/update-prompts.svelte'
import {
  appCommand,
  desktopBridgeChannel,
  onDesktopOpen,
  onQuickBarOpenRecent,
  onWindowCloseRequested,
  platform,
  setDialogHost,
  type BrowserFileHandle,
} from '@gladoffice/platform'
import { askConfirm } from './lib/dialogs.svelte'
import { version } from './brand'
import { registerServiceWorker, takeNewestWorker } from './service-worker'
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
import { nextPaint } from '@gladoffice/platform/yield-to-main'
import { followMotionLevel } from '@gladoffice/platform/motion-level'
import { migrateStoredAiConfiguration } from './settings/stored-keys'

// the shared converter runner, owned by the shell before any editor iframe imports the converter
pageRunner()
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
// Strings load before anything renders; English needs no extra request.
const [language] = await Promise.all([
  setLanguage(deepLink.lang ?? resolveLanguage()),
  platform.keychain ? undefined : migrateStoredAiConfiguration(platform.settings),
])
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
// Links to routes), the libraries' search in any language (libraries.md, 9) and the icons'
// hover motion (shell.md, Icon hover motion)
setTimeout(() => {
  void import('./middle-click').then((module) => module.followMiddleClicks())
  void import('./library-search').then((module) => module.provideLibrarySearch())
  void import('./icon-motion')
}, 500)
// an editor's question or message is the shell's own dialog, in every mode (shell.md, UI consistency)
setDialogHost({
  confirm: (message) => askConfirm({ message, confirm: t('ok') }),
  alert: async (message, title) =>
    void (await askConfirm({
      message,
      confirm: t('ok'),
      alone: true,
      ...(title ? { title } : {}),
    })),
})
// the desktop app's endpoint: the bridge loads on the app's first mail
if (platform.app === 'desktop')
  void listenForDesktopBridge(desktopBridgeChannel(), (channel) =>
    import('./lib/page-bridge.svelte').then((bridge) => bridge.loadDesktopBridge(channel)),
  ).catch((error: unknown) => console.error('GladOffice could not start the bridge', error))

registerServiceWorker(
  (apply) =>
    notify(
      () => t('updateReady'),
      false,
      {
        label: () => t('reload'),
        run: () => {
          void confirmReload().then(async (yes) => {
            if (yes) await prepareReload().then(apply)
          })
        },
      },
      { key: 'new-release' },
    ),
  (error) =>
    notify(
      () => (error === undefined ? t('offlineCacheFull') : t('offlineCacheFailed', { error })),
      true,
    ),
  platform.app,
)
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
      void import('./lib/offline-mode.svelte').then(({ startFullDownload }) => startFullDownload()),
  )

// A window opened before a release asks for lazy chunks the release removed
// (docs/spec/architecture.md, A release removes the previous release's lazy chunks).
// The recovery copies come after the worker's takeover, so they hold edits made meanwhile.
const reloadNow = () =>
  void prepareReload()
    .catch(() => undefined)
    .then(() => location.reload())
const reloadForNewRelease = () =>
  void takeNewestWorker()
    .catch(() => undefined)
    .then(reloadNow)
const onStaleChunk = staleChunkHandler({
  build: `${version} ${new URL(import.meta.url).pathname}`,
  storage: sessionStore(),
  dirty: hasUnsavedWork,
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
  offer: () =>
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
    ),
})
watchFailedChunks(window, () => void onStaleChunk())
window.addEventListener(STALE_BUILD_EVENT, onStaleChunk)

// Loaded after first paint: the shell bundle never carries the AI client.
void import('@gladoffice/ai-web/settings')
  .then(
    ({
      gateProvider,
      getConfiguration,
      modelReadsPictures,
      noEndpoint,
      onConfigurationChange,
      rereadStored,
      usableConfiguration,
    }) => {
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
if (startupPage) {
  ui.page = startupPage
  ui.pageQuery = startupPageQuery
}
void restoreSession(
  startupDialog ||
    startupLink ||
    startupShowcase ||
    startupMusicLibrary ||
    startupLibrary ||
    startupPage ||
    startupNew ||
    deepLink.template ||
    deepLink.format
    ? 'home'
    : startupRoute,
).then(() => {
  // after Home's heading has painted (docs/spec/shell.md, Home › Heading first)
  if (startupNew)
    void nextPaint()
      .then(() => import('./lib/new-link.svelte'))
      .then((m) => m.openNewLink(startupNew.target))
  const template = deepLink.template
  if (template) void import('./lib/new-link.svelte').then((m) => m.openTemplateLink(template))
  // a blank format (in a style), unless a template was named: one document, never two
  const { format, style } = deepLink
  if (format && !template)
    void import('./lib/new-link.svelte').then((m) => m.openFormatLink(format, style))
  if (startupShowcase)
    void import('./lib/showcase').then((m) => m.openMotionShowcase(startupShowcase.key))
})

if (platform.app === 'desktop') {
  void onDesktopOpen(openFromSystem)
  // a recent file the quick bar picked opens here (desktop-electron.md, The quick bar window):
  // the one it picked before this page listened, then each later one
  const openRecent = (id: string | null) =>
    id &&
    void platform.files.get(id).then((file) => {
      if (file) void openFile(file)
    })
  onQuickBarOpenRecent(openRecent)
  void appCommand<string | null>('quickbar_recent').then(openRecent, () => undefined)
}
// the default Region follows the system's regional format (shell.md, Settings › Region)
if (platform.app === 'desktop')
  void Promise.all([
    appCommand<string | null>('system_region'),
    import('@gladoffice/platform/region'),
  ]).then(
    ([locale, regions]) => regions.learnSystemRegion(locale),
    () => undefined,
  )
// any close of the window asks about unsaved changes, then waits for a git version a save is
// still making (desktop-electron.md, Unsaved changes on close; git-folder.md, Saving)
if (platform.app === 'desktop')
  void onWindowCloseRequested(
    async () =>
      platform.gitFolder && import('./git-folder/shell').then((git) => git.versionsSettled()),
    () => import('./lib/workspace/close-window').then((close) => close.closeUnsavedTabs()),
  ).catch((error: unknown) => console.error('GladOffice could not hold the window close', error))
// the app's own update checks (docs/spec/desktop.md, Updates), and the first-run question
// until it is answered (docs/spec/desktop-electron.md, First run)
if (platform.app === 'desktop') {
  askFirstRunIfUnanswered().catch((error: unknown) =>
    console.error('GladOffice could not read the update setting', error),
  )
  void followUpdates(({ key, version, button }) =>
    notify(
      () => t(key, { version: version ?? '' }),
      false,
      button && {
        label: () => t(button.key),
        run: () =>
          void import('./lib/desktop-updates').then((m) => m.runUpdateCommand(button.command)),
      },
    ),
  ).catch((error: unknown) => console.error('GladOffice could not follow updates', error))
}
;(
  window as Window & {
    launchQueue?: { setConsumer(consumer: (params: { files: BrowserFileHandle[] }) => void): void }
  }
).launchQueue?.setConsumer(({ files }) => void openFromSystem(files))
