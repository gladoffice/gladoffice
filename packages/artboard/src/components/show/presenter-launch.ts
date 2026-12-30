// SPDX-License-Identifier: Apache-2.0
// Starting presenter view (docs/spec/editors/presentation.md, Presenter view): the click or key
// press that starts it opens the presenter window, the one thing that needs that gesture (full
// screen would use it up, and the browser would block the pop-up). The editor's page shows the
// slides in its window and goes full screen on its next click or F; on an extended desktop
// (the Window Management API) that click puts it full screen on the other screen.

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

interface ScreenDetailsApi {
  screens: readonly ShowScreen[]
  currentScreen: ShowScreen
}

/** the screens once the browser listed them (the permission granted); live, so they follow changes */
let known: ScreenDetailsApi | null = null

/** for tests: the browser has listed no screens */
export const forgetScreens = (): void => {
  known = null
  presenterAt = null
}

/**
 * Where the presenter window went when the slides went full screen on another screen: while
 * they are full screen the browser's current screen is the audience's, so a reopened
 * presenter window goes back here, never over the slides.
 */
let presenterAt: WindowRect | null = null

/**
 * the window's name, this frame's own (each Slides frame loads this module): a second start
 * reuses the window still open, another Slides tab never takes it over
 */
const NAME = `gladoffice-presenter-${Math.random().toString(36).slice(2, 10)}`

const presenterFeatures = (at: WindowRect | null | undefined): string =>
  at
    ? `popup=yes,left=${at.left},top=${at.top},width=${at.width},height=${at.height}`
    : 'popup=yes,width=1280,height=720'

/**
 * Opens the presenter window, over the current screen once the screens are known; null when
 * the browser blocks the pop-up.
 */
export function openPresenterWindow(host: Window): Window | null {
  const at = host.document.fullscreenElement
    ? presenterAt
    : known
      ? placeShow(known.screens, known.currentScreen).presenter
      : null
  try {
    return host.open('', NAME, presenterFeatures(at)) ?? null
  } catch {
    return null
  }
}

/** the screens, where the desktop spans more than one and the browser can list them */
function screenDetails(host: Window): (() => Promise<ScreenDetailsApi>) | null {
  const api = host as Window & { getScreenDetails?: () => Promise<ScreenDetailsApi> }
  const extended = (host.screen as (Screen & { isExtended?: boolean }) | undefined)?.isExtended
  return extended === true && typeof api.getScreenDetails === 'function'
    ? () => api.getScreenDetails!()
    : null
}

/**
 * The slides' page goes full screen, on a click or F on it. On an extended desktop on the
 * other screen: the browser is asked for the screens here, on this click (its prompt the first
 * time); refused, or the click's activation used up meanwhile, it falls back without a word to
 * this screen. A refusal there leaves the show in the window, with its prompt.
 */
export async function audienceFullScreen(host: Window = window): Promise<void> {
  const root = host.document.documentElement
  if (!root.requestFullscreen || host.document.fullscreenElement) return
  presenterAt = null
  const details = screenDetails(host)
  if (details) {
    try {
      known = await details()
      const place = placeShow(known.screens, known.currentScreen)
      presenterAt = place.presenter
      if (place.audience)
        return await root.requestFullscreen({ screen: place.audience } as FullscreenOptions)
    } catch {
      // refused: this screen
    }
  }
  // without the screens' detour, still in the click
  try {
    await root.requestFullscreen()
  } catch {
    // no full screen: the show stays in the window
  }
}

let pending: { win: Window | null } | null = null

/** in the gesture that starts presenter view: the presenter window, and nothing else */
export function beginPresenter(host: Window = window): void {
  pending = { win: openPresenterWindow(host) }
  // the page going while the view's code loads takes the window with it (the view's own
  // pagehide listener comes only once it mounts)
  host.addEventListener?.('pagehide', dropPresenter, { once: true })
}

/**
 * The presenter window the gesture opened (null: blocked, or closed while the code loaded),
 * for the presenter view that starts; a view started without `beginPresenter` opens it now.
 */
export function takePresenter(host: Window = window): Window | null {
  const opened = pending ? pending.win : openPresenterWindow(host)
  pending = null
  return opened && !opened.closed ? opened : null
}

/** presenter view could not start: the window the gesture opened goes */
export function dropPresenter(): void {
  pending?.win?.close()
  pending = null
}

/**
 * The page left full screen: the audience's Esc (the browser keeps it in full screen) ends
 * the show; the presenter window opening or having the focus does not (Firefox and WebKit
 * leave full screen as a pop-up opens). A full screen asked for after the pop-up opened was
 * not left by it, so the audience's Esc ends the show however soon it comes.
 */
export const leftFullScreenEnds = (
  focused: boolean,
  sinceOpenedMs: number,
  enteredAfterOpen: boolean,
): boolean => focused && (enteredAfterOpen || sinceOpenedMs >= 1000)
