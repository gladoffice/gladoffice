// SPDX-License-Identifier: Apache-2.0
// The desktop app's main process (docs/spec/desktop-electron.md): the window, the app's three
// schemes (the third for offline mode, desktop.md), the IPC gate in front of the addon, the system dialogs, the close guard, the
// window's state, launches and the rules that keep the page to its own origin.
import { writeFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import {
  BrowserWindow,
  Menu,
  MessageChannelMain,
  app,
  dialog,
  ipcMain,
  nativeTheme,
  protocol,
  screen,
  session,
  shell,
  utilityProcess,
  type IpcMainEvent,
  type IpcMainInvokeEvent,
} from 'electron'
import { autoUpdater } from 'electron-updater'
import { getAppCacheDir } from 'electron-updater/out/AppAdapter'
import { loadAddon, nativeFiles, type Addon, type Confirmation } from './addon'
import type { ComputeStart } from './compute'
import { ComputeHost } from './compute-host'
import { CloseGuard, FALLBACK_MS } from './close-guard'
import { answersPermission, guardedCommands } from './agent-guard'
import { choose, confirmAgents, dialogCommands } from './dialogs'
import { answer, makeGate, type Caller } from './gate'
import { asksToClose, debuggingSwitch, launchArgv } from './launch'
import { MenuPaste } from './menu-paste'
import { ContentEditor } from './content'
import { Publisher } from './publish'
import { quickBarLaunch } from './quickbar'
import { startQuickBar } from './quickbar-window'
import { desktopCsp, serveApp, serveContent } from './serve'
import {
  APP_ORIGIN,
  EmbedPreview,
  ExternalLinks,
  isAppDownload,
  isAppUrl,
  keepOnTheApp,
  mayLeave,
  ownOrigins,
  permissionAllowed,
  publishMayReach,
  signInMayReach,
  updaterMayReach,
  updateTrust,
} from './policy'
import { OFFLINE_SCHEME, OfflineStore, offlineUrl, type Tier } from './offline'
import { NO_PINS, readPins, type Pins } from './offline-pins'
import type { ScreenShare } from './screen-share'
import { shareScreen } from './screen-share-menu'
import { spellCommands, spellingNetwork, withoutSpelling } from './spell'
import { Updates, packageKind, releaseWithFeed, type Fetch, type Updater } from './updates'
import { PageRestarts } from './page-restarts'
import { PhoneRemote, type PhoneSlide, type PhoneState, type PhoneWords } from './phone-remote'
import { CloudSignIn, type SignInAsked } from './cloud-sign-in'
import { PresenterWindow } from './presenter-window'
import { followBarColor, windowFrame } from './window-buttons'
import { placeOn, readWindowState, writeWindowState } from './window-state'
import { words } from './words'

/** the apps' CSP with our own sites, made at build time (electron/build.mjs) */
declare const __GLADOFFICE_CSP__: string
/** apps/desktop/package.json's version, made at build time */
declare const __GLADOFFICE_VERSION__: string

const CSP = desktopCsp(__GLADOFFICE_CSP__)

// a packaged app answers no one who started it with a debugger (IPC calls, Launches)
if (app.isPackaged && debuggingSwitch(process.argv)) app.exit(1)

// a Wayland session registers the quick bar's shortcut through the desktop portal
if (process.platform === 'linux')
  app.commandLine.appendSwitch('enable-features', 'GlobalShortcutsPortal')

// Chromium's error reports (NEL, Report-To) go where a response's headers say, past every
// webRequest guard: a site behind Cloudflare would have the app call a.nel.cloudflare.com
app.commandLine.appendSwitch('disable-features', 'NetworkErrorLogging,Reporting')

// before `ready`, as Electron requires; `standard` gives the schemes real origins, `secure`
// makes them trustworthy, which cross-origin isolation and WebCodecs need
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
      codeCache: true,
    },
  },
  {
    scheme: 'gladoffice-content',
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true },
  },
  {
    scheme: OFFLINE_SCHEME,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
])

// kept in a packaged app: the launch check (scripts/launch-check.mjs) starts the package
// with a folder of its own
if (process.env.GLADOFFICE_USER_DATA) app.setPath('userData', process.env.GLADOFFICE_USER_DATA)

