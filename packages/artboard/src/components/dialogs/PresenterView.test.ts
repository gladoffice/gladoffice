// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Presenter view plays the show (docs/spec/editors.md, Presenter view): the presenter's
// slide and the audience's play each build together; the sounds play once.
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import { createDocument, createPage, createShape } from '../../utils/factory'
import { ui } from '../uiState.svelte'
import PresenterView from './PresenterView.svelte'

/** what the show asked to play, and the window whose audio it was made in */
const played = vi.hoisted(() => [] as { sound: unknown; where: string }[])
vi.mock('../../sound/player', () => ({
  createSoundPlayer: (options: { context?: () => { where: string } } = {}) => {
    const player = {
      muted: false,
      play: (sound: unknown) => {
        if (!player.muted && sound) played.push({ sound, where: options.context!().where })
      },
      prepare: () => undefined,
      close: () => undefined,
    }
    return player
  },
}))

const fx = (trigger: 'click' | 'auto', sound?: 'pop') =>
  ({ effect: 'fade', duration: 100, delay: 0, trigger, order: 1, sound }) as const

function deck() {
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
  doc.pages = [
    { ...createPage(), elements: [createShape({ id: 'build', animation: fx('click', 'pop') })] },
    {
      ...createPage(),
      transitionSound: 'coin' as const,
      elements: [createShape({ id: 'rise', animation: fx('auto') })],
    },
  ]
  return doc
}

/** the audience's window: a frame's window, as `window.open` would give */
function audienceWindow() {
  const frame = document.body.appendChild(document.createElement('iframe'))
  const win = frame.contentWindow!
  Object.assign(win, {
    AudioContext: class {
      where = 'audience'
    },
    close: () => undefined,
  })
  return win
}

const key = (k: string) => {
  window.dispatchEvent(new KeyboardEvent('keydown', { key: k }))
  flushSync()
}
const hidden = (el: Element | null | undefined) => el?.classList.contains('artboard-anim-hidden')

beforeEach(() => {
  played.length = 0
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  vi.stubGlobal(
    'AudioContext',
    class {
      where = 'presenter'
    },
  )
  editor.loadDoc(deck())
  editor.setPageIndex(0)
  ui.presenter = true
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  ui.presenter = false
  document.body.replaceChildren()
})

const start = (win: Window | null) => {
  vi.spyOn(window, 'open').mockReturnValue(win)
  const app = mount(PresenterView, {
    target: document.body.appendChild(document.createElement('div')),
  })
  flushSync()
  return app
}

