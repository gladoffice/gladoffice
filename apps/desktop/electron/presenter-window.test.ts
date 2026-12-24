// SPDX-License-Identifier: Apache-2.0
import { EventEmitter } from 'node:events'
import type { BrowserWindow, Display, Rectangle } from 'electron'
import { describe, expect, it, vi } from 'vitest'
import { PresenterWindow, isPresenterWindow } from './presenter-window'

const display = (x: number, internal: boolean): Display =>
  ({
    id: x,
    internal,
    bounds: { x, y: 0, width: 1920, height: 1080 },
    workArea: { x, y: 30, width: 1920, height: 1050 },
  }) as Display
const laptop = display(0, true)
const projector = display(1920, false)

const asked = { url: 'about:blank', frameName: 'gladoffice-presenter' }
const EDITOR = 'app://gladoffice'

function fakeWindow(opener?: string) {
  const window = Object.assign(new EventEmitter(), {
    bounds: { x: 100, y: 100, width: 1280, height: 820 } as Rectangle,
    maximized: false,
    full: false,
    shown: false,
    webContents: Object.assign(new EventEmitter(), {
      opener: opener ? { origin: opener } : null,
    }),
    getBounds: () => window.bounds,
    getNormalBounds: () => window.bounds,
    setBounds: (bounds: Rectangle) => void (window.bounds = bounds),
    isMaximized: () => window.maximized,
    maximize: () => void (window.maximized = true),
    unmaximize: () => void (window.maximized = false),
    isFullScreen: () => window.full,
    show: () => void (window.shown = true),
    destroy: vi.fn(() => void window.emit('closed')),
  })
  return window
}

function show(displays: Display[]) {
  const main = fakeWindow()
  const presenter = new PresenterWindow(main as unknown as BrowserWindow, {
    getAllDisplays: () => displays,
    getDisplayMatching: ({ x }) => displays.find(({ bounds }) => x < bounds.x + bounds.width)!,
  })
  const open = (opener = EDITOR) => {
    const options = presenter.options(asked)
    const child = fakeWindow(opener)
    main.webContents.emit('did-create-window', child)
    return { options, child }
  }
  return { main, presenter, open }
}

describe('the presenter window (desktop.md)', () => {
  it('only an empty window with the presenter’s name may open', () => {
    expect(isPresenterWindow(asked)).toBe(true)
    for (const url of [
      'https://example.com/',
      'app://gladoffice/',
      'about:blank#blocked',
      'data:,x',
    ])
      expect(isPresenterWindow({ ...asked, url }), url).toBe(false)
    for (const frameName of ['', '_blank', 'gladoffice-presenter2'])
      expect(isPresenterWindow({ ...asked, frameName }), frameName).toBe(false)
  })

  it('one at a time, and again once it is closed', () => {
    const { presenter, open } = show([laptop])
    const { child } = open()
    expect(presenter.options(asked)).toBeNull()
    child.emit('closed')
    expect(presenter.options(asked)).not.toBeNull()
  })

  it('it has the main window’s security settings and no preload, and shows once its opener is known', () => {
    const { open } = show([laptop])
    const { options, child } = open()
    expect(options).toMatchObject({
      show: false,
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
    })
    expect(options!.webPreferences).not.toHaveProperty('preload')
    expect(child.shown).toBe(true)
  })

  it('a window an embed opened under that name is closed, never shown', () => {
    const { presenter, open } = show([laptop])
    for (const opener of ['null', 'https://www.youtube.com', 'gladoffice-content://localhost']) {
      const { child } = open(opener)
      expect(child.destroy, opener).toHaveBeenCalled()
      expect(child.shown, opener).toBe(false)
    }
    expect(presenter.options(asked)).not.toBeNull()
  })

  it('it goes nowhere, the app’s own pages included', () => {
    const { child } = show([laptop]).open()
    const event = { preventDefault: vi.fn() }
    child.webContents.emit('will-navigate', event, 'app://gladoffice/')
    expect(event.preventDefault).toHaveBeenCalled()
  })

  it('it closes with the main window', () => {
    const { main, open } = show([laptop])
    const { child } = open()
    main.emit('closed')
    expect(child.destroy).toHaveBeenCalledOnce()
  })

  it('on one screen nothing moves, and the slides stay in reach beside the presenter window', () => {
    const { main, presenter, open } = show([laptop])
    const { options } = open()
    expect(options).toMatchObject({ x: 640, y: 30, width: 1280, height: 720 })
    presenter.fullScreen()
    expect(main.bounds.x).toBe(100)
  })

  it('on two screens the slides go full screen on the external one, and the window comes back after', () => {
    const { main, presenter, open } = show([laptop, projector])
    main.maximized = true
    const { options } = open()
    // the notes stay with the speaker
    expect(options!.x).toBeLessThan(1920)
    presenter.fullScreen()
    expect(main.maximized).toBe(false)
    expect(main.bounds).toEqual(projector.workArea)
    main.emit('leave-full-screen')
    expect(main.bounds).toEqual({ x: 100, y: 100, width: 1280, height: 820 })
    expect(main.maximized).toBe(true)
    // a later full screen of its own moves nothing back
    main.bounds = { ...main.bounds, x: 300 }
    main.emit('leave-full-screen')
    expect(main.bounds.x).toBe(300)
  })

  it('opened while the slides are full screen, it takes the other screen', () => {
    const { main, presenter, open } = show([laptop, projector])
    main.bounds = projector.bounds
    main.full = true
    expect(open().options!.x).toBeLessThan(1920)
    // already full screen there: it stays
    presenter.fullScreen()
    expect(main.bounds).toEqual(projector.bounds)
  })

  it('full screen without a presenter window stays on its screen', () => {
    const { main, presenter } = show([laptop, projector])
    presenter.fullScreen()
    expect(main.bounds.x).toBe(100)
  })
})
