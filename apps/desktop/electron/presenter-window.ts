// SPDX-License-Identifier: Apache-2.0
// Presenter View's window, the one pop-up the app opens (docs/spec/desktop.md, Presenter window):
// the Slides page opens it empty and draws the notes, the timer and the slides into it.
import type { BrowserWindow, BrowserWindowConstructorOptions, Screen } from 'electron'
import { answersPermission } from './agent-guard'
import { APP_ORIGIN } from './policy'
import { placeOn, type WindowState } from './window-state'

/** what a page asked `window.open` for */
interface Asked {
  url: string
  frameName: string
}

/** the name is `NAME` in packages/artboard/src/components/show/presenter-launch.ts, one per frame */
export const isPresenterWindow = ({ url, frameName }: Asked): boolean =>
  url === 'about:blank' && /^gladoffice-presenter-[a-z0-9]+$/.test(frameName)

export class PresenterWindow {
  private window: BrowserWindow | undefined
  /** where the main window was before its slides went to the other screen */
  home: WindowState | undefined
  /** the slides filled the other screen, so leaving full screen brings the window back */
  private filled = false
  /** the app is quitting, which closes every window in this turn */
  private quitting = false
  /** the user's last click, tap, Enter or Space in it */
  private lastPress = -Infinity

  constructor(
    private readonly main: BrowserWindow,
    private readonly screen: Pick<Screen, 'getAllDisplays' | 'getDisplayMatching'>,
    private readonly onClosed: () => void = () => {},
  ) {
    main.webContents.on('did-create-window', (window) => this.opened(window))
    main.on('enter-full-screen', () => (this.filled = true))
    main.on('leave-full-screen', () => this.back())
    main.on('closed', () => this.close())
  }

  /** the window's options, or null for a pop-up that is not it */
  options(asked: Asked): BrowserWindowConstructorOptions | null {
    if (this.window || !isPresenterWindow(asked)) return null
    // the notes stay off the screen the slides fill
    const slides = this.main.isFullScreen() ? this.otherDisplay(true) : undefined
    const area = (slides ?? this.screen.getDisplayMatching(this.main.getBounds())).workArea
    // in the top right corner and smaller than the screen: the slides behind it need a click
    const width = Math.min(1280, Math.round(area.width * 0.8))
    const height = Math.min(720, Math.round(area.height * 0.8))
    return {
      x: area.x + area.width - width,
      y: area.y,
      width,
      height,
      show: false,
      webPreferences: {
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        nodeIntegrationInSubFrames: false,
        webSecurity: true,
      },
    }
  }

  private opened(window: BrowserWindow): void {
    // Electron names the opener only now: a previewed embed can ask for the same name
    if (window.webContents.opener?.origin !== APP_ORIGIN) return window.destroy()
    this.window = window
    this.lastPress = -Infinity
    window.webContents.on('input-event', (_, input) => {
      if (answersPermission(input)) this.lastPress = Date.now()
    })
    window.on('closed', () => {
      this.window = undefined
      this.onClosed()
      if (!this.filled) this.back()
    })
    // the main window may still ask about unsaved changes, and Cancel goes on with the show;
    // when it closes, this one goes with it
    window.on('close', (event) => {
      if (this.quitting && !this.main.isDestroyed()) event.preventDefault()
    })
    window.webContents.on('will-navigate', (event) => event.preventDefault())
    window.show()
  }

  /**
   * The slides are about to go full screen: with the presenter window open, on the other screen
   * of two. Electron ignores the screen a page names (`requestFullscreen({ screen })`) and fills
   * the one its window is on, so the window moves first.
   */
  fullScreen(): void {
    const display = this.otherDisplay(false)
    if (!this.window || !display || this.home || this.main.isFullScreen()) return
    const maximized = this.main.isMaximized()
    this.home = { ...this.main.getNormalBounds(), maximized, fullScreen: false }
    this.filled = false
    if (maximized) this.main.unmaximize()
    this.main.setBounds(display.workArea)
  }

  private back(): void {
    const home = this.home
    // forgotten first: on Linux, moving the window emits `leave-full-screen` again
    this.home = undefined
    if (!home || this.main.isDestroyed()) return
    // its size alone when that screen was unplugged meanwhile
    this.main.setBounds(
      placeOn(
        home,
        this.screen.getAllDisplays().map(({ workArea }) => workArea),
      ),
    )
    if (home.maximized) this.main.maximize()
  }

  /** a display the main window is not on: a laptop's own one, or an external one, first */
  private otherDisplay(internal: boolean) {
    const here = this.screen.getDisplayMatching(this.main.getBounds())
    const others = this.screen.getAllDisplays().filter(({ id }) => id !== here.id)
    return others.find((display) => display.internal === internal) ?? others[0]
  }

  /** it is open and the user pressed something in it within the last five seconds */
  pressed(): boolean {
    return !!this.window && Date.now() - this.lastPress <= 5_000
  }

  /** the app was asked to quit (Cmd+Q) */
  beforeQuit(): void {
    this.quitting = true
    setImmediate(() => (this.quitting = false))
  }

  /** the main window or its page is gone */
  close(): void {
    this.window?.destroy()
  }
}