// out/main.cjs sits four folders below the repository in a development run
const desktop = join(__dirname, '../..')
const repo = join(desktop, '../..')
const folders = app.isPackaged
  ? { app: join(app.getAppPath(), 'dist'), content: join(app.getAppPath(), 'dist-usercontent') }
  : {
      app: process.env.GLADOFFICE_DIST ?? join(repo, 'dist'),
      content: process.env.GLADOFFICE_CONTENT_DIST ?? join(repo, 'dist-usercontent'),
    }

// the addon's native_* functions run in their own process (The compute process)
function computeStart(): ComputeStart {
  const files = nativeFiles(app.isPackaged, process.resourcesPath, desktop)
  const userData = app.getPath('userData')
  return {
    addon: files.addon,
    folders: {
      config: userData,
      data: userData,
      cache: join(userData, 'native-cache'),
      web: folders.app,
      engine: files.engine,
      // where onnxruntime/ and the other bundled libraries are
      resources: app.isPackaged
        ? [process.resourcesPath]
        : (process.env.GLADOFFICE_NATIVE_RESOURCES ?? '').split(delimiter).filter(Boolean),
    },
  }
}

const compute = new ComputeHost(
  () =>
    utilityProcess.fork(join(__dirname, 'compute.cjs'), [JSON.stringify(computeStart())], {
      serviceName: 'GladOffice native compute',
    }),
  () => new MessageChannelMain(),
)

let window: BrowserWindow | null = null
let presenter: PresenterWindow | undefined
let addon: Addon | undefined
let updates: Updates | undefined
let offline: OfflineStore | undefined
/** the user's last click, tap, Enter or Space in the app window (agent-guard.ts) */
let lastInput = 0
const embeds = new EmbedPreview()
const menuPaste = new MenuPaste()
let agents: ReturnType<typeof guardedCommands> | undefined
let publisher: Publisher | undefined
let content: ContentEditor | undefined
let quickbar: ReturnType<typeof startQuickBar> | undefined
let share: ScreenShare<Electron.DesktopCapturerSource> | undefined
// a recent file the quick bar opens waits until the page asks for it (quickbar_recent)
let recent: { waiting: string | null; heard: boolean } = { waiting: null, heard: false }
const guard = new CloseGuard()
/** an installer asked for the window's next close (launch.ts, asksToClose) */
let installerAsks = false
let closeFallback: ReturnType<typeof setTimeout> | undefined
// macOS can hand files over before `ready`, when the addon is not loaded yet
const earlyFiles: string[] = []

const send = (event: string, payload: unknown) =>
  window?.webContents.send('gladoffice:event', event, payload)

/** a development run may name the one address the phone remote listens on (a test: 127.0.0.1) */
const phoneAddress = app.isPackaged ? undefined : process.env.GLADOFFICE_PHONE_ADDRESS
const phone = new PhoneRemote({
  send: (event) => send('phone-remote', event),
  addresses: phoneAddress ? () => [{ name: 'test', address: phoneAddress }] : undefined,
})
const cloudSignIn = new CloudSignIn((address) => shell.openExternal(address))
/** the main process ends the remote; the page's own stop needs no word */
const endPhone = () => {
  if (phone.stop()) send('phone-remote', 'stopped')
}

/**
 * Offline mode (desktop.md): the build's pinned list, or none in a build without the sites. A
 * development run may name a list and a server that stands in for the sites (a test).
 */
function startOffline(): { list: Promise<Pins>; store: OfflineStore } {
  const dev = (name: string) => (app.isPackaged ? undefined : process.env[name])
  const file = dev('GLADOFFICE_OFFLINE_LIST') ?? join(folders.app, 'desktop-offline.json')
  const dir = join(app.getPath('userData'), 'offline')
  // read in a worker thread while the window opens (desktop.md, Offline mode, The start)
  const list = readPins(file, dir, join(__dirname, 'offline-worker.cjs')).catch((error) => {
    console.warn('No offline list in this build: offline mode keeps nothing', error)
    return NO_PINS
  })
  const source = dev('GLADOFFICE_OFFLINE_SOURCE')
  const sites = list.then((read) => {
    const origins = new Set(read.origins)
    if (source) origins.add(new URL(source).origin)
    return origins
  })
  // downloads of their own, never in the page's cache, and only to the list's sites
  const network = withoutSpelling(session.fromPartition('offline-download', { cache: false }))
  network.webRequest.onBeforeRequest((details, callback) => {
    void sites.then((origins) => callback({ cancel: !origins.has(new URL(details.url).origin) }))
  })
  const store = new OfflineStore({
    dir,
    list,
    fetcher: ((url: string, init?: RequestInit) => network.fetch(url, init)) as typeof fetch,
    source: source ? (key) => source + key.slice('https://'.length) : undefined,
    onChange: (status) => send('offline-status', status),
  })
  return { list, store }
}

