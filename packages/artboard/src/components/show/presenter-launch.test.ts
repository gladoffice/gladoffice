// SPDX-License-Identifier: Apache-2.0
// Starting presenter view (docs/spec/editors/presentation.md, Presenter view): full screen on
// this page, then the presenter window, in one gesture; on two screens each on its own.
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  beginPresenter,
  leftFullScreenEnds,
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

/** a page: what it asked for, in order */
function host(options: {
  popup?: Window | null
  extended?: boolean
  details?: () => Promise<{ screens: ShowScreen[]; currentScreen: ShowScreen }>
}) {
  const calls: unknown[][] = []
  const root = {
    requestFullscreen: vi.fn((opts?: unknown) => {
      calls.push(['fullscreen', opts])
      return Promise.resolve()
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
  return { win: win as unknown as Window, calls, root, details: options.details }
}

afterEach(() => vi.restoreAllMocks())

describe('starting presenter view', () => {
  it('Presenter view asks for full screen first and then opens the presenter window, in one gesture', async () => {
    const popup = {} as Window
    const page = host({ popup })
    beginPresenter(page.win)
    // both before the gesture's handler returns
    expect(page.calls).toEqual([
      ['fullscreen', undefined],
      ['open', '', 'gladoffice-presenter', 'popup=yes,width=1280,height=720'],
    ])
    expect(await takePresenter(page.win)).toBe(popup)
  })

  it('a blocked pop-up still starts the show full screen', async () => {
    const page = host({ popup: null })
    beginPresenter(page.win)
    expect(page.root.requestFullscreen).toHaveBeenCalledTimes(1)
    expect(await takePresenter(page.win)).toBeNull()
  })

  it('a presenter view started without the gesture launches when it opens', async () => {
    const popup = {} as Window
    const page = host({ popup })
    expect(await takePresenter(page.win)).toBe(popup)
    expect(page.calls.map((c) => c[0])).toEqual(['fullscreen', 'open'])
  })

  it('on two screens the show goes full screen on the other screen and the presenter window opens on this one', async () => {
    const laptop = screen(0, { isInternal: true, isPrimary: true })
    const projector = screen(1920, { isInternal: false })
    const page = host({
      extended: true,
      details: () => Promise.resolve({ screens: [laptop, projector], currentScreen: laptop }),
    })
    beginPresenter(page.win)
    await takePresenter(page.win)
    expect(page.calls).toEqual([
      ['fullscreen', { screen: projector }],
      ['open', '', 'gladoffice-presenter', 'popup=yes,left=0,top=25,width=1920,height=1055'],
    ])
  })

  it('the screens are asked for only on an extended desktop', async () => {
    const details = vi.fn(() => Promise.reject(new Error('never')))
    const page = host({ extended: false, details })
    beginPresenter(page.win)
    await takePresenter(page.win)
    expect(details).not.toHaveBeenCalled()
    expect(page.calls.map((c) => c[0])).toEqual(['fullscreen', 'open'])
  })

  it('a refused screen permission falls back to this screen without a word', async () => {
    const page = host({
      extended: true,
      details: () => Promise.reject(new DOMException('denied', 'NotAllowedError')),
    })
    beginPresenter(page.win)
    expect(await takePresenter(page.win)).not.toBeNull()
    expect(page.calls).toEqual([
      ['fullscreen', undefined],
      ['open', '', 'gladoffice-presenter', 'popup=yes,width=1280,height=720'],
    ])
  })

  it('placeShow puts the audience on an external screen and the presenter on the current one', () => {
    const laptop = screen(0, { isInternal: true, isPrimary: true })
    const side = screen(-1920, { isInternal: true })
    const projector = screen(1920, { isInternal: false })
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
    expect(leftFullScreenEnds(true, 5000)).toBe(true)
    // the presenter window has the focus: it opened, or the presenter works there
    expect(leftFullScreenEnds(false, 5000)).toBe(false)
    // just after the pop-up opened (Firefox leaves full screen as it opens)
    expect(leftFullScreenEnds(true, 200)).toBe(false)
  })
})
