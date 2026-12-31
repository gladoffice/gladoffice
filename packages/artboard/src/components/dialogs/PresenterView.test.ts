// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Presenter view plays the show (docs/spec/editors/presentation.md, Presenter view): the
// editor's page shows the slides to the audience, the presenter window the notes; both play
// each build together; the sounds play once, on the audience page.
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import { createDocument, createPage, createShape } from '../../utils/factory'
import type { MediaElement } from '../../types'
import { ui } from '../uiState.svelte'
import PresenterView from './PresenterView.svelte'

/** what the show asked to play, and the window whose audio it was made in */
const played = vi.hoisted(() => [] as { sound: unknown; where: string }[])
vi.mock('../../sound/player', () => ({
  createSoundPlayer: (options: { context?: () => { where: string } } = {}) => {
    const context = options.context ?? (() => new AudioContext() as unknown as { where: string })
    const player = {
      muted: false,
      play: (sound: unknown) => {
        if (!player.muted && sound) played.push({ sound, where: context().where })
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

/** the presenter's window: a frame's window, as `window.open` would give */
function presenterWindow() {
  const frame = document.body.appendChild(document.createElement('iframe'))
  const win = frame.contentWindow!
  Object.assign(win, {
    AudioContext: class {
      where = 'presenter'
    },
    close: () => undefined,
  })
  return win
}

/** a key in the presenter's window */
const key = (win: Window, k: string) => {
  win.dispatchEvent(new KeyboardEvent('keydown', { key: k }))
  flushSync()
}
const hidden = (el: Element | null | undefined) => el?.classList.contains('artboard-anim-hidden')
const shown = () => document.querySelector('[data-audience-slide]')?.getAttribute('data-index')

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
      where = 'audience'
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

const start = async (win: Window | null) => {
  vi.spyOn(window, 'open').mockReturnValue(win)
  const app = mount(PresenterView, {
    target: document.body.appendChild(document.createElement('div')),
  })
  flushSync()
  // the presenter window comes from the launch's promise
  await Promise.resolve()
  await Promise.resolve()
  flushSync()
  return app
}

describe('presenter view plays the show', () => {
  it('a portrait deck keeps its next slide and filmstrip small, so the notes have room', async () => {
    const portrait = { ...deck(), width: 1080, height: 608 }
    editor.loadDoc({ ...portrait, pages: portrait.pages.map((p) => ({ ...p, height: 1920 })) })
    const win = presenterWindow()
    const app = await start(win)
    const next = win.document.querySelector<HTMLElement>('.next-frame')!
    expect(parseFloat(next.style.height)).toBe(200)
    expect(parseFloat(next.style.width)).toBeCloseTo(112.5)
    const thumb = win.document.querySelector<HTMLElement>('[data-filmstrip] button > *')!
    expect(parseFloat(thumb.style.width)).toBe(54)
    void unmount(app)
  })

  it('the presenter view takes N, P and H', async () => {
    const doc = deck()
    doc.pages.push({ ...createPage(), hidden: true }, createPage())
    editor.loadDoc(doc)
    const win = presenterWindow()
    const app = await start(win)
    // the first slide's click build, then the second slide
    key(win, 'n')
    key(win, 'n')
    expect(shown()).toBe('1')
    // the next slide is hidden: H shows it, N would skip it
    key(win, 'h')
    expect(shown()).toBe('2')
    key(win, 'p')
    expect(shown()).toBe('1')
    void unmount(app)
  })

  it("the presenter's slide plays each build with the audience window", async () => {
    const win = presenterWindow()
    const app = await start(win)
    const mine = () => win.document.querySelector('[data-presenter-slide] [data-el-id="build"]')
    const theirs = () => document.querySelector('[data-audience-slide] [data-el-id="build"]')
    expect(mine()).not.toBeNull()
    expect(theirs()).not.toBeNull()
    // the click build waits on both
    expect(hidden(mine())).toBe(true)
    expect(hidden(theirs())).toBe(true)
    key(win, 'ArrowRight')
    expect(hidden(mine())).toBe(false)
    expect(hidden(theirs())).toBe(false)
    expect(shown()).toBe('0')
    // the builds used up, the next key turns the page on both
    key(win, 'ArrowRight')
    expect(shown()).toBe('1')
    // back shows the slide finished on both
    key(win, 'ArrowLeft')
    expect(hidden(mine())).toBe(false)
    expect(hidden(theirs())).toBe(false)
    void unmount(app)
  })

  it('the sounds play once, on the audience page', async () => {
    for (const win of [presenterWindow(), null]) {
      played.length = 0
      const app = await start(win)
      // the audience page's own keys drive the show too
      key(window, 'ArrowRight')
      // the build starts, and its sound with it
      await vi.waitFor(() => expect(played).toHaveLength(1))
      key(win ?? window, 'ArrowRight')
      expect(played).toEqual([
        { sound: 'pop', where: 'audience' },
        { sound: 'coin', where: 'audience' },
      ])
      // going back is silent; Mute silences the show
      key(window, 'ArrowLeft')
      if (win) {
        const mute = win.document.querySelector<HTMLButtonElement>('[data-show-mute]')!
        mute.click()
        flushSync()
        key(window, 'ArrowRight')
        key(window, 'ArrowRight')
        expect(played).toHaveLength(2)
        mute.click()
        flushSync()
      }
      void unmount(app)
      vi.restoreAllMocks()
    }
  })

  it("media play commands play in both windows, the presenter's copy without sound", async () => {
    const doc = deck()
    const clip = {
      ...createShape({ id: 'clip' }),
      type: 'media',
      kind: 'video',
      src: 'data:video/mp4;base64,AAAA',
      mimeType: 'video/mp4',
      animation: { effect: 'play', duration: 0, delay: 0, trigger: 'click', order: 1 },
    } as unknown as MediaElement
    doc.pages[0]!.elements = [clip]
    editor.loadDoc(doc)
    const win = presenterWindow()
    // jsdom has no media playback: record which window's clip was told to play, and its sound
    const plays: { where: string; muted: boolean }[] = []
    const playing = new Set<HTMLMediaElement>()
    vi.spyOn(HTMLMediaElement.prototype, 'paused', 'get').mockImplementation(function (
      this: HTMLMediaElement,
    ) {
      return !playing.has(this)
    })
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (
      this: HTMLMediaElement,
    ) {
      const where = this.ownerDocument === win.document ? 'presenter' : 'audience'
      plays.push({ where, muted: this.muted })
      playing.add(this)
      this.dispatchEvent(new Event('play'))
      return Promise.resolve()
    })
    const app = await start(win)
    const mine = win.document.querySelector<HTMLVideoElement>('[data-presenter-slide] video')!
    const theirs = document.querySelector<HTMLVideoElement>('[data-audience-slide] video')!
    expect(mine.muted).toBe(true)
    expect(theirs.muted).toBe(false)
    key(win, 'ArrowRight')
    await vi.waitFor(() => expect(plays).toHaveLength(2))
    expect(plays.sort((a, b) => a.where.localeCompare(b.where))).toEqual([
      { where: 'audience', muted: false },
      { where: 'presenter', muted: true },
    ])
    void unmount(app)
  })

  /** the media events told and not yet heard */
  let telling = 0

  /** a deck whose first slide holds one clip, with a player's state (jsdom plays nothing) */
  const clipDeck = (animation?: object) => {
    const doc = deck()
    doc.pages[0]!.elements = [
      {
        ...createShape({ id: 'clip' }),
        type: 'media',
        kind: 'video',
        src: 'data:video/mp4;base64,AAAA',
        mimeType: 'video/mp4',
        animation,
      } as unknown as MediaElement,
    ]
    editor.loadDoc(doc)
    const states = new WeakMap<HTMLMediaElement, { paused: boolean; at: number; ended: boolean }>()
    const of = (el: HTMLMediaElement) => {
      if (!states.has(el)) states.set(el, { paused: true, at: 0, ended: false })
      return states.get(el)!
    }
    const says = (el: HTMLMediaElement, type: string) => {
      telling++
      setTimeout(() => {
        el.dispatchEvent(new Event(type))
        telling--
      })
    }
    const proto = HTMLMediaElement.prototype
    const refused = { sound: false }
    vi.spyOn(proto, 'paused', 'get').mockImplementation(function (this: HTMLMediaElement) {
      return of(this).paused
    })
    vi.spyOn(proto, 'ended', 'get').mockImplementation(function (this: HTMLMediaElement) {
      return of(this).ended
    })
    vi.spyOn(proto, 'currentTime', 'get').mockImplementation(function (this: HTMLMediaElement) {
      return of(this).at
    })
    vi.spyOn(proto, 'currentTime', 'set').mockImplementation(function (this: HTMLMediaElement, at) {
      of(this).at = at
      says(this, 'seeked')
    })
    vi.spyOn(proto, 'play').mockImplementation(function (this: HTMLMediaElement) {
      if (refused.sound && !this.muted)
        return Promise.reject(new DOMException('no click yet', 'NotAllowedError'))
      if (of(this).paused) says(this, 'play')
      of(this).paused = false
      return Promise.resolve()
    })
    vi.spyOn(proto, 'pause').mockImplementation(function (this: HTMLMediaElement) {
      if (!of(this).paused) says(this, 'pause')
      of(this).paused = true
    })
    return { of, says, refused }
  }
  /** every media event is heard, and what each made the other window's clip say */
  const later = async () => {
    do await new Promise((r) => setTimeout(r))
    while (telling)
  }
  const theirClip = () => document.querySelector<HTMLVideoElement>('[data-audience-slide] video')!
  const myClip = (win: Window) =>
    win.document.querySelector<HTMLVideoElement>('[data-presenter-slide] video')!

  // docs/spec/editors/presentation.md, Presenter view, Clips
  it("play, pause and a jump in the presenter window reach the audience's clip", async () => {
    clipDeck()
    const win = presenterWindow()
    const app = await start(win)
    void myClip(win).play()
    await later()
    expect(theirClip().paused).toBe(false)
    expect(theirClip().muted).toBe(false)
    myClip(win).currentTime = 12
    await later()
    expect(theirClip().currentTime).toBe(12)
    expect(theirClip().paused).toBe(false)
    myClip(win).pause()
    await later()
    expect(theirClip().paused).toBe(true)
    expect(theirClip().currentTime).toBe(12)
    void unmount(app)
  })

  it("the audience's player moves the presenter's copy, which never stops it at its end", async () => {
    const { of, says } = clipDeck()
    const win = presenterWindow()
    const app = await start(win)
    void theirClip().play()
    theirClip().currentTime = 5
    await later()
    expect(myClip(win).paused).toBe(false)
    expect(myClip(win).currentTime).toBe(5)
    // the presenter's copy, a little ahead, ends first
    Object.assign(of(myClip(win)), { at: 9.1, ended: true, paused: true })
    of(theirClip()).at = 9
    says(myClip(win), 'pause')
    await later()
    expect(theirClip().paused).toBe(false)
    void unmount(app)
  })

  it('a presenter window opened late takes the clip as it is', async () => {
    clipDeck({ effect: 'play', duration: 0, delay: 0, trigger: 'auto', order: 0 })
    const first = presenterWindow()
    const app = await start(first)
    await later()
    // it starts by itself, in both windows
    expect([theirClip().paused, myClip(first).paused]).toEqual([false, false])
    theirClip().currentTime = 8
    theirClip().pause()
    first.dispatchEvent(new Event('pagehide'))
    flushSync()
    const again = presenterWindow()
    vi.spyOn(window, 'open').mockReturnValue(again)
    document.querySelector<HTMLButtonElement>('[data-open-presenter]')!.click()
    flushSync()
    await later()
    for (const clip of [theirClip(), myClip(again)])
      expect([clip.paused, clip.currentTime]).toEqual([true, 8])
    void unmount(app)
  })

  it('a presenter window out of sight leaves the clip playing and catches up in sight', async () => {
    const { of, says } = clipDeck()
    const win = presenterWindow()
    const app = await start(win)
    void theirClip().play()
    await later()
    // Chromium pauses the silent copy of a hidden window
    Object.defineProperty(win.document, 'hidden', { configurable: true, value: true })
    of(myClip(win)).paused = true
    says(myClip(win), 'pause')
    await later()
    expect(theirClip().paused).toBe(false)
    of(theirClip()).at = 20
    Object.defineProperty(win.document, 'hidden', { configurable: true, value: false })
    void myClip(win).play()
    await later()
    for (const clip of [theirClip(), myClip(win)])
      expect([clip.paused, clip.currentTime]).toEqual([false, 20])
    // in sight, a pause there is the presenter's again
    myClip(win).pause()
    await later()
    expect(theirClip().paused).toBe(true)
    void unmount(app)
  })

  it("a presenter's copy that starts late never moves the audience's back", async () => {
    const { of } = clipDeck()
    const win = presenterWindow()
    const app = await start(win)
    void theirClip().play()
    theirClip().addEventListener('play', () => (of(theirClip()).at = 2))
    await later()
    expect(myClip(win).paused).toBe(false)
    expect(theirClip().currentTime).toBe(2)
    void unmount(app)
  })

  it("a presenter's copy that drifts is brought back to the audience's, which is never moved", async () => {
    const { of, says } = clipDeck()
    const win = presenterWindow()
    const app = await start(win)
    void theirClip().play()
    await later()
    const now = vi.spyOn(Date, 'now')
    const time = async (clip: HTMLMediaElement, at: number) => {
      now.mockReturnValue(at)
      says(clip, 'timeupdate')
      await later()
    }
    const at = () => [theirClip().currentTime, myClip(win).currentTime]
    of(theirClip()).at = 10
    // a small drift stays, and the presenter's own time moves nothing
    of(myClip(win)).at = 9.8
    await time(theirClip(), 1e12)
    expect(at()).toEqual([10, 9.8])
    of(myClip(win)).at = 9.5
    await time(myClip(win), 1e12 + 6000)
    expect(at()).toEqual([10, 9.5])
    await time(theirClip(), 1e12 + 6000)
    expect(at()).toEqual([10, 10])
    // a copy that seeks slowly is not sent again at once
    of(myClip(win)).at = 9.5
    await time(theirClip(), 1e12 + 7000)
    expect(at()).toEqual([10, 9.5])
    await time(theirClip(), 1e12 + 12000)
    expect(at()).toEqual([10, 10])
    // a copy paused by its hidden window stays so
    Object.assign(of(myClip(win)), { at: 3, paused: true })
    await time(theirClip(), 1e12 + 18000)
    expect([at(), myClip(win).paused]).toEqual([[10, 3], true])
    now.mockRestore()
    void unmount(app)
  })

  it("a loop that starts again in the presenter's copy never moves the audience's", async () => {
    const { of, says } = clipDeck()
    const win = presenterWindow()
    const app = await start(win)
    for (const clip of [theirClip(), myClip(win)]) {
      clip.loop = true
      Object.defineProperty(clip, 'duration', { value: 10 })
    }
    void theirClip().play()
    await later()
    of(theirClip()).at = 9.4
    of(myClip(win)).at = 9.9
    says(myClip(win), 'timeupdate')
    await later()
    of(myClip(win)).at = 0
    for (const type of ['seeking', 'timeupdate', 'seeked']) says(myClip(win), type)
    await later()
    expect(theirClip().currentTime).toBe(9.4)
    // a jump the presenter makes in the middle still reaches it
    of(myClip(win)).at = 5
    for (const type of ['timeupdate', 'seeking']) says(myClip(win), type)
    await later()
    myClip(win).currentTime = 0
    await later()
    expect(theirClip().currentTime).toBe(0)
    void unmount(app)
  })

  it('a playback speed chosen in one window is taken in the other', async () => {
    const { says } = clipDeck()
    const win = presenterWindow()
    const app = await start(win)
    myClip(win).playbackRate = 1.5
    says(myClip(win), 'ratechange')
    await later()
    expect(theirClip().playbackRate).toBe(1.5)
    void unmount(app)
  })

  it('a clip refused sound starts without it until a click on the page', async () => {
    const { refused } = clipDeck()
    refused.sound = true
    const win = presenterWindow()
    const app = await start(win)
    void myClip(win).play()
    await later()
    expect([theirClip().paused, theirClip().muted]).toEqual([false, true])
    document.querySelector<HTMLElement>('[data-audience-slide]')!.click()
    expect(theirClip().muted).toBe(false)
    expect(myClip(win).muted).toBe(true)
    void unmount(app)
  })

  it('the next-slide preview stays still', async () => {
    const win = presenterWindow()
    const app = await start(win)
    const preview = win.document.querySelector('[data-next-slide]')!
    expect(preview.querySelector('[data-el-id="rise"]')).not.toBeNull()
    expect(hidden(preview.querySelector('[data-el-id="rise"]'))).toBe(false)
    expect(preview.querySelector('.artboard-tr')).toBeNull()
    key(win, 'ArrowRight')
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
    // the show's clock is the page's, whichever window the wheel turns in
    vi.spyOn(performance, 'now').mockReturnValue((clock += gap))
    on.dispatchEvent(new win.WheelEvent('wheel', { deltaY, bubbles: true }))
    flushSync()
  }

  it('steps both windows like the keys, from either window', async () => {
    const win = presenterWindow()
    const app = await start(win)
    const mine = () => win.document.querySelector('[data-presenter-slide] [data-el-id="build"]')
    expect(hidden(mine())).toBe(true)
    // wheel down in the presenter's window: the click build, then the next slide
    wheel(win, 100)
    expect(hidden(mine())).toBe(false)
    expect(shown()).toBe('0')
    wheel(win, 100)
    expect(shown()).toBe('1')
    // wheel up on the audience page goes back, and a fast spin is one step
    wheel(window, -100)
    for (let i = 0; i < 10; i++) wheel(window, -100, 30)
    expect(shown()).toBe('0')
    void unmount(app)
  })

  it('the wheel over the notes scrolls them and does not step', async () => {
    const win = presenterWindow()
    const app = await start(win)
    const notes = win.document.querySelector<HTMLElement>('.notes')!
    notes.style.overflowY = 'auto'
    for (const [prop, value] of [
      ['clientHeight', 100],
      ['scrollHeight', 500],
      ['scrollTop', 0],
    ] as const)
      Object.defineProperty(notes, prop, { value, configurable: true })
    wheel(notes, 100)
    expect(shown()).toBe('0')
    // at the notes' bottom the wheel steps again: the click build, then the next slide
    Object.defineProperty(notes, 'scrollTop', { value: 400, configurable: true })
    wheel(notes, 100)
    wheel(notes, 100)
    expect(shown()).toBe('1')
    void unmount(app)
  })
})
