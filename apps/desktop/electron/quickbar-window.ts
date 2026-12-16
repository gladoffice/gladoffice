// SPDX-License-Identifier: Apache-2.0
// The quick bar's window, its channel and its shortcut (docs/spec/desktop-electron.md, The quick
// bar window; desktop.md, Quick bar and file manager menus).
import { basename, dirname, join } from 'node:path'
import { statSync } from 'node:fs'
import {
  BrowserWindow,
  dialog,
  globalShortcut,
  ipcMain,
  screen,
  shell,
  type IpcMainEvent,
  type IpcMainInvokeEvent,
} from 'electron'
import { READ_CEILING } from './commands'
import { answer } from './gate'
import {
  GivenFiles,
  admitted,
  checkQuickBarCall,
  defaultShortcut,
  readGiven,
  readShortcut,
  writeResult,
  writeShortcut,
} from './quickbar'

interface QuickBarOptions {
  origin: string
  preload: string
  userData: string
  /** the app's own folders: no file in them is given to the bar */
  ownFolders: string[]
  downloads: () => string
  /** opens files in the main window, making it first when there is none */
  openPaths(paths: string[]): void
  openRecent(id: string): void
  openApp(): void
  hasMainWindow(): boolean
}

const WIDTH = 640
const HEIGHT = 400

