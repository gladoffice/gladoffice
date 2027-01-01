// SPDX-License-Identifier: Apache-2.0
// The sound effects library's view and the Sound effects popover's link to it
// (docs/spec/libraries.md, 4).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import { readWav } from '@gladoffice/audio-core'
import { SFX, SFX_CATEGORIES, type SfxCategory } from '@gladoffice/music-core/sfx-list'
import { en } from '../src/sound-library/locales/en'
import SoundBrowser from '../src/sound-library/SoundBrowser.svelte'
import { soundFile } from '../src/sound-library/sound-file'
import { open, setup, sources, ui } from './harness'
import { reactive } from './reactive.svelte'
import type { LibraryInsertItem } from '@gladoffice/platform'
import { deliverLibraryItem } from '@gladoffice/platform/library-insert'

/** a sound the shell's library sends */
const pop: LibraryInsertItem = { library: 'sounds', sound: 'pop', name: 'Pop' }

setup()

let view: ReturnType<typeof mount> | undefined
let host: HTMLElement
/** the grid's end comes near the viewport: it asks for more cards */
let nearEnd: (() => void) | undefined
beforeEach(() => {
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(callback: IntersectionObserverCallback) {
        nearEnd = () =>
          callback([{ isIntersecting: true } as IntersectionObserverEntry], this as never)
      }
      observe() {}
      unobserve() {}
      disconnect() {
        nearEnd = undefined
      }
    },
  )
  host = document.body.appendChild(document.createElement('div'))
})
afterEach(() => {
  if (view) unmount(view)
  view = undefined
  host.remove()
  vi.unstubAllGlobals()
})

type Props = {
  lang: string
  category?: string
  query?: string
  href?: (category: string | undefined) => string
  onView?: (view: { category?: string; query: string }) => void
  onpick: (sound: { id: string; name: string }) => void
  busy?: string | null
}

/** scrolls to the end of the grid: every card is there */
function allCards() {
  while (nearEnd) {
    nearEnd()
    flushSync()
  }
}

/** the view, once the sounds' names have arrived */
async function browser(props: Partial<Props> = {}) {
  const state = reactive<Props>({ lang: 'en', onpick: () => {}, ...props })
  view = mount(SoundBrowser, { target: host, props: state })
  await vi.waitFor(() => {
    flushSync()
    expect(host.querySelector('[data-sound]')).not.toBeNull()
  }, 20_000)
  return state
}
const $ = (selector: string) => host.querySelector<HTMLElement>(selector)
const shown = () =>
  [...host.querySelectorAll<HTMLElement>('[data-sound]')].map((c) => c.dataset.sound)
const rail = () => [
  ...host.querySelectorAll<HTMLElement>('[data-gallery-frame] nav .category-link'),
]
const entry = (el: HTMLElement) => el.textContent!.replace(/\s+/g, ' ').trim()
/** the ids of a category, or of the sounds whose tags hold `tag`, sorted */
const idsOf = (category: SfxCategory) =>
  SFX.filter((s) => s.category === category)
    .map((s) => s.id)
    .sort()
const tagged = (tag: string) =>
  SFX.filter((s) => (s.tags as readonly string[]).includes(tag))
    .map((s) => s.id)
    .sort()