function mainWindow(): BrowserWindow {
  if (!window) throw new Error('The app window is closed.')
  return window
}

const windowState = () => join(app.getPath('userData'), 'window-state.json')
const spellingFile = () => join(app.getPath('userData'), 'spelling.json')

function caller(event: IpcMainEvent | IpcMainInvokeEvent): Caller {
  const frame = event.senderFrame
  return {
    mainWindow: !!window && event.sender === window.webContents,
    origin: frame?.origin,
  }
}

function createWindow(): void {
  const state = readWindowState(windowState())
  const areas = screen.getAllDisplays().map((display) => display.workArea)
  window = new BrowserWindow({
    ...placeOn(state, areas),
    minWidth: 720,
    minHeight: 480,
    title: 'GladOffice',
    // the page draws the title bar
    ...windowFrame(process.platform, nativeTheme),
    show: false,
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      nodeIntegrationInSubFrames: false,
      webSecurity: true,
      // the system's checker on Windows and macOS; on Linux our own dictionaries (spell.ts)
      spellcheck: true,
    },
  })
  // nothing of the app uses WebRTC, and no content policy stops a file's own script from it
  window.webContents.setWebRTCIPHandlingPolicy('disable_non_proxied_udp')
  const current = window
  presenter = new PresenterWindow(current, screen, endPhone)
  followBarColor(current, process.platform, nativeTheme)
  if (state.maximized) current.maximize()
  if (state.fullScreen) current.setFullScreen(true)
  current.once('ready-to-show', () => current.show())
  const maximized = () => send('window-maximized', current.isMaximized())
  current.on('maximize', maximized)
  current.on('unmaximize', maximized)
  current.on('close', (event) => {
    const place = {
      ...current.getNormalBounds(),
      maximized: current.isMaximized(),
      fullScreen: current.isFullScreen(),
    }
    // closed while the slides fill the other screen: the place the window left for them
    writeWindowState(windowState(), presenter?.home ?? place)
    const held = guard.request(installerAsks)
    if (!installerAsks) updates?.giveWay(false)
    installerAsks = false
    if (held === 'pass') return
    event.preventDefault()
    // a close from the taskbar or the Dock may come to a minimised window, whose question
    // nobody would see
    if (current.isMinimized()) current.restore()
    current.focus()
    if (held === 'held') return
    send('close-requested', null)
    if (held === 'ask') return
    // a hung page never answers
    clearTimeout(closeFallback)
    closeFallback = setTimeout(() => current.isDestroyed() || current.destroy(), FALLBACK_MS)
  })
  current.on('closed', () => {
    window = null
    endPhone()
    publisher?.cancel()
    content?.close()
    // a hidden quick bar would keep the app running with no window to show
    quickbar?.destroy()
  })
  // files opened from now on wait until the new page asks for them
  const pageLoading = () => {
    recent.heard = false
    guard.pageLoading()
    embeds.end()
    share?.stop()
    menuPaste.pageLoading()
    addon?.pageLoading()
    agents?.pageLoading()
    // its progress and its answer would reach no one
    publisher?.cancel()
    content?.close()
    compute.pageLoading()
    endPhone()
    presenter?.close()
  }
  current.webContents.on('did-start-navigation', (details) => {
    if (details.isMainFrame && !details.isSameDocument) pageLoading()
  })
  // a first page that cannot load would leave a hidden window holding the single-instance
  // lock; ERR_ABORTED is only the page moving on to another address, and a page whose
  // process died opens again below
  const load = () =>
    current.loadURL(`${APP_ORIGIN}/`).catch((error: { code?: string }) => {
      if (error.code === 'ERR_ABORTED' || current.isDestroyed()) return
      if (!current.webContents.isCrashed() && !current.isVisible()) failedStart(error)
    })
  const restarts = new PageRestarts()
  // the page draws the window's buttons: without it the window can neither be used nor closed
  current.webContents.on('render-process-gone', (_, { reason }) => {
    console.error(`GladOffice: the page's process ended (${reason})`)
    pageLoading()
    // the close the dead page was asked about goes with it
    clearTimeout(closeFallback)
    // not inside the event: Chromium is still taking the dead page down
    setImmediate(() => void reopen())
  })
  async function reopen(): Promise<void> {
    if (current.isDestroyed()) return
    if (!restarts.unasked(Date.now())) {
      const word = words(app.getLocale())
      current.show()
      const answer = await choose(dialog, current, {
        title: 'GladOffice',
        message: word('pageStopped'),
        buttons: [word('tryAgain'), word('close')],
        cancelId: 0,
      })
      if (current.isDestroyed()) return
      if (answer === 1) return current.destroy()
    }
    void load()
  }
  void load()
}

