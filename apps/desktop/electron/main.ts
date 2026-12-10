// SPDX-License-Identifier: Apache-2.0
// The desktop app's main process (docs/spec/desktop-electron.md): the window, the app's two
// schemes, the window commands and the rules that keep the page to its own origin.
import { join } from 'node:path'
import { BrowserWindow, app, ipcMain, protocol, session, shell } from 'electron'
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

ipcMain.handle('gladoffice:invoke', (event, command: unknown) => {
  if (!window || event.sender !== window.webContents || event.senderFrame?.origin !== APP_ORIGIN)
    throw new Error('Refused: not the app window')
  if (typeof command !== 'string' || !Object.hasOwn(WINDOW_COMMANDS, command))
    throw new Error(`Unknown command: ${String(command)}`)
  return WINDOW_COMMANDS[command]!(window)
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
  void app.whenReady().then(() => {
    protocol.handle('app', (request) => serveApp(folders.app, CSP, request))
    protocol.handle('gladoffice-content', (request) => serveContent(folders.content, request))
    guard()
    createWindow()
  })
}
