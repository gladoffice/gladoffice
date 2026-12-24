// SPDX-License-Identifier: Apache-2.0
// Starting presenter view (docs/spec/editors/presentation.md, Presenter view): the gesture
// opens the presenter window; the next click or F on the page puts the slides full screen, on
// the other screen when there are two.
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  audienceFullScreen,
  beginPresenter,
  forgetScreens,
  leftFullScreenEnds,
  openPresenterWindow,
  placeShow,
  takePresenter,
  type ShowScreen,
} from './presenter-launch'

const screen = (left: number, extra: Partial<ShowScreen> = {}): ShowScreen => ({
  left,
  top: 0,
  width: 1920,
  height: 1080,
  availLeft: left,
  availTop: 25,
  availWidth: 1920,
  availHeight: 1055,
  ...extra,
})
const laptop = screen(0, { isInternal: true, isPrimary: true })
const projector = screen(1920, { isInternal: false })

/** a page: what it asked for, in order */
function host(options: {
  popup?: Window | null
  extended?: boolean
  details?: () => Promise<{ screens: ShowScreen[]; currentScreen: ShowScreen }>
  /** full screen refused on another screen (the click's activation ran out) */
  refuseScreen?: boolean
}) {
  const calls: unknown[][] = []
  const root = {
    requestFullscreen: vi.fn((opts?: { screen?: unknown }) => {
      calls.push(['fullscreen', opts])
      return options.refuseScreen && opts?.screen
        ? Promise.reject(new TypeError('no activation'))
        : Promise.resolve()
    }),
  }
  const win = {
    document: { documentElement: root, fullscreenElement: null },
    screen: { isExtended: options.extended ?? false },
    open: vi.fn((...args: unknown[]) => {
      calls.push(['open', ...args])
      return options.popup === undefined ? ({} as Window) : options.popup
    }),
    getScreenDetails: options.details,
  }
  return { win: win as unknown as Window, calls, root }
}
/** this frame's presenter window name */
const NAME = expect.stringMatching(/^gladoffice-presenter-/)
const twoScreens = () => Promise.resolve({ screens: [laptop, projector], currentScreen: laptop })

afterEach(() => {
  vi.restoreAllMocks()
  forgetScreens()
})