function protect({ list, store }: ReturnType<typeof startOffline>): void {
  const ses = session.defaultSession
  // spelling's dictionaries are set up with its commands (spell.ts), before the window opens
  // the guard behind every rule: whatever Chromium or the page asks for, only our own sites,
  // and an embed's own site after Preview, are reached (AGENTS.md, No third-party requests)
  const own = ownOrigins(CSP)
  const refused = new Set<string>()
  let read: Pins | undefined
  void list.then((loaded) => (read = loaded))
  ses.webRequest.onBeforeRequest((details, callback) => {
    const request = { ...details, frameOrigin: details.frame?.origin }
    // a request to one of our sites before the list is read waits for it
    if (!read && /^https:/.test(details.url))
      return void list.then(() => callback(guardRequest(request)))
    callback(guardRequest(request))
  })
  function guardRequest(
    request: Parameters<typeof mayLeave>[1] & { method: string },
  ): Electron.CallbackResponse {
    const kept = request.method === 'GET' && read && offlineUrl(read, request.url)
    if (kept) return { redirectURL: kept }
    if (store.noNetwork && /^(https?|wss?):/.test(request.url)) return { cancel: true }
    const leaves = mayLeave(own, request, embeds.site)
    const host = new URL(request.url).host
    if (!leaves && !refused.has(host)) {
      refused.add(host)
      console.warn(`Refused a request to ${host} (no third-party requests)`)
    }
    return { cancel: !leaves }
  }
  // an embed or a content frame never saves a file through Chromium's own dialog
  ses.on('will-download', (event, item) => {
    if (!isAppDownload(item.getURL())) event.preventDefault()
  })
  app.on('web-contents-created', (_, contents) => {
    keepOnTheApp(contents)
    const links = new ExternalLinks()
    contents.on('input-event', (_, input) => {
      if (!answersPermission(input)) return
      links.input(Date.now())
      if (contents === window?.webContents) lastInput = Date.now()
    })
    contents.setWindowOpenHandler((asked) => {
      const options = contents === window?.webContents && presenter?.options(asked)
      if (options) return { action: 'allow', overrideBrowserWindowOptions: options }
      const { url } = asked
      if (links.mayOpen(url, Date.now()))
        shell.openExternal(url).catch((error: unknown) => console.warn(`Not opened: ${url}`, error))
      return { action: 'deny' }
    })
  })
  ses.setPermissionCheckHandler((_, permission, origin, details) =>
    permissionAllowed(permission, origin, details.mediaType ? [details.mediaType] : []),
  )
  ses.setPermissionRequestHandler((contents, permission, callback, details) => {
    if (permission === 'clipboard-read') {
      const focused = contents === window?.webContents && !!window?.isFocused()
      const app = isAppUrl(details.requestingUrl)
      return callback(menuPaste.mayRead({ app, focused }, Date.now()))
    }
    const media = 'mediaTypes' in details ? (details.mediaTypes ?? []) : []
    const allowed = permissionAllowed(permission, details.requestingUrl, media)
    if (allowed && permission === 'fullscreen' && contents === window?.webContents)
      presenter?.fullScreen()
    callback(allowed)
  })
}