describe('the sound effects library', () => {
  it('the sound library rail lists the categories with their counts', async () => {
    await browser()
    // every sound, then each category in the rail's order (Ambience last), as English writes numbers
    const number = (n: number) => n.toLocaleString('en')
    expect(rail().map(entry)).toEqual([
      `All ${number(SFX.length)}`,
      ...SFX_CATEGORIES.filter((c) => idsOf(c).length).map(
        (c) => `${en[`category_${c}`]} ${number(idsOf(c).length)}`,
      ),
    ])
    expect(rail().map(entry).at(-1)).toMatch(/^Ambience /)
    expect($('h1')!.textContent).toBe('Sound library')
    expect($('[data-sound-library-status]')!.textContent!.trim()).toBe(
      `${number(SFX.length)} sounds`,
    )
    // a card: its name and its length
    allCards()
    expect($('[data-sound="arrow"]')!.textContent).toContain('Arrow')
    expect($('[data-sound="arrow"] [data-sound-name]')!.title).toBe('Arrow')
    expect($('[data-sound="arrow"]')!.textContent).toContain('0.6')
    // a search narrows the grid and the counts
    const box = $('[data-sound-library-search]') as HTMLInputElement
    box.value = 'money'
    box.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
    const money = tagged('money')
    expect(money).toEqual(expect.arrayContaining(['cash-register', 'coin']))
    allCards()
    expect(shown().sort()).toEqual(money)
    expect(rail().map(entry)).toContain(`All ${money.length}`)
    const ofInterface = money.filter((id) => idsOf('interface').includes(id as never)).length
    expect(rail().map(entry)).toContain(`Interface ${ofInterface}`)
  })

  it('the sound library shows its cards a page at a time', async () => {
    const state = await browser()
    expect(shown()).toHaveLength(60)
    allCards()
    expect(shown()).toHaveLength(SFX.length)
    // other words start again with a first page
    state.query = 'coin'
    flushSync()
    expect(shown()).toContain('coin')
    state.query = ''
    flushSync()
    expect(shown()).toHaveLength(60)
  })

  it('choosing a category keeps its sounds', async () => {
    const onView = vi.fn()
    await browser({
      onView,
      href: (category) => `#/sound-lib${category ? `?category=${category}` : ''}`,
    })
    expect(rail()[3]!.getAttribute('href')).toBe('#/sound-lib?category=nature')
    rail()[3]!.click()
    flushSync()
    allCards()
    expect(shown().sort()).toEqual(idsOf('nature'))
    expect(shown()).toContain('breeze')
    expect($('h1')!.textContent).toBe('Nature')
    expect(onView).toHaveBeenLastCalledWith({ category: 'nature', query: '' })
  })

  it('takes its category and search from its host and follows them', async () => {
    const state = await browser({ category: 'cartoon', query: 'vinyl' })
    expect(shown()).toEqual(['record-scratch'])
    expect(($('[data-sound-library-search]') as HTMLInputElement).value).toBe('vinyl')
    state.category = 'people'
    state.query = ''
    flushSync()
    allCards()
    expect(shown().sort()).toEqual(idsOf('people'))
    expect(shown()).toContain('applause')
    // an unknown category is All
    state.category = 'nonsense'
    flushSync()
    allCards()
    expect(shown()).toHaveLength(SFX.length)
  })

  it('a card plays its sound and Enter chooses it', async () => {
    const onpick = vi.fn()
    const state = await browser({ onpick })
    allCards()
    const play = () => $('[data-sound="coin"] [data-sound-play]')!
    expect(play().getAttribute('aria-label')).toBe('Play Coin')
    play().click()
    await vi.waitFor(() => expect(sources.filter((s) => s.started)).toHaveLength(1))
    flushSync()
    expect(play().getAttribute('aria-label')).toBe('Stop Coin')
    // one at a time: another sound stops the first
    $('[data-sound="pop"] [data-sound-play]')!.click()
    await vi.waitFor(() => expect(sources.filter((s) => s.started)).toHaveLength(2))
    expect(sources[0]!.stopped).toBe(true)
    flushSync()
    expect(play().getAttribute('aria-label')).toBe('Play Coin')
    // ■ stops it
    $('[data-sound="pop"] [data-sound-play]')!.click()
    flushSync()
    expect(sources[1]!.stopped).toBe(true)
    expect(onpick).not.toHaveBeenCalled()
    // Enter on a card chooses it
    const card = $('[data-sound="coin"] [data-sound-choose]')!
    card.focus()
    card.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    expect(onpick).toHaveBeenCalledWith({ id: 'coin', name: 'Coin' })
    // while one is being placed, the others wait
    state.busy = 'coin'
    flushSync()
    expect(card.getAttribute('aria-busy')).toBe('true')
    $('[data-sound="pop"] [data-sound-choose]')!.click()
    expect(onpick).toHaveBeenCalledOnce()
    // leaving stops the preview
    $('[data-sound="pop"] [data-sound-play]')!.click()
    await vi.waitFor(() => expect(sources.filter((s) => s.started)).toHaveLength(3))
    unmount(view!)
    view = undefined
    expect(sources[2]!.stopped).toBe(true)
  })

  it('a sound preview without a sound output stops after 5 s and says so, until the next one', async () => {
    const Base = globalThis.AudioContext
    vi.stubGlobal(
      'AudioContext',
      class extends Base {
        // Firefox without an output device
        override resume = () => new Promise<void>(() => {})
      },
    )
    await browser({ query: 'coin' })
    const play = () => $('[data-sound="coin"] [data-sound-play]')!
    const alert = () => $('[role="alert"]')
    vi.useFakeTimers()
    try {
      play().click()
      await vi.waitFor(() => expect(sources.filter((s) => s.started)).toHaveLength(1))
      await vi.advanceTimersByTimeAsync(5000)
      await vi.waitFor(() => {
        flushSync()
        expect(alert()?.textContent).toContain('The browser could not open a sound output.')
      })
      expect(sources[0]!.stopped).toBe(true)
      expect(play().getAttribute('aria-pressed')).toBe('false')
      play().click()
      flushSync()
      expect(alert()).toBeNull()
      // stopped by the user meanwhile, it says nothing
      await vi.waitFor(() => expect(sources.filter((s) => s.started)).toHaveLength(2))
      play().click()
      await vi.advanceTimersByTimeAsync(5000)
      flushSync()
      expect(alert()).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('a sound becomes a WAV file at 48 kHz named after it', async () => {
    const file = await soundFile('coin', 'Coin')
    expect(file).toMatchObject({ name: 'Coin.wav', mimeType: 'audio/wav' })
    const wav = readWav(file.bytes)
    expect(wav.sampleRate).toBe(48_000)
    expect(wav.channels[0]!.length).toBe(Math.round(0.6 * 48_000))
  })

  it('the Sound effects popover links to the sound library', async () => {
    await open()
    const openLibrary = vi.fn()
    ui.handle?.dispose()
    ui.host.replaceChildren()
    const { mountEditor } = await import('../src/index')
    ui.handle = await mountEditor(ui.host, { ...ui.ctx, openLibrary })
    flushSync()
    ui.host.querySelector<HTMLElement>('[data-au-sounds]')!.click()
    const link = await vi.waitFor(() => {
      flushSync()
      const found = ui.host.querySelector<HTMLAnchorElement>(
        '[data-command="audio.Sound effects library"]',
      )
      expect(found).not.toBeNull()
      return found!
    }, 20_000)
    expect(link.tagName).toBe('A')
    expect(link.getAttribute('href')).toBe('#/sound-lib')
    expect(link.textContent!.trim()).toBe('Sound library…')
    // it is the popover's last row
    expect(link.parentElement!.lastElementChild).toBe(link)
    // a modified click is the browser's
    const modified = new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true })
    link.dispatchEvent(modified)
    expect(modified.defaultPrevented).toBe(false)
    expect(openLibrary).not.toHaveBeenCalled()
    // a plain click asks the shell and closes the popover
    const plain = new MouseEvent('click', { bubbles: true, cancelable: true })
    link.dispatchEvent(plain)
    expect(plain.defaultPrevented).toBe(true)
    // to insert here, at the cursor (libraries.md, 3 and 5)
    expect(openLibrary).toHaveBeenCalledWith('sounds', { insert: true })
    flushSync()
    expect(ui.host.querySelector('[data-command="audio.Sound effects library"]')).toBeNull()
  })

  it('a library sound sent to the Audio editor goes in at the cursor', async () => {
    const ctx = await open()
    const handle = ui.handle!
    // another library's item is not this editor's: nothing to undo
    const template = { library: 'templates', id: 'x', lang: 'en' } as const
    expect(await deliverLibraryItem(handle, template, () => true)).toBe(false)
    expect(handle.undo!()).toBe(false)
    expect(await deliverLibraryItem(handle, pop, () => true)).toBe(true)
    // an edit of this document (the pop's 0.15 s), one undo step
    expect(ctx.onDirty).toHaveBeenLastCalledWith(true)
    flushSync()
    expect(ui.host.textContent).toContain('Length 0:00.150')
    expect(handle.undo!()).toBe(true)
    expect(handle.undo!()).toBe(false)
  })

  it('a library sound chosen during playback goes in at the playhead, not the cursor', async () => {
    // review r5 P2: stopping first moved the playhead back to the selection's start
    const contexts: { currentTime: number }[] = []
    const Base = globalThis.AudioContext as unknown as new () => { currentTime: number }
    vi.stubGlobal(
      'AudioContext',
      class extends Base {
        constructor() {
          super()
          contexts.push(this)
        }
      },
    )
    const rate = 8000
    const left = new Float32Array(rate * 2).fill(0.25)
    const { writeWav } = await import('@gladoffice/audio-core')
    await open({
      id: 'w',
      name: 'tone.wav',
      bytes: writeWav([left, left], rate),
      mimeType: 'audio/wav',
      lastModified: 1,
    })
    const handle = ui.handle!
    ui.host.querySelector<HTMLButtonElement>('[data-command="transport.play"]')!.click()
    flushSync()
    await vi.waitFor(() => expect(contexts.length).toBeGreaterThan(0))
    contexts.at(-1)!.currentTime += 1
    expect(await deliverLibraryItem(handle, pop, () => true)).toBe(true)
    flushSync()
    // the pop (0.15 s) went in at 1 s, the playhead, selected; never at the cursor (0:00)
    expect(ui.host.textContent).toContain('Selection 0:01.000 – 0:01.150')
  })

  it('a file taken by another window while the item was prepared gets nothing', async () => {
    const ctx = await open()
    const handle = ui.handle!
    let writable = true
    const taken = deliverLibraryItem(handle, pop, () => writable)
    // the lock moves while the sound's code loads
    writable = false
    expect(await taken).toBe(false)
    expect(ctx.onDirty).not.toHaveBeenCalledWith(true)
    expect(handle.undo!()).toBe(false)
  })
})
