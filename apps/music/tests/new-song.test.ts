// SPDX-License-Identifier: Apache-2.0
// The new-song card (docs/spec/music/editor.md, New song).
import { describe, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import { open, setup } from './harness'
import { starterScore } from '../src/starter'
import { en } from '../src/strings'

vi.mock('../src/notation', async (original) => ({
  ...(await original<typeof import('../src/notation')>()),
  loadNotationFont: async () => {},
}))
setup()

/** the starter, as New song opens it: no file */
const newSong = () => open(undefined, { file: undefined })
const card = (host: HTMLElement) => host.querySelector<HTMLElement>('.music-new-song')
const choice = (host: HTMLElement, style: string) =>
  card(host)!.querySelector<HTMLButtonElement>(`button[data-style="${style}"]`)!

describe('new-song card', () => {
  it('a new song opens with the new-song card, an opened file never', async () => {
    const ui = await newSong()
    const shown = card(ui.host)!
    expect(shown.querySelector('h2')?.textContent).toBe(en.newSong)
    expect([...shown.querySelectorAll('[data-style]')].map((b) => b.textContent)).toEqual([
      en.style_none,
      en.style_pop,
      en.style_ballad,
      en.style_rock,
      en.style_disco,
      en.style_bossa,
    ])
    // Pop is the starter's own band, and the focus starts there
    expect(choice(ui.host, 'pop').getAttribute('aria-pressed')).toBe('true')
    expect(document.activeElement).toBe(choice(ui.host, 'pop'))
    // the shell handing the editor the focus leaves it on the card
    ;(document.activeElement as HTMLElement).blur()
    ui.handle.focus?.()
    expect(document.activeElement).toBe(choice(ui.host, 'pop'))
    expect(shown.textContent).toContain(en.emptyMelody)
    // the empty-melody banner is gone
    expect(ui.host.querySelector('.music-banner')).toBeNull()
    // a plain click on Music library asks the shell and closes the card
    const library = shown.querySelector<HTMLAnchorElement>('a[href="#/music-lib"]')!
    expect(library.textContent).toBe(en.musicLibrary)
    flushSync(() => library.click())
    expect(ui.ctx.request).toHaveBeenCalledWith('music-library')
    expect(card(ui.host)).toBeNull()
    ui.handle.dispose()
    // an opened file, even an empty starter, never shows it
    const opened = await open(starterScore('Song'))
    expect(card(opened.host)).toBeNull()
    expect(opened.host.querySelector('.music-banner')).toBeNull()
    opened.handle.dispose()
  })

  it('a style chosen on the new-song card applies in one undo step and closes the card', async () => {
    const ui = await newSong()
    const before = await ui.saved()
    flushSync(() => choice(ui.host, 'none').click())
    expect(card(ui.host)).toBeNull()
    const after = await ui.saved()
    expect(after.tracks.map((t) => t.kind)).toEqual(['notes'])
    expect(after.sections[0]!.bars.map((b) => b.chords)).toEqual(
      before.sections[0]!.bars.map((b) => b.chords),
    )
    await ui.handle.undo!()
    expect((await ui.saved()).tracks).toEqual(before.tracks)
    ui.handle.dispose()
    // Pop, already in place, changes nothing
    const pop = await newSong()
    const start = await pop.saved()
    flushSync(() => choice(pop.host, 'pop').click())
    expect(card(pop.host)).toBeNull()
    expect(await pop.saved()).toEqual(start)
    pop.handle.dispose()
  })

  it('the new-song card closes with ×, Escape and the first note, focus back on the score', async () => {
    const score = (host: HTMLElement) => host.querySelector<HTMLElement>('.music-score')!
    // ×: the shared dialog close button, named Close
    const x = await newSong()
    const close = card(x.host)!.querySelector<HTMLButtonElement>(
      `button.gladoffice-dialog-close[aria-label="${en.close}"]`,
    )!
    flushSync(() => close.click())
    expect(card(x.host)).toBeNull()
    expect(document.activeElement).toBe(score(x.host))
    x.handle.dispose()
    // Escape, from wherever the focus is in the card
    const esc = await newSong()
    flushSync(() =>
      choice(esc.host, 'rock').dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
      ),
    )
    expect(card(esc.host)).toBeNull()
    expect(document.activeElement).toBe(score(esc.host))
    expect((await esc.saved()).tracks.map((t) => t.id)).toContain('arp')
    esc.handle.dispose()
    // the first note written
    const note = await newSong()
    const key = (k: string) =>
      flushSync(() =>
        score(note.host).dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true })),
      )
    score(note.host).focus()
    key('ArrowRight')
    key('c')
    await vi.waitFor(() => expect(card(note.host)).toBeNull())
    note.handle.dispose()
  })
})