function optionalPath(name: 'documents' | 'home'): string | null {
  try {
    return app.getPath(name)
  } catch {
    return null
  }
}

const installedAs = packageKind(
  process.platform,
  app.isPackaged,
  process.env,
  process.resourcesPath,
)

function startAddon(): Addon {
  const files = nativeFiles(app.isPackaged, process.resourcesPath, desktop)
  const loaded = loadAddon(files.addon)
  const userData = app.getPath('userData')
  loaded.start(
    {
      config: userData,
      data: userData,
      cache: join(userData, 'native-cache'),
      documents: optionalPath('documents'),
      home: optionalPath('home'),
      resources: [process.resourcesPath],
      web: folders.app,
      engine: files.engine,
    },
    __GLADOFFICE_VERSION__,
    installedAs,
    join(userData, 'Cache'),
    ({ event, payload }) => {
      agents?.heard(event, payload)
      send(event, payload)
    },
    (text) => confirmAgents(dialog, window, text),
  )
  return loaded
}

const { feed, key: updateKey } = updateTrust(app.isPackaged, process.env)

/** electron-updater's folder in the system's cache folder (app-update.yml, in a package) */
const UPDATER_CACHE = 'gladoffice-updater'

function electronUpdater(fetch: Fetch): Updater {
  autoUpdater.autoDownload = false
  autoUpdater.autoInstallOnAppQuit = false
  if (!app.isPackaged) {
    // a development run has no app-update.yml, where electron-updater reads its cache
    // folder's name
    const config = join(app.getPath('userData'), 'dev-app-update.yml')
    writeFileSync(config, `updaterCacheDirName: ${UPDATER_CACHE}\n`)
    autoUpdater.updateConfigPath = config
    autoUpdater.forceDevUpdateConfig = true
  }
  const updater = autoUpdater as unknown as Updater
  if (feed) {
    autoUpdater.setFeedURL({ provider: 'generic', url: feed })
    return updater
  }
  return {
    // each check points electron-updater at the newest release with this system's feed
    checkForUpdates: async () => {
      const release = await releaseWithFeed(process.platform, __GLADOFFICE_VERSION__, fetch)
      if (!release) return null
      // no feed to read (updates.ts, feedFile); the addon tells whether the version is newer
      if (process.platform === 'darwin') return { isUpdateAvailable: true, updateInfo: release }
      // GitHub serves release assets without multi-range requests, as electron-updater's
      // GitHub provider knows
      autoUpdater.setFeedURL({
        provider: 'generic',
        url: release.url,
        useMultipleRangeRequest: false,
      })
      const found = await updater.checkForUpdates()
      // a feed must offer its own release's version, never another one's package
      if (found && found.updateInfo.version !== release.version)
        throw new Error(`the feed of ${release.version} offers ${found.updateInfo.version}`)
      return found
    },
    downloadUpdate: () => updater.downloadUpdate(),
    install: (isSilent, isForceRunAfter) => updater.install(isSilent, isForceRunAfter),
  }
}

function startUpdates(native: Addon): Updates {
  // electron-updater's own session, guarded as the default one is (Updates, request guard)
  const network = withoutSpelling(session.fromPartition('electron-updater', { cache: false }))
  let updater: Updater | undefined
  const started = new Updates({
    addon: native,
    updater: () => (updater ??= electronUpdater((url, init) => network.fetch(url, init))),
    send: (status) => send('update-status', status),
    fetchSignature: async (url) => {
      const response = await network.fetch(url)
      if (!response.ok) throw new Error(`${response.status} ${response.statusText}`)
      return new Uint8Array(await response.arrayBuffer())
    },
    quit: () => app.quit(),
    feed,
    key: updateKey,
    cache: join(getAppCacheDir(), UPDATER_CACHE),
    appImage: installedAs === 'appimage' ? process.env.APPIMAGE : undefined,
  })
  network.webRequest.onBeforeRequest((details, callback) => {
    const allowed = updaterMayReach(details.url, started, offline, feed)
    if (!allowed) console.warn(`Refused an update request to ${details.url.slice(0, 200)}`)
    callback({ cancel: !allowed })
  })
  started.start()
  return started
}