export function startQuickBar(options: QuickBarOptions) {
  const given = new GivenFiles()
  const results: string[] = []
  const settingFile = join(options.userData, 'quickbar.json')
  let shortcut = readShortcut(settingFile, process.platform)
  let registered = false
  let bar: BrowserWindow | null = null
  // the page has painted once; the bar was asked for before that
  let ready = false
  let wanted = false

  const send = (event: string, payload: unknown) =>
    bar?.webContents.send('gladoffice:quickbar-event', event, payload)

  // every path given this run keeps its number, so a list replaced while the page converts
  // never turns a number it holds into another file
  const known: string[] = []
  const numberOf = (path: string) => {
    const at = known.indexOf(path)
    return at >= 0 ? at : known.push(path) - 1
  }
  const files = () =>
    given
      .paths()
      .map((path) => ({ index: numberOf(path), name: basename(path), size: sizeOf(path) }))

  function make(): BrowserWindow {
    const made = new BrowserWindow({
      width: WIDTH,
      height: HEIGHT,
      frame: false,
      resizable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      alwaysOnTop: true,
      skipTaskbar: true,
      show: false,
      title: 'GladOffice',
      webPreferences: {
        preload: options.preload,
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        nodeIntegrationInSubFrames: false,
        webSecurity: true,
        spellcheck: false,
      },
    })
    made.on('closed', () => {
      if (bar === made) bar = null
      ready = false
    })
    // once: a hidden editor frame loading later makes `isLoading` true with no event to come
    made.once('ready-to-show', () => {
      ready = true
      if (wanted) reveal(made)
    })
    // the shell's page, which loads the bar for `?quickbar` (desktop-electron.md, The quick bar window)
    void made.loadURL(`${options.origin}/?quickbar`).catch((error: unknown) => {
      console.error('GladOffice could not load the quick bar', error)
      made.destroy()
    })
    return made
  }

  function show(): void {
    const current = (bar ??= make())
    // centred on the display under the pointer, in its upper part
    const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea
    current.setBounds({
      x: Math.round(area.x + (area.width - WIDTH) / 2),
      y: Math.round(area.y + Math.max(0, (area.height - HEIGHT) / 4)),
      width: WIDTH,
      height: HEIGHT,
    })
    wanted = true
    if (ready) reveal(current)
  }

  function reveal(window: BrowserWindow): void {
    wanted = false
    window.show()
    window.focus()
    send('quickbar-shown', null)
  }

  // alone (the app runs for the bar only) the bar closes, and the app with it
  function hide(): void {
    wanted = false
    if (!bar) return
    if (options.hasMainWindow()) bar.hide()
    else bar.close()
  }

  function open(paths: string[]): void {
    given.give(admitted(paths, options.ownFolders), Date.now())
    send('quickbar-files', files())
    show()
  }

  function register(next: string | null): boolean {
    if (shortcut && registered) globalShortcut.unregister(shortcut)
    shortcut = next
    registered = false
    if (!next) return true
    try {
      registered = globalShortcut.register(next, () =>
        bar?.isVisible() && bar.isFocused() ? hide() : show(),
      )
    } catch (error) {
      console.warn(`The quick bar's shortcut ${next} was refused`, error)
    }
    return registered
  }

  const settings = () => ({
    shortcut,
    defaultShortcut: defaultShortcut(process.platform),
    registered: !shortcut || registered,
  })

  const givenPath = (index: number) => {
    const path = known[index]
    if (path === undefined) throw new Error('Refused: no such file.')
    return path
  }
  const resultPath = (id: number) => {
    const path = results[id]
    if (path === undefined) throw new Error('Refused: no such result.')
    return path
  }
  const openAndHide = (paths: string[]) => {
    if (!paths.length) return
    options.openPaths(paths)
    hide()
  }

  const serve: Record<string, (...args: never[]) => unknown> = {
    files,
    read: (index: number) => readGiven(givenPath(index), READ_CEILING),
    async pick(extensions: string[] | null) {
      const { canceled, filePaths } = await dialog.showOpenDialog(bar!, {
        properties: ['openFile', 'multiSelections'],
        ...(extensions?.length ? { filters: [{ name: extensions.join(', '), extensions }] } : {}),
      })
      if (!canceled && filePaths.length) {
        given.clear()
        given.give(admitted(filePaths, options.ownFolders), Date.now())
      }
      return files()
    },
    async write(index: number | null, name: string, bytes: Uint8Array) {
      const downloads = options.downloads()
      const folders = index === null ? [downloads] : [dirname(givenPath(index)), downloads]
      const path = await writeResult(folders, name, bytes)
      results.push(path)
      return { id: results.length - 1, name: basename(path) }
    },
    open_source: (index: number) => openAndHide([givenPath(index)]),
    open_result: (id: number) => openAndHide([resultPath(id)]),
    reveal_result: (id: number) => shell.showItemInFolder(resultPath(id)),
    open_recent: (id: string) => {
      options.openRecent(id)
      hide()
    },
    async open_file() {
      const { canceled, filePaths } = await dialog.showOpenDialog(bar!, {
        properties: ['openFile', 'multiSelections'],
      })
      if (!canceled) openAndHide(filePaths)
    },
    open_app: () => {
      options.openApp()
      hide()
    },
    clear: () => given.clear(),
    hide,
  }

  // only the bar's own page, at the app's origin (desktop-electron.md, The quick bar window)
  const fromBar = (event: IpcMainEvent | IpcMainInvokeEvent) =>
    !!bar &&
    event.sender === bar.webContents &&
    event.senderFrame === event.sender.mainFrame &&
    event.senderFrame?.origin === options.origin

  ipcMain.handle('gladoffice:quickbar', (event, command: unknown, args: unknown, body: unknown) =>
    answer(async () => {
      if (!fromBar(event)) throw new Error('Refused: not the quick bar')
      if (typeof command !== 'string') throw new Error('Unknown command')
      const values = checkQuickBarCall(command, args, body)
      return serve[command]!(...(values as never[]))
    }),
  )
  ipcMain.on('gladoffice:quickbar-add', (event, paths: unknown) => {
    if (!fromBar(event) || !Array.isArray(paths) || paths.length > 1_000) return
    const kept = paths.filter(
      (path): path is string => typeof path === 'string' && path.length <= 32_768,
    )
    open(kept)
  })

  return {
    /** a launch's files (none: the bar as it was) */
    open: (paths: string[]) => (paths.length ? open(paths) : show()),
    registerShortcut: () => register(shortcut),
    settings,
    setShortcut(next: string | null) {
      // stored first: a shortcut the system refuses now may be free at the next start
      writeShortcut(settingFile, next)
      register(next)
      return settings()
    },
    /** the main window closed: the app quits, so the bar goes too */
    destroy: () => bar?.destroy(),
    /** Clear app data: the bar forgets every file and result it was given */
    forget() {
      bar?.destroy()
      given.clear()
      known.length = 0
      results.length = 0
    },
    stop: () => globalShortcut.unregisterAll(),
  }
}

/** a regular file's size, -1 for anything else */
function sizeOf(path: string): number {
  try {
    const stat = statSync(path)
    return stat.isFile() ? stat.size : -1
  } catch {
    return -1
  }
}
