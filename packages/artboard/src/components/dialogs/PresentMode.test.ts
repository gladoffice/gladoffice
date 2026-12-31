// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The show (docs/spec/editors.md, Slide timings: Rehearse Timings).
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import { createDocument, createPage, createShape } from '../../utils/factory'
import { finishDialog, overlays } from '../overlays.svelte'
import { ui } from '../uiState.svelte'
import PresentMode from './PresentMode.svelte'

/** what the show asked to play (no Web Audio in jsdom) */
const played = vi.hoisted(() => [] as unknown[])
vi.mock('../../sound/player', () => ({
  createSoundPlayer: () => {
    const player = {
      muted: false,
      play: (sound: unknown) => {
        if (!player.muted && sound) played.push(sound)
      },
      prepare: () => undefined,
      close: () => undefined,
    }
    return player
  },
}))

afterEach(() => {
  ui.presenting = false
  ui.rehearse = false
  document.body.replaceChildren()
})

describe('present mode', () => {
  it('a portrait slide is shown whole on a landscape screen', () => {
    editor.loadDoc({ ...createDocument({ width: 1080, height: 1920 }), kind: 'deck' as const })
    ui.presenting = true
    const app = mount(PresentMode, {
      target: document.body.appendChild(document.createElement('div')),
    })
    flushSync()
    expect(window.innerWidth).toBeGreaterThan(window.innerHeight)
    const slide = document.querySelector<HTMLElement>('.artboard-tr')!
    expect(parseFloat(slide.style.height)).toBeCloseTo(window.innerHeight)
    expect(document.querySelector('.present-mode')!.classList.contains('long')).toBe(false)
    void unmount(app)
  })

  it("leaving a rehearsal with the browser's Esc asks about the timings and ends it", () => {
    const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
    doc.pages = [createPage(), createPage(), createPage()]
    editor.loadDoc(doc)
    ui.rehearse = true
    ui.presenting = true
    const app = mount(PresentMode, {
      target: document.body.appendChild(document.createElement('div')),
    })
    flushSync()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }))
    flushSync()
    // the browser leaves full screen on Esc and keeps the key from the page
    document.dispatchEvent(new Event('fullscreenchange'))
    flushSync()
    expect(ui.presenting).toBe(false)
    expect(ui.rehearse).toBe(false)
    expect(editor.pageIndex).toBe(1)
    expect(overlays.dialog?.title).toBe('Keep the new slide timings?')
    finishDialog('discard')
    void unmount(app)
  })

  it('leaving with Esc in the page asks about the timings once', () => {
    const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
    doc.pages = [createPage(), createPage()]
    editor.loadDoc(doc)
    ui.rehearse = true
    ui.presenting = true
    const app = mount(PresentMode, {
      target: document.body.appendChild(document.createElement('div')),
    })
    flushSync()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    flushSync()
    expect(overlays.dialog?.title).toBe('Keep the new slide timings?')
    finishDialog('discard')
    // leaving full screen follows the page's own Esc: no second question
    document.dispatchEvent(new Event('fullscreenchange'))
    flushSync()
    expect(overlays.dialog).toBeNull()
    void unmount(app)
  })

  it('Tab stays in the show and never reaches the editor behind it', () => {
    const behind = document.body.appendChild(document.createElement('button'))
    editor.loadDoc({ ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const })
    ui.presenting = true
    const app = mount(PresentMode, {
      target: document.body.appendChild(document.createElement('div')),
    })
    flushSync()
    const tab = (shiftKey = false) =>
      (document.activeElement ?? document.body).dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Tab', shiftKey, bubbles: true, cancelable: true }),
      )
    const exit = document.querySelector<HTMLElement>('[aria-label="Exit presentation"]')!
    behind.focus()
    tab(true)
    expect(document.activeElement).toBe(exit)
    tab()
    expect(document.activeElement).not.toBe(exit)
    expect(document.querySelector('.present-mode')!.contains(document.activeElement)).toBe(true)
    void unmount(app)
  })

  it('the show plays the transition sound going forward, not back, and not when muted', async () => {
    played.length = 0
    const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
    const pop = createShape({
      animation: {
        effect: 'fade',
        duration: 100,
        delay: 0,
        trigger: 'click',
        order: 1,
        sound: 'pop',
      },
    })
    doc.pages = [
      createPage(),
      { ...createPage(), transitionSound: 'coin' as const, elements: [pop] },
      createPage(),
    ]
    editor.loadDoc(doc)
    editor.setPageIndex(0)
    ui.presenting = true
    const app = mount(PresentMode, {
      target: document.body.appendChild(document.createElement('div')),
    })
    flushSync()
    const key = (k: string) => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: k }))
      flushSync()
    }
    key('ArrowRight')
    expect(played).toEqual(['coin'])
    // the click plays the effect, and its sound as it starts
    key('ArrowRight')
    await vi.waitFor(() => expect(played).toEqual(['coin', 'pop']))
    key('ArrowRight')
    key('ArrowLeft')
    expect(played).toEqual(['coin', 'pop'])
    key('ArrowLeft')
    key('ArrowRight')
    expect(played).toEqual(['coin', 'pop', 'coin'])
    const mute = document.querySelector<HTMLButtonElement>('[data-show-mute]')!
    expect(mute.getAttribute('aria-pressed')).toBe('false')
    mute.click()
    flushSync()
    expect(mute.getAttribute('aria-pressed')).toBe('true')
    key('ArrowLeft')
    key('ArrowRight')
    expect(played).toEqual(['coin', 'pop', 'coin'])
    // unmuted for the next show
    mute.click()
    flushSync()
    void unmount(app)
  })

  it('a click on an object plays its effects in turn and turns no page', async () => {
    played.length = 0
    const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
    const step = { duration: 0, delay: 0, trigger: 'click' as const, clickOn: 'question' }
    const answer = createShape({
      id: 'answer',
      animation: { ...step, effect: 'fade', order: 1, sound: 'pop' },
      animations: [{ ...step, effect: 'disappear', order: 2 }],
    })
    doc.pages = [
      { ...createPage(), elements: [createShape({ id: 'question' }), answer] },
      { ...createPage(), transitionSound: 'coin' as const },
    ]
    editor.loadDoc(doc)
    editor.setPageIndex(0)
    ui.presenting = true
    const app = mount(PresentMode, {
      target: document.body.appendChild(document.createElement('div')),
    })
    flushSync()
    const at = (id: string) => document.querySelector(`.present-mode [data-el-id="${id}"]`)
    const hidden = () => at('answer')!.classList.contains('artboard-anim-hidden')
    const ask = (gone: boolean) => {
      at('question')!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      return vi.waitFor(() => expect(hidden()).toBe(gone))
    }
    expect(hidden()).toBe(true)
    await ask(false)
    await vi.waitFor(() => expect(played).toEqual(['pop']))
    await ask(true)
    // after its last effect its first plays again
    await ask(false)
    await vi.waitFor(() => expect(played).toEqual(['pop', 'pop']))
    // a click beside it turns the page
    at('answer')!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    flushSync()
    expect(at('question')).toBeNull()
    expect(played).toEqual(['pop', 'pop', 'coin'])
    void unmount(app)
  })

  it('the screen stays on while a show runs, and again when its page is back in sight', async () => {
    const release = vi.fn(async () => undefined)
    const request = vi.fn(async () => ({ release }))
    Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request } })
    let hidden = false
    const spy = vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden)
    const seen = (now: boolean) => {
      hidden = !now
      document.dispatchEvent(new Event('visibilitychange'))
    }
    try {
      editor.loadDoc({ ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const })
      ui.presenting = true
      const app = mount(PresentMode, {
        target: document.body.appendChild(document.createElement('div')),
      })
      flushSync()
      expect(request.mock.calls).toEqual([['screen']])
      seen(false)
      expect(request).toHaveBeenCalledTimes(1)
      seen(true)
      expect(request).toHaveBeenCalledTimes(2)
      await vi.waitFor(() => expect(request.mock.results).toHaveLength(2))
      void unmount(app)
      // also a lock granted only after the show has ended is given back
      await vi.waitFor(() => expect(release).toHaveBeenCalled())
      seen(true)
      expect(request).toHaveBeenCalledTimes(2)
    } finally {
      spy.mockRestore()
      Reflect.deleteProperty(navigator, 'wakeLock')
    }
  })
})