/** Publish and the content of what was published: one session, one token for GitHub */
function startPublisher(native: Addon): { publisher: Publisher; content: ContentEditor } {
  const network = withoutSpelling(session.fromPartition('publish-site', { cache: false }))
  const shared = {
    fetch: ((url: string, init?: RequestInit) => network.fetch(url, init)) as typeof fetch,
    noNetwork: () => !!offline?.noNetwork,
    confirm: (text: Confirmation) => confirmAgents(dialog, window, text),
    language: () => app.getLocale(),
  }
  const publisher = new Publisher({
    ...shared,
    addon: native as unknown as ConstructorParameters<typeof Publisher>[0]['addon'],
    progress: (sent) => send('publish-progress', sent),
    open: (address) => shell.openExternal(address),
  })
  const { signIns } = publisher
  const content = new ContentEditor({ ...shared, tokens: signIns.keeper })
  publisher.onForget = () => content.close()
  network.webRequest.onBeforeRequest((details, callback) => {
    const allowed = publishMayReach(details, publisher, content) || signInMayReach(details, signIns)
    callback({ cancel: !allowed })
  })
  return { publisher, content }
}

function deliver(opened: unknown): void {
  if (opened) send('open-files', opened)
}

/** the main window in front, made first when the app ran for the quick bar alone */
function frontWindow(): void {
  if (!window) return createWindow()
  if (window.isMinimized()) window.restore()
  window.focus()
}

function startBar(native: Addon): ReturnType<typeof startQuickBar> {
  return startQuickBar({
    origin: APP_ORIGIN,
    preload: join(__dirname, 'quickbar-preload.cjs'),
    userData: app.getPath('userData'),
    ownFolders: [app.getPath('userData'), process.resourcesPath],
    downloads: () => app.getPath('downloads'),
    openPaths(paths) {
      // a new window's page asks for them (get_launch_files)
      const opened = native.launchFiles(paths)
      if (window) deliver(opened)
      frontWindow()
    },
    openRecent(id) {
      frontWindow()
      if (recent.heard) send('quickbar-open-recent', id)
      else recent.waiting = id
    },
    openApp: frontWindow,
    hasMainWindow: () => !!window,
  })
}

