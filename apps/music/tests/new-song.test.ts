// SPDX-License-Identifier: Apache-2.0
// The new-song card (docs/spec/music/editor.md, New song).
import { describe, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import { applyMusicOps } from '@gladoffice/music-core'
import { open, setup } from './harness'
import { pick } from './select-helpers'
import { isSilent, melodyIsEmpty, starterScore } from '../src/starter'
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
      en.style_latin,
      en.style_funk,
      en.style_reggae,
      en.style_country,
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
    // a letter typed on the card, as it says: the card goes and the score writes the note
    const note = await newSong()
    flushSync(() =>
      (document.activeElement as HTMLElement).dispatchEvent(
        new KeyboardEvent('keydown', { key: 'c', bubbles: true, cancelable: true }),
      ),
    )
    expect(card(note.host)).toBeNull()
    expect(melodyIsEmpty(await note.saved())).toBe(false)
    note.handle.dispose()
    // on a Russian layout the letter is the one of the key's place
    const russian = await newSong()
    flushSync(() =>
      (document.activeElement as HTMLElement).dispatchEvent(
        new KeyboardEvent('keydown', { key: 'с', code: 'KeyC', bubbles: true, cancelable: true }),
      ),
    )
    expect(card(russian.host)).toBeNull()
    expect(melodyIsEmpty(await russian.saved())).toBe(false)
    russian.handle.dispose()
    // any edit, here the Tracks tab's style, closes it and keeps the edit
    const panel = await newSong()
    pick(
      panel.host.querySelector<HTMLButtonElement>(
        `[role="combobox"][aria-label="${en.accompanimentStyle}"]`,
      )!,
      'rock',
    )
    expect(card(panel.host)).toBeNull()
    expect((await panel.saved()).tracks.find((t) => t.id === 'bass')!.pattern).toMatchObject({
      hits: { length: 8 },
    })
    panel.handle.dispose()
  })

  it('a song silenced in every section by No accompaniment has nothing to play', () => {
    const start = starterScore('Song')
    const doc = applyMusicOps(start, [
      { op: 'setAccompanimentStyle', style: 'none', section: start.sections[0]!.id },
    ])
    if ('failure' in doc) throw new Error(JSON.stringify(doc.failure))
    expect(isSilent(start)).toBe(false)
    expect(isSilent(doc.doc)).toBe(true)
  })

  it('a bar override after No accompaniment plays, a section out of the Form does not', () => {
    const start = starterScore('Song')
    const section = start.sections[0]!.id
    const bass = start.tracks.find((t) => t.role === 'bass')!
    const back = applyMusicOps(start, [
      { op: 'setAccompanimentStyle', style: 'none', section },
      { op: 'setTrackPattern', track: bass.id, section, bar: 1, pattern: bass.pattern! },
    ])
    if ('failure' in back) throw new Error(JSON.stringify(back.failure))
    expect(isSilent(back.doc)).toBe(false)
    const left = applyMusicOps(start, [
      { op: 'duplicateSection', section },
      { op: 'setForm', form: [section] },
      { op: 'setAccompanimentStyle', style: 'none', section },
    ])
    if ('failure' in left) throw new Error(JSON.stringify(left.failure))
    expect(left.doc.form).toEqual([section])
    expect(left.doc.sections).toHaveLength(2)
    expect(isSilent(left.doc)).toBe(true)
    // a grace note before a rest sounds nothing either: Play's arrangement decides
    const doc = structuredClone(left.doc)
    const melody = doc.tracks.find((t) => t.kind === 'notes')!.id
    doc.sections[0]!.bars[0]!.notes[melody] = [
      { pitch: 62, dur: { base: 8 }, grace: 'acciaccatura' },
      { pitch: null, dur: { base: 1 } },
    ]
    expect(isSilent(doc)).toBe(true)
  })
})
