// SPDX-License-Identifier: Apache-2.0
// Starting presenter view (docs/spec/editors/presentation.md, Presenter view): in the click
// or key press that starts it, the editor's page asks for full screen (it shows the slides to
// the audience) and then opens the presenter window. Full screen first: a pop-up opened
// first uses up the gesture and full screen is refused. On an extended desktop (the Window
// Management API) the show goes full screen on the other screen and the presenter window
// opens on this one.

/** a screen as `getScreenDetails` lists it (the fields the placement reads) */
export interface ShowScreen {
  left: number
  top: number
  width: number
  height: number
  availLeft?: number
  availTop?: number
  availWidth?: number
  availHeight?: number
  isPrimary?: boolean
  isInternal?: boolean
}

interface WindowRect {
  left: number
  top: number
  width: number
  height: number
}

/** where the audience's full screen and the presenter window go; null: this screen, as usual */
interface ShowPlacement<S extends ShowScreen> {
  audience: S | null
  presenter: WindowRect | null
}

const same = (a: ShowScreen, b: ShowScreen) =>
  a === b || (a.left === b.left && a.top === b.top && a.width === b.width && a.height === b.height)

/**
 * The audience on another screen than the current one (an external one first), the
 * presenter window over the whole current screen; one screen: nothing to place.
 */
export function placeShow<S extends ShowScreen>(
  screens: readonly S[],
  current: S,
): ShowPlacement<S> {
  const others = screens.filter((s) => !same(s, current))
  const audience = others.find((s) => s.isInternal === false) ?? others[0] ?? null
  if (!audience) return { audience: null, presenter: null }
  return {
    audience,
    presenter: {
      left: current.availLeft ?? current.left,
      top: current.availTop ?? current.top,
      width: current.availWidth ?? current.width,
      height: current.availHeight ?? current.height,
    },
  }
}

/** the window's name: a second start reuses the window still open */
const NAME = 'gladoffice-presenter'

const presenterFeatures = (at: WindowRect | null | undefined): string =>
  at
    ? `popup=yes,left=${at.left},top=${at.top},width=${at.width},height=${at.height}`
    : 'popup=yes,width=1280,height=720'

/** opens the presenter window; null when the browser blocks the pop-up */
export function openPresenterWindow(host: Window, at?: WindowRect | null): Window | null {
  try {
    return host.open('', NAME, presenterFeatures(at)) ?? null
  } catch {
    return null
  }
}

/** asks for full screen on the page, on a given screen; a refusal leaves the show in the window */
function fullScreen(host: Window, screen?: ShowScreen | null): void {
  const root = host.document.documentElement
  if (!root.requestFullscreen || host.document.fullscreenElement === root) return
  try {
    const options = screen ? ({ screen } as FullscreenOptions) : undefined
    void root.requestFullscreen(options)?.catch(() => undefined)
  } catch {
    // no full screen here
  }
}

interface ScreenDetailsApi {
  screens: readonly ShowScreen[]
  currentScreen: ShowScreen
}

/** the screens, where the desktop spans more than one and the browser can list them */
function screenDetails(host: Window): (() => Promise<ScreenDetailsApi>) | null {
  const api = host as Window & { getScreenDetails?: () => Promise<ScreenDetailsApi> }
  const extended = (host.screen as (Screen & { isExtended?: boolean }) | undefined)?.isExtended
  return extended === true && typeof api.getScreenDetails === 'function'
    ? () => api.getScreenDetails!()
    : null
}

/** full screen, then the presenter window, placed on two screens when there are two */
function launch(host: Window): Promise<Window | null> {
  const details = screenDetails(host)
  const here = () => {
    fullScreen(host)
    return openPresenterWindow(host)
  }
  if (!details) return Promise.resolve(here())
  // the only place the browser asks for the screens; denied or failed: this screen
  return details().then(
    (d) => {
      const place = placeShow(d.screens, d.currentScreen)
      if (!place.audience) return here()
      fullScreen(host, place.audience)
      return openPresenterWindow(host, place.presenter)
    },
    () => here(),
  )
}

let pending: Promise<Window | null> | null = null

/** in the gesture that starts presenter view: full screen and the presenter window */
export function beginPresenter(host: Window = window): void {
  pending = launch(host)
}

/**
 * The presenter window the gesture opened (null: blocked), for the presenter view that
 * starts; a view started without `beginPresenter` launches now.
 */
export function takePresenter(host: Window = window): Promise<Window | null> {
  const opened = pending ?? launch(host)
  pending = null
  return opened
}

/**
 * The page left full screen: the audience's Esc (the browser keeps it in full screen) ends
 * the show; the presenter window opening or having the focus does not (Firefox leaves full
 * screen as a pop-up opens).
 */
export const leftFullScreenEnds = (focused: boolean, sinceOpenedMs: number): boolean =>
  focused && sinceOpenedMs >= 1000