function serveCommands(
  native: Addon,
  updating: Updates,
  spelling: ReturnType<typeof spellCommands>,
): void {
  const guarded = (agents = guardedCommands({
    addon: native as unknown as Parameters<typeof guardedCommands>[0]['addon'],
    noNetwork: () => !!offline?.noNetwork,
    confirm: (text) => confirmAgents(dialog, window, text),
    choose: (text) => choose(dialog, window, text),
    answered: (agent, id) => send('agent-permission-answered', { agent, id }),
    language: () => app.getLocale(),
    lastInput: () => lastInput,
  }))
  ;({ publisher, content } = startPublisher(native))
  const electron = {
    ...dialogCommands(dialog, native, mainWindow, {
      home: optionalPath('home'),
      refusal: words(app.getLocale())('projectFolder'),
    }),
    ...guarded.commands,
    ...publisher.commands(),
    ...content.commands(),
    ...spelling,
    close_guard_arm: () => guard.arm(),
    // the page is asking about unsaved changes, for as long as the user takes
    close_guard_answered: () => {
      clearTimeout(closeFallback)
      guard.answered()
    },
    close_window_now: () => mainWindow().destroy(),
    window_minimize: () => mainWindow().minimize(),
    window_toggle_maximize: () => {
      const current = mainWindow()
      if (current.isMaximized()) current.unmaximize()
      else current.maximize()
    },
    window_close: () => mainWindow().close(),
    window_is_maximized: () => mainWindow().isMaximized(),
    clear_web_cache: () => session.defaultSession.clearCache(),
    embed_previewed: (frame: string | null) => embeds.start(frame, Date.now(), lastInput),
    embed_preview_ended: (id: number) => embeds.end(id),
    offline_status: () => offline?.status(),
    offline_download: (tier: Tier) => offline?.download(tier),
    offline_pause: () => offline?.pause(),
    offline_remove: () => offline?.remove(),
    offline_set_no_network: async (on: boolean) => {
      // before the save, which can fail (a full disk) while the switch is on in memory; one
      // still starting is stopped by agent_start's own check
      if (on) {
        guarded.stopAgents()
        endPhone()
        publisher?.cancel()
        content?.cancel()
      }
      spellingNetwork(session.defaultSession, !on)
      await offline?.setNoNetwork(on).catch((error: unknown) => {
        console.error('GladOffice: the offline setting was not saved', error)
        throw error
      })
    },
    updates_check: () => updating.check(false),
    updates_install: () => updating.install(native.updates_get().status),
    updates_open_download: () =>
      shell.openExternal(native.updatesDownloadUrl(native.updates_get().status.version)),
    // the page clears its own storage and reloads
    clear_app_data: async () => {
      quickbar?.forget()
      recent.waiting = null
      await publisher?.forgetAll()
      await native.clear_app_data()
      await session.defaultSession.clearStorageData()
      await session.defaultSession.clearCache()
      await offline?.remove()
      await offline?.setNoNetwork(false)
      spellingNetwork(session.defaultSession, true)
      updating.forget()
      await spelling.forget(app.getLocale())
    },
    quickbar_settings: () => quickbar?.settings(),
    quickbar_set_shortcut: (shortcut: string | null) => quickbar?.setShortcut(shortcut),
    quickbar_recent: () => {
      const waiting = recent.waiting
      recent = { waiting: null, heard: true }
      return waiting
    },
    phone_remote_start: (
      words: PhoneWords,
      slides: PhoneSlide[],
      state: PhoneState,
      address: string | null,
    ) => {
      if (offline?.noNetwork) throw new Error('offline')
      // in presenter view's window, or in this one for Present
      if (!presenter?.pressed() && Date.now() - lastInput > 5_000)
        throw new Error('Refused: the phone remote follows a press.')
      return phone.start(words, slides, state, address)
    },
    phone_remote_show: (state: PhoneState) => phone.show(state),
    phone_remote_picture: (slide: number, jpeg: Uint8Array) => phone.picture(slide, jpeg),
    phone_remote_stop: () => void phone.stop(),
    cloud_sign_in: (...asked: SignInAsked) => {
      if (offline?.noNetwork) throw new Error('offline')
      return cloudSignIn.start(...asked)
    },
    cloud_sign_in_cancel: (challenge: string) => cloudSignIn.cancel(challenge),
    screen_pointer_start: () => share?.start() ?? false,
    screen_pointer_stop: () => share?.stop() ?? [],
  }
  const gate = makeGate({ origin: APP_ORIGIN, addon: native, electron })
  ipcMain.handle('gladoffice:invoke', (event, command: unknown, args: unknown, body: unknown) =>
    answer(async () => gate(caller(event), command, args, body)),
  )
  ipcMain.on('gladoffice:dropped', (event, path: unknown) => {
    const from = caller(event)
    if (!from.mainWindow || from.origin !== APP_ORIGIN) return
    if (typeof path !== 'string' || path.length > 32_768) return
    // a throw in an ipcMain.on listener ends the main process with every open document
    try {
      native.fileDropped(path)
    } catch (error) {
      console.error('GladOffice could not grant a dropped file', error)
    }
  })
  ipcMain.on('gladoffice:menu-paste', (event) => {
    const from = caller(event)
    if (from.mainWindow && from.origin === APP_ORIGIN) menuPaste.click(Date.now())
    // sendSync waits for an answer
    event.returnValue = null
  })
  ipcMain.on('gladoffice:compute-port', (event, request: unknown) => {
    const from = caller(event)
    if (!from.mainWindow || from.origin !== APP_ORIGIN) return
    if (typeof request !== 'string') return
    try {
      event.sender.postMessage('gladoffice:compute-port', { request }, [compute.port()])
    } catch (error) {
      event.sender.send('gladoffice:compute-port', { request, error: String(error) })
    }
  })
}

