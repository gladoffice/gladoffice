// SPDX-License-Identifier: Apache-2.0
// The desktop app's main process (docs/spec/desktop-electron.md): the window, the app's two
// schemes, the window commands and the rules that keep the page to its own origin.
import { delimiter, join } from 'node:path'
import {
  BrowserWindow,
  MessageChannelMain,
  app,
  ipcMain,
  protocol,
  session,
  shell,
  utilityProcess,
} from 'electron'
import type { ComputeStart } from './compute'
import { ComputeHost } from './compute-host'
import { APP_HOST, desktopCsp, serveApp, serveContent } from './serve'

/** the apps' CSP with our own sites, made at build time (electron/build.mjs) */
declare const __GLADOFFICE_CSP__: string

const APP_ORIGIN = `app://${APP_HOST}`
const CSP = desktopCsp(__GLADOFFICE_CSP__)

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
])

if (process.env.GLADOFFICE_USER_DATA) app.setPath('userData', process.env.GLADOFFICE_USER_DATA)

// out/main.cjs sits four folders below the repository in a development run
const repo = join(__dirname, '../../../..')
const folders = app.isPackaged
  ? { app: join(app.getAppPath(), 'dist'), content: join(app.getAppPath(), 'dist-usercontent') }
  : {
      app: process.env.GLADOFFICE_DIST ?? join(repo, 'dist'),
      content: process.env.GLADOFFICE_CONTENT_DIST ?? join(repo, 'dist-usercontent'),
    }

const ADDON_FILE = {
  linux: 'libgladoffice_desktop_node.so',
  darwin: 'libgladoffice_desktop_node.dylib',
  win32: 'gladoffice_desktop_node.dll',
}[process.platform as 'linux' | 'darwin' | 'win32']
const ENGINE_FILE = process.platform === 'win32' ? 'gladoffice-engine.exe' : 'gladoffice-engine'
// a development run takes the addon and the engine from Cargo's debug build
const native = app.isPackaged
  ? process.resourcesPath
  : join(process.env.CARGO_TARGET_DIR ?? join(repo, 'apps/desktop/native/target'), 'debug')

function computeStart(): ComputeStart {
  const userData = app.getPath('userData')
  return {
    addon: (!app.isPackaged && process.env.GLADOFFICE_ADDON) || join(native, ADDON_FILE),
    folders: {
      config: userData,
      data: userData,
      cache: join(userData, 'native-cache'),
      web: folders.app,
      engine: join(native, ENGINE_FILE),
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

const PERMISSIONS = new Set(['clipboard-sanitized-write', 'fullscreen', 'local-fonts', 'media'])

let window: BrowserWindow | null = null

const WINDOW_COMMANDS: Record<string, (w: BrowserWindow) => unknown> = {
  window_minimize: (w) => w.minimize(),
  window_toggle_maximize: (w) => (w.isMaximized() ? w.unmaximize() : w.maximize()),
  window_close: (w) => w.close(),
  window_is_maximized: (w) => w.isMaximized(),
}

function isAppUrl(url: string): boolean {
  try {
    const { protocol, host } = new URL(url)
    return protocol === 'app:' && host === APP_HOST
  } catch {
    return false
  }
}

function createWindow(): void {
  window = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 720,
    minHeight: 480,
    title: 'GladOffice',
    // the page draws the title bar and its buttons (docs/spec/desktop.md, window frame)
    frame: false,
    show: false,
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      nodeIntegrationInSubFrames: false,
      webSecurity: true,
      // Chromium would download its dictionaries from Google (no third-party requests)
      spellcheck: false,
    },
  })
  const current = window
  current.once('ready-to-show', () => current.show())
  const maximized = () =>
    current.webContents.send('gladoffice:event', 'window-maximized', current.isMaximized())
  current.on('maximize', maximized)
  current.on('unmaximize', maximized)
  current.on('closed', () => {
    window = null
  })
  current.webContents.on('did-start-navigation', ({ isMainFrame, isSameDocument }) => {
    if (isMainFrame && !isSameDocument) compute.pageLoading()
  })
  void current.loadURL(`${APP_ORIGIN}/`)
}

function guard(): void {
  app.on('web-contents-created', (_, contents) => {
    contents.on('will-navigate', (event, url) => {
      if (!isAppUrl(url)) event.preventDefault()
    })
    contents.on('will-redirect', (event, url) => {
      if (!isAppUrl(url)) event.preventDefault()
    })
    contents.on('will-attach-webview', (event) => event.preventDefault())
    contents.setWindowOpenHandler(({ url }) => {
      if (url.startsWith('https:')) void shell.openExternal(url)
      return { action: 'deny' }
    })
  })
  const allowed = (origin: string, permission: string) =>
    origin.replace(/\/$/, '') === APP_ORIGIN && PERMISSIONS.has(permission)
  session.defaultSession.setPermissionCheckHandler((_, permission, origin) =>
    allowed(origin, permission),
  )
  session.defaultSession.setPermissionRequestHandler((_, permission, callback, details) => {
    // the microphone only (hum to score, recording), never the camera
    const media = 'mediaTypes' in details ? (details.mediaTypes ?? []) : []
    callback(allowed(details.requestingUrl, permission) && media.every((type) => type === 'audio'))
  })
}

/** The main window when it sent `event` from the app's origin, else null. */
function appWindowOf(
  event: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent,
): BrowserWindow | null {
  const sent = event.sender === window?.webContents && event.senderFrame?.origin === APP_ORIGIN
  return sent ? window : null
}

ipcMain.on('gladoffice:compute-port', (event, request: unknown) => {
  if (!appWindowOf(event) || typeof request !== 'string') return
  try {
    event.sender.postMessage('gladoffice:compute-port', { request }, [compute.port()])
  } catch (error) {
    event.sender.send('gladoffice:compute-port', { request, error: String(error) })
  }
})

ipcMain.handle('gladoffice:invoke', (event, command: unknown) => {
  const sender = appWindowOf(event)
  if (!sender) throw new Error('Refused: not the app window')
  if (typeof command !== 'string' || !Object.hasOwn(WINDOW_COMMANDS, command))
    throw new Error(`Unknown command: ${String(command)}`)
  return WINDOW_COMMANDS[command]!(sender)
})

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (!window) return
    if (window.isMinimized()) window.restore()
    window.focus()
  })
  app.on('window-all-closed', () => app.quit())
  app.on('will-quit', () => compute.stop())
  void app.whenReady().then(() => {
    protocol.handle('app', (request) => serveApp(folders.app, CSP, request))
    protocol.handle('gladoffice-content', (request) => serveContent(folders.content, request))
    guard()
    createWindow()
  })
}