describe('starting presenter view', () => {
  it('Presenter view opens the presenter window in the gesture and asks for no full screen', () => {
    const popup = {} as Window
    const page = host({ popup, extended: true, details: twoScreens })
    beginPresenter(page.win)
    // before the gesture's handler returns; full screen would use up the gesture
    expect(page.calls).toEqual([['open', '', NAME, 'popup=yes,width=1280,height=720']])
    expect(takePresenter(page.win)).toBe(popup)
  })

  it('a blocked pop-up still starts the show, in the window', () => {
    const page = host({ popup: null })
    beginPresenter(page.win)
    expect(takePresenter(page.win)).toBeNull()
    expect(page.root.requestFullscreen).not.toHaveBeenCalled()
  })

  it('a presenter view started without the gesture opens its window when it opens', () => {
    const popup = {} as Window
    const page = host({ popup })
    expect(takePresenter(page.win)).toBe(popup)
    expect(page.calls.map((c) => c[0])).toEqual(['open'])
  })

  it('the window the gesture opened closes when the page goes while the code loads', () => {
    const close = vi.fn()
    const page = host({ popup: { close, closed: false } as unknown as Window })
    const listeners: Record<string, () => void> = {}
    ;(page.win as unknown as { addEventListener: unknown }).addEventListener = (
      type: string,
      fn: () => void,
    ) => (listeners[type] = fn)
    beginPresenter(page.win)
    listeners.pagehide!()
    expect(close).toHaveBeenCalledTimes(1)
  })

  it('a presenter window closed while the code loads is not taken', () => {
    const page = host({ popup: { closed: true } as unknown as Window })
    beginPresenter(page.win)
    expect(takePresenter(page.win)).toBeNull()
  })

  it('each frame names its presenter window on its own and reuses it', async () => {
    const page = host({})
    openPresenterWindow(page.win)
    openPresenterWindow(page.win)
    const [first, again] = page.calls.map((c) => c[2] as string)
    expect(first).toMatch(/^gladoffice-presenter-\w+$/)
    expect(again).toBe(first)
    // another frame loads its own copy of the module
    vi.resetModules()
    const other = await import('./presenter-launch')
    other.openPresenterWindow(page.win)
    expect(page.calls[2]![2]).not.toBe(first)
  })

  it('a click on the slides puts them full screen on this screen', async () => {
    const page = host({})
    await audienceFullScreen(page.win)
    expect(page.calls).toEqual([['fullscreen', undefined]])
  })

  it('on two screens the click puts the slides full screen on the other screen', async () => {
    const page = host({ extended: true, details: twoScreens })
    await audienceFullScreen(page.win)
    expect(page.calls).toEqual([['fullscreen', { screen: projector }]])
  })

  it('the screens are asked for only on an extended desktop', async () => {
    const details = vi.fn(twoScreens)
    const page = host({ extended: false, details })
    beginPresenter(page.win)
    await audienceFullScreen(page.win)
    expect(details).not.toHaveBeenCalled()
    // and never on the first click, which opens the pop-up
    const two = host({ extended: true, details })
    beginPresenter(two.win)
    expect(details).not.toHaveBeenCalled()
  })

  it('a refused screen permission falls back to this screen without a word', async () => {
    const denied = host({
      extended: true,
      details: () => Promise.reject(new DOMException('denied', 'NotAllowedError')),
    })
    await audienceFullScreen(denied.win)
    expect(denied.calls).toEqual([['fullscreen', undefined]])
    // granted, but the click's activation ran out while the prompt was open
    const late = host({ extended: true, details: twoScreens, refuseScreen: true })
    await audienceFullScreen(late.win)
    expect(late.calls).toEqual([
      ['fullscreen', { screen: projector }],
      ['fullscreen', undefined],
    ])
  })

  it('once the screens are known the presenter window opens over the current screen', async () => {
    const page = host({ extended: true, details: twoScreens })
    await audienceFullScreen(page.win)
    // the fallback button, or the next Presenter view
    openPresenterWindow(page.win)
    expect(page.calls.at(-1)).toEqual([
      'open',
      '',
      NAME,
      'popup=yes,left=0,top=25,width=1920,height=1055',
    ])
  })

  it('reopened while the slides are full screen on the projector, the presenter window stays on the laptop', async () => {
    let current = laptop
    const page = host({
      extended: true,
      details: () =>
        Promise.resolve({
          screens: [laptop, projector],
          get currentScreen() {
            return current
          },
        }),
    })
    await audienceFullScreen(page.win)
    // the page is full screen on the projector now: the browser's current screen is that one
    current = projector
    ;(page.win.document as { fullscreenElement: unknown }).fullscreenElement = page.root
    openPresenterWindow(page.win)
    expect(page.calls.at(-1)).toEqual([
      'open',
      '',
      NAME,
      'popup=yes,left=0,top=25,width=1920,height=1055',
    ])
  })

  it('placeShow puts the audience on an external screen and the presenter on the current one', () => {
    const side = screen(-1920, { isInternal: true })
    expect(placeShow([side, laptop, projector], laptop)).toEqual({
      audience: projector,
      presenter: { left: 0, top: 25, width: 1920, height: 1055 },
    })
    // no external screen: any other one; the presenter window takes the current screen
    expect(placeShow([laptop, side], side).audience).toBe(laptop)
    // one screen: nothing to place (an equal copy of the current screen is the same one)
    expect(placeShow([laptop], { ...laptop })).toEqual({ audience: null, presenter: null })
    // the desktop app's decision is the same: the main window full screen on the external
    // monitor, the presenter on the primary one
    const primary = screen(0, { isPrimary: true })
    const external = screen(2560, { isPrimary: false, isInternal: false })
    expect(placeShow([primary, external], primary).audience).toBe(external)
  })

  it('leaving full screen ends the show only when the audience page has the focus', () => {
    expect(leftFullScreenEnds(true, 5000, false)).toBe(true)
    // the presenter window has the focus: it opened, or the presenter works there
    expect(leftFullScreenEnds(false, 5000, false)).toBe(false)
    expect(leftFullScreenEnds(false, 200, true)).toBe(false)
    // just after the pop-up opened over a full screen page (Firefox and WebKit leave full
    // screen as it opens)
    expect(leftFullScreenEnds(true, 200, false)).toBe(false)
  })

  it('full screen asked for after the pop-up opened ends the show however soon it is left', () => {
    expect(leftFullScreenEnds(true, 200, true)).toBe(true)
  })
})
