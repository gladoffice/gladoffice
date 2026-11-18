// SPDX-License-Identifier: Apache-2.0
// The sound effects library's view and the Sound effects popover's link to it
// (docs/spec/libraries.md, 4).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import { readWav } from '@gladoffice/audio-core'
import { SFX } from '@gladoffice/music-core/sfx-ids'
import SoundBrowser from '../src/sound-library/SoundBrowser.svelte'
import { soundFile } from '../src/sound-library/sound-file'
import { open, setup, sources, ui } from './harness'
import { reactive } from './reactive.svelte'

setup()

let view: ReturnType<typeof mount> | undefined
let host: HTMLElement
beforeEach(() => {
  host = document.body.appendChild(document.createElement('div'))
})
afterEach(() => {
  if (view) unmount(view)
  view = undefined
  host.remove()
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

describe('the sound effects library', () => {
  it('the sound library rail lists the categories with their counts', async () => {
    await browser()
    expect(rail().map(entry)).toEqual([
      'All 22',
      'Interface 5',
      'Transitions 4',
      'Nature 2',
      'Objects 4',
      'People 1',
      'Music 2',
      'Cartoon 4',
    ])
    expect($('h1')!.textContent).toBe('Sound effects library')
    expect($('[data-sound-library-status]')!.textContent!.trim()).toBe('22 sounds')
    // every card: its name and its length, sorted by name
    expect(shown()).toHaveLength(SFX.length)
    expect($('[data-sound="arrow"]')!.textContent).toContain('Arrow')
    expect($('[data-sound="arrow"]')!.textContent).toContain('0.6')
    // a search narrows the grid and the counts
    const box = $('[data-sound-library-search]') as HTMLInputElement
    box.value = 'money'
    box.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
    expect(shown().sort()).toEqual(['cash-register', 'coin'])
    expect(rail().map(entry)).toContain('Interface 1')
    expect(rail().map(entry)).toContain('Objects 1')
    expect(rail().map(entry)).toContain('All 2')
  })

  it('choosing a category keeps its sounds', async () => {
    const onView = vi.fn()
    await browser({
      onView,
      href: (category) => `#/sounds${category ? `?category=${category}` : ''}`,
    })
    expect(rail()[3]!.getAttribute('href')).toBe('#/sounds?category=nature')
    rail()[3]!.click()
    flushSync()
    expect(shown()).toEqual(['breeze', 'wind'])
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
    expect(shown()).toEqual(['applause'])
    // an unknown category is All
    state.category = 'nonsense'
    flushSync()
    expect(shown()).toHaveLength(22)
  })

  it('a card plays its sound and Enter chooses it', async () => {
    const onpick = vi.fn()
    const state = await browser({ onpick })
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
    expect(link.getAttribute('href')).toBe('#/sounds')
    expect(link.textContent!.trim()).toBe('Sound effects library…')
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
    expect(openLibrary).toHaveBeenCalledWith('sounds')
    flushSync()
    expect(ui.host.querySelector('[data-command="audio.Sound effects library"]')).toBeNull()
  })
})