if (!app.requestSingleInstanceLock() || asksToClose(process.argv)) {
  app.quit()
} else {
  // Explorer starts one launch per selected file, some while the first is still starting
  const earlyLaunches: [string[], string][] = []
  const launched = (argv: string[], cwd: string, native: Addon) => {
    if (asksToClose(argv)) {
      installerAsks = true
      updates?.giveWay(true)
      return app.quit()
    }
    const given = quickBarLaunch(launchArgv(argv, !app.isPackaged), cwd)
    if (given) return quickbar?.open(given)
    const opened = native.launchArgs(launchArgv(argv, !app.isPackaged), cwd)
    if (window) deliver(opened)
    frontWindow()
  }
  app.on('second-instance', (_, argv, cwd) => {
    if (addon) launched(argv, cwd, addon)
    else earlyLaunches.push([argv, cwd])
  })
  app.on('open-file', (event, path) => {
    event.preventDefault()
    if (!addon) return void earlyFiles.push(path)
    const opened = addon.launchFiles([path])
    if (window) deliver(opened)
    frontWindow()
  })
  // the Dock icon of an app running for the quick bar alone
  app.on('activate', () => addon && !window && createWindow())
  app.on('before-quit', () => presenter?.beforeQuit())
  app.on('window-all-closed', () => app.quit())
  app.on('quit', (_, exitCode) => {
    if (exitCode === 0) updates?.quitting()
  })
  let waited = false
  app.on('will-quit', (event) => {
    const written = waited ? undefined : publisher?.signIns.writing()
    if (written) {
      waited = true
      event.preventDefault()
      return void written.then(() => app.quit())
    }
    phone.stop()
    quickbar?.stop()
    compute.stop()
    addon?.shutdown()
  })
  void app
    .whenReady()
    .then(async () => {
      // before any other session is made: each starts loading a dictionary at once (spell.ts)
      const spelling = spellCommands(session.defaultSession, process.platform, spellingFile(), () =>
        send('spelling-changed', null),
      )
      protocol.handle('app', (request) => serveApp(folders.app, CSP, request))
      protocol.handle('gladoffice-content', (request) => serveContent(folders.content, request))
      const kept = startOffline()
      offline = kept.store
      protocol.handle(OFFLINE_SCHEME, (request) => kept.store.serve(request))
      // the no-network switch holds from the first request
      await kept.store.switchRead
      spellingNetwork(session.defaultSession, !kept.store.noNetwork)
      protect(kept)
      share = shareScreen(session.defaultSession, mainWindow)
      // a dictionary that arrives after the tabs asked: their answers were "accepted"
      session.defaultSession.on('spellcheck-dictionary-initialized', () =>
        send('spelling-changed', null),
      )
      session.defaultSession.on('spellcheck-dictionary-download-failure', (_, language) =>
        spelling.downloadFailed(language),
      )
      spelling.resume()
      // the page has its own menus and shortcuts: Electron's default menu would add Reload and
      // DevTools (kept in a development run). macOS keeps the app and Edit menus, which its
      // copy and paste shortcuts need.
      if (app.isPackaged)
        Menu.setApplicationMenu(
          process.platform === 'darwin'
            ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }])
            : null,
        )
      addon = startAddon()
      updates = startUpdates(addon)
      quickbar = startBar(addon)
      quickbar.registerShortcut()
      serveCommands(addon, updates, spelling)
      const argv = launchArgv(process.argv, !app.isPackaged)
      // a quick bar launch opens the bar alone (desktop.md, Quick bar)
      const given = quickBarLaunch(argv, process.cwd())
      // the others are queued until the page asks (get_launch_files)
      if (!given) addon.launchArgs(argv, process.cwd())
      const early = earlyFiles.splice(0)
      if (early.length) addon.launchFiles(early)
      if (given) quickbar.open(given)
      if (!given || early.length) createWindow()
      for (const [later, cwd] of earlyLaunches.splice(0)) launched(later, cwd, addon)
    })
    .catch(failedStart)
}

/**
 * A start that fails before the window exists says why and quits: otherwise the process
 * stays with no window and no message, as a package with its addon in the wrong place did.
 */
function failedStart(error: unknown): void {
  console.error('GladOffice could not start', error)
  dialog.showErrorBox(
    'GladOffice could not start',
    `${error instanceof Error ? error.message : String(error)}\n\nPlease reinstall GladOffice. If this keeps happening, report it with this message.`,
  )
  app.exit(1)
}
