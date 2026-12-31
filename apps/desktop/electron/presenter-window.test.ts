// SPDX-License-Identifier: Apache-2.0
import { EventEmitter } from 'node:events'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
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

const asked = { url: 'about:blank', frameName: 'gladoffice-presenter-k3x9q0ab' }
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
    setBounds: (bounds: Partial<Rectangle>) =>
      void (window.bounds = { ...window.bounds, ...bounds }),
    isMaximized: () => window.maximized,
    maximize: () => void (window.maximized = true),
    unmaximize: () => void (window.maximized = false),
    isFullScreen: () => window.full,
    show: () => void (window.shown = true),
    isDestroyed: () => false,
    destroy: vi.fn(() => void window.emit('closed')),
  })
  return window
}

function show(displays: Display[]) {
  const main = fakeWindow()
  const closed = vi.fn()
  const presenter = new PresenterWindow(
    main as unknown as BrowserWindow,
    {
      getAllDisplays: () => displays,
      getDisplayMatching: ({ x }) => displays.find(({ bounds }) => x < bounds.x + bounds.width)!,
    },
    closed,
  )
  const open = (opener = EDITOR) => {
    const options = presenter.options(asked)
    const child = fakeWindow(opener)
    main.webContents.emit('did-create-window', child)
    return { options, child }
  }
  return { main, presenter, open, closed }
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
    for (const frameName of ['', '_blank', 'gladoffice-presenter2', 'gladoffice-presenter-'])
      expect(isPresenterWindow({ ...asked, frameName }), frameName).toBe(false)
  })

  it('the name Slides gives its window is one the app opens', () => {
    const source = readFileSync(
      join(__dirname, '../../../packages/artboard/src/components/show/presenter-launch.ts'),
      'utf8',
    )
    const made = /^const NAME = `(.*)\$\{(Math\.random\(\)[^}]*)\}`$/m.exec(source)!
    expect(made[2]).toBe('Math.random().toString(36).slice(2, 10)')
    const frameName = made[1]! + Math.random().toString(36).slice(2, 10)
    expect(isPresenterWindow({ ...asked, frameName }), frameName).toBe(true)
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

  it('quitting leaves it to the main window, whose question may be answered with Cancel', async () => {
    const { main, presenter, open } = show([laptop])
    const { child } = open()
    const closes = () => {
      const event = { preventDefault: vi.fn() }
      child.emit('close', event)
      return !event.preventDefault.mock.calls.length
    }
    presenter.beforeQuit()
    expect(closes()).toBe(false)
    // cancelled: its own Close button works again
    await new Promise((done) => setImmediate(done))
    expect(closes()).toBe(true)
    presenter.beforeQuit()
    main.emit('closed')
    expect(child.destroy).toHaveBeenCalledOnce()
  })

  it('a press in the presenter window counts for five seconds, and its closing is told', () => {
    vi.useFakeTimers()
    try {
      const { presenter, open, closed } = show([laptop])
      expect(presenter.pressed()).toBe(false)
      const { child } = open()
      child.webContents.emit('input-event', {}, { type: 'mouseMove' })
      child.webContents.emit('input-event', {}, { type: 'rawKeyDown', key: 'ArrowRight' })
      expect(presenter.pressed()).toBe(false)
      child.webContents.emit('input-event', {}, { type: 'mouseDown' })
      vi.advanceTimersByTime(5_000)
      expect(presenter.pressed()).toBe(true)
      vi.advanceTimersByTime(1)
      expect(presenter.pressed()).toBe(false)
      child.webContents.emit('input-event', {}, { type: 'rawKeyDown', key: 'Enter' })
      expect(presenter.pressed()).toBe(true)
      expect(closed).not.toHaveBeenCalled()
      child.emit('closed')
      expect(closed).toHaveBeenCalledOnce()
      expect(presenter.pressed()).toBe(false)
      open()
      expect(presenter.pressed(), 'a press in the window before').toBe(false)
    } finally {
      vi.useRealTimers()
    }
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

  it('closed during the show, the next start opens where the window was, not full screen', () => {
    const { main, presenter, open } = show([laptop, projector])
    main.maximized = true
    open()
    expect(presenter.home).toBeUndefined()
    presenter.fullScreen()
    main.full = true
    expect(presenter.home).toMatchObject({
      x: 100,
      width: 1280,
      maximized: true,
      fullScreen: false,
    })
  })

  it('its screen unplugged during the show, the window stays in reach', () => {
    const displays = [laptop, projector]
    const { main, presenter, open } = show(displays)
    open()
    presenter.fullScreen()
    displays.shift()
    main.emit('leave-full-screen')
    expect(main.bounds).toEqual({ x: 1920, y: 30, width: 1280, height: 820 })
  })

  it('full screen that never started: a second click stays there, and the show’s end brings the window back', () => {
    const { main, presenter, open } = show([laptop, projector])
    const { child } = open()
    presenter.fullScreen()
    presenter.fullScreen()
    expect(main.bounds).toEqual(projector.workArea)
    child.emit('closed')
    expect(main.bounds.x).toBe(100)
  })

  it('a presenter window closed over full screen slides moves nothing', () => {
    const { main, presenter, open } = show([laptop, projector])
    const { child } = open()
    presenter.fullScreen()
    main.emit('enter-full-screen')
    child.emit('closed')
    expect(main.bounds).toEqual(projector.workArea)
    main.emit('leave-full-screen')
    expect(main.bounds.x).toBe(100)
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