describe('presenter view plays the show', () => {
  it('the presenter view takes N, P and H', () => {
    const doc = deck()
    doc.pages.push({ ...createPage(), hidden: true }, createPage())
    editor.loadDoc(doc)
    const win = audienceWindow()
    const app = start(win)
    const at = () => win.document.querySelector('[data-audience-slide]')?.getAttribute('data-index')
    // the first slide's click build, then the second slide
    key('n')
    key('n')
    expect(at()).toBe('1')
    // the next slide is hidden: H shows it, N would skip it
    key('h')
    expect(at()).toBe('2')
    key('p')
    expect(at()).toBe('1')
    void unmount(app)
  })

  it("the presenter's slide plays each build with the audience window", () => {
    const win = audienceWindow()
    const app = start(win)
    const mine = () => document.querySelector('[data-presenter-slide] [data-el-id="build"]')
    const theirs = () => win.document.querySelector('[data-el-id="build"]')
    expect(mine()).not.toBeNull()
    expect(theirs()).not.toBeNull()
    // the click build waits in both windows
    expect(hidden(mine())).toBe(true)
    expect(hidden(theirs())).toBe(true)
    key('ArrowRight')
    expect(hidden(mine())).toBe(false)
    expect(hidden(theirs())).toBe(false)
    expect(win.document.querySelector('[data-audience-slide]')?.getAttribute('data-index')).toBe(
      '0',
    )
    // the builds used up, the next key turns the page in both
    key('ArrowRight')
    expect(win.document.querySelector('[data-audience-slide]')?.getAttribute('data-index')).toBe(
      '1',
    )
    // back shows the slide finished in both
    key('ArrowLeft')
    expect(hidden(mine())).toBe(false)
    expect(hidden(theirs())).toBe(false)
    void unmount(app)
  })

  it('a sound plays once whichever window is open', async () => {
    for (const win of [audienceWindow(), null]) {
      played.length = 0
      const app = start(win)
      key('ArrowRight')
      await new Promise((r) => setTimeout(r, 20))
      key('ArrowRight')
      const where = win ? 'audience' : 'presenter'
      expect(played).toEqual([
        { sound: 'pop', where },
        { sound: 'coin', where },
      ])
      // going back is silent; Mute silences the show
      key('ArrowLeft')
      const mute = document.querySelector<HTMLButtonElement>('[data-show-mute]')!
      mute.click()
      flushSync()
      key('ArrowRight')
      key('ArrowRight')
      expect(played).toHaveLength(2)
      mute.click()
      flushSync()
      void unmount(app)
      vi.restoreAllMocks()
    }
  })

  it('the next-slide preview stays still', async () => {
    const app = start(audienceWindow())
    const preview = document.querySelector('[data-next-slide]')!
    expect(preview.querySelector('[data-el-id="rise"]')).not.toBeNull()
    expect(hidden(preview.querySelector('[data-el-id="rise"]'))).toBe(false)
    expect(preview.querySelector('.artboard-tr')).toBeNull()
    key('ArrowRight')
    await new Promise((r) => setTimeout(r, 20))
    expect(hidden(preview.querySelector('[data-el-id="rise"]'))).toBe(false)
    void unmount(app)
  })
})

describe('the mouse wheel in presenter view', () => {
  /** a wheel event on a window or an element of it, `gap` ms after the one before */
  let clock = 0
  const wheel = (on: Window | Element, deltaY: number, gap = 400) => {
    const win = ('document' in on ? on : on.ownerDocument.defaultView!) as Window &
      typeof globalThis
    // the show's clock is the presenter's window's, whichever window the wheel turns in
    vi.spyOn(performance, 'now').mockReturnValue((clock += gap))
    on.dispatchEvent(new win.WheelEvent('wheel', { deltaY, bubbles: true }))
    flushSync()
  }
  const slide = (win: Window) =>
    win.document.querySelector('[data-audience-slide]')?.getAttribute('data-index')

  it('steps both windows like the keys, from either window', () => {
    const win = audienceWindow()
    const app = start(win)
    const mine = () => document.querySelector('[data-presenter-slide] [data-el-id="build"]')
    expect(hidden(mine())).toBe(true)
    // wheel down in the presenter's window: the click build, then the next slide
    wheel(window, 100)
    expect(hidden(mine())).toBe(false)
    expect(slide(win)).toBe('0')
    wheel(window, 100)
    expect(slide(win)).toBe('1')
    // wheel up in the audience's window goes back, and a fast spin is one step
    wheel(win, -100)
    for (let i = 0; i < 10; i++) wheel(win, -100, 30)
    expect(slide(win)).toBe('0')
    void unmount(app)
  })

  it('the wheel over the notes scrolls them and does not step', () => {
    const win = audienceWindow()
    const app = start(win)
    const notes = document.querySelector<HTMLElement>('.notes')!
    notes.style.overflowY = 'auto'
    for (const [prop, value] of [
      ['clientHeight', 100],
      ['scrollHeight', 500],
      ['scrollTop', 0],
    ] as const)
      Object.defineProperty(notes, prop, { value, configurable: true })
    wheel(notes, 100)
    expect(slide(win)).toBe('0')
    // at the notes' bottom the wheel steps again: the click build, then the next slide
    Object.defineProperty(notes, 'scrollTop', { value: 400, configurable: true })
    wheel(notes, 100)
    wheel(notes, 100)
    expect(slide(win)).toBe('1')
    void unmount(app)
  })
})
