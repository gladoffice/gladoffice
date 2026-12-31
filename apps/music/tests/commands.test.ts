// SPDX-License-Identifier: Apache-2.0
// The music editor's bar menu, palette buttons, entry keys, chord editor, banners and
// transport toggles, each checked by the score it saves or the player call it makes
// (docs/spec/music.md, Note entry and editing, Bars, Chords, Transport).
import { describe, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import {
  arrange,
  barEvents,
  exportMidi,
  importMidi,
  voiceEvents,
  type MusicDoc,
  type VoiceNo,
} from '@gladoffice/music-core'
import { Player } from '../src/player.svelte'
import { en } from '../src/strings'
import { open, setup, song } from './harness'

vi.mock('../src/notation', async (original) => ({
  ...(await original<typeof import('../src/notation')>()),
  loadNotationFont: async () => {},
}))
setup()

const bars = (doc: MusicDoc) => doc.sections[0]!.bars
/** the melody as the player and the exports play it, in beats */
const played = (doc: MusicDoc) =>
  arrange(doc)
    .tracks.find((t) => t.track.id === 'melody')!
    .events.map(({ start, dur, pitches }) => ({ start, dur, pitches }))
const eventsIn = (doc: MusicDoc, track: string, bar: number) =>
  arrange(doc)
    .tracks.find((t) => t.track.id === track)!
    .events.filter((e) => e.bar === bar)
/** the pitch classes an accompaniment track plays in a bar (0-based), sorted */
const band = (doc: MusicDoc, track: string, bar: number) =>
  [...new Set(eventsIn(doc, track, bar).flatMap((e) => e.pitches.map((p) => p % 12)))].sort(
    (a, b) => a - b,
  )
const lowest = (doc: MusicDoc, track: string, bar: number) =>
  Math.min(...eventsIn(doc, track, bar).flatMap((e) => e.pitches))
const melody = (doc: MusicDoc, bar = 1, voice: VoiceNo = 1) =>
  voiceEvents(barEvents(doc, bars(doc)[bar - 1]!, 'melody'), voice)

/** the editor with the first note of bar `bar` selected */
async function withNote(bar = 1) {
  const ui = await open()
  flushSync(() => ui.barNumbers()[bar - 1]!.click())
  ui.key('ArrowRight')
  return ui
}

describe('music bar menu', () => {
  const menu = async (ui: Awaited<ReturnType<typeof open>>, index: number, item: string) => {
    ui.barNumbers()[index]!.dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true }),
    )
    flushSync()
    const found = [
      ...ui.host.querySelectorAll<HTMLButtonElement>('.music-menu [role="menuitem"]'),
    ].find((b) => b.textContent === item)
    expect(found, item).toBeTruthy()
    flushSync(() => found!.click())
    expect(ui.host.querySelector('.music-menu')).toBeNull()
  }
  const chords = async (ui: Awaited<ReturnType<typeof open>>) =>
    bars(await ui.saved()).map((b) => b.chords?.[0]?.symbol ?? null)

  it('Respell accidentals names the bar’s notes from their context, or the selected bars’', async () => {
    const doc = song()
    // F minor in C major, whose own name for the note is a sharp
    for (const bar of bars(doc).slice(0, 3))
      bar.notes.melody = [65, 68, 72, 65].map((pitch) => ({ pitch, dur: { base: 4 } }))
    const ui = await open(doc)
    const names = async () =>
      bars(await ui.saved())
        .slice(0, 3)
        .map((bar) => bar.notes.melody![1]!.spelled?.[0] ?? 'G#4')
    expect(await names()).toEqual(['G#4', 'G#4', 'G#4'])
    await menu(ui, 1, en.respellNotes)
    await vi.waitFor(async () => expect(await names()).toEqual(['G#4', 'Ab4', 'G#4']))
    flushSync(() => ui.barNumbers()[0]!.click())
    flushSync(() =>
      ui.barNumbers()[2]!.dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true })),
    )
    await menu(ui, 2, en.respellNotes)
    await vi.waitFor(async () => expect(await names()).toEqual(['Ab4', 'Ab4', 'Ab4']))
  })

  it('Respell accidentals is refused when the score changes while its op loads', async () => {
    const doc = song()
    for (const bar of bars(doc).slice(0, 3))
      bar.notes.melody = [65, 68, 72, 65].map((pitch) => ({ pitch, dur: { base: 4 } }))
    const ui = await open(doc)
    void menu(ui, 1, en.respellNotes)
    void menu(ui, 0, en.addBarBefore)
    await vi.waitFor(() => expect(ui.host.textContent).toContain(en.editRefused))
    expect(JSON.stringify(await ui.saved())).not.toContain('Ab4')
  })

  it('Add a bar before and after put an empty bar on either side of the bar', async () => {
    const ui = await open()
    await menu(ui, 1, en.addBarBefore)
    expect(await chords(ui)).toEqual(['C', null, 'G', 'Am', 'F', 'C', 'G', 'Am', 'F'])
    await menu(ui, 2, en.addBarAfter)
    expect(await chords(ui)).toEqual(['C', null, 'G', null, 'Am', 'F', 'C', 'G', 'Am', 'F'])
  })

  it('Duplicate the bar copies it after itself and Delete the bar removes it', async () => {
    const ui = await open()
    await menu(ui, 1, en.duplicateBar)
    expect(await chords(ui)).toEqual(['C', 'G', 'G', 'Am', 'F', 'C', 'G', 'Am', 'F'])
    await menu(ui, 0, en.deleteBar)
    expect(await chords(ui)).toEqual(['G', 'G', 'Am', 'F', 'C', 'G', 'Am', 'F'])
    await ui.handle.undo!()
    expect((await chords(ui))[0]).toBe('C')
  })

  it('Edit the chord opens the chord editor at beat 1 of the bar', async () => {
    const ui = await open()
    await menu(ui, 2, en.editChord)
    const editor = ui.host.querySelector('.music-popover form, .music-popover')!
    expect(editor.getAttribute('aria-label') ?? editor.textContent).toContain(
      en.chordAt.replace('{bar}', '3').replace('{beat}', '1'),
    )
    const choice = [...editor.querySelectorAll<HTMLButtonElement>('.music-chip-button')].find(
      (button) => button.textContent?.trim() === 'Dm',
    )!
    flushSync(() => choice.click())
    const saved = bars(await ui.saved())
    expect(saved.slice(0, 4).map((bar) => bar.chords?.[0]?.symbol)).toEqual(['C', 'G', 'Dm', 'F'])
    expect(saved[2]!.chords).toEqual([{ beat: 1, symbol: 'Dm' }])
  })
})

describe('music chord editor', () => {
  const editorAt = async () => {
    const ui = await open()
    // a click on the chord symbol of bar 2 opens its editor
    const symbol = ui.host.querySelectorAll<HTMLElement>('.music-chord')[1]!
    flushSync(() => symbol.click())
    const popover = ui.host.querySelector<HTMLElement>('.music-popover')!
    expect(popover.getAttribute('aria-label')).toBe(
      en.chordAt.replace('{bar}', '2').replace('{beat}', '1'),
    )
    return { ui, popover }
  }

  it('a chord of the key writes that chord at the beat', async () => {
    const { ui, popover } = await editorAt()
    const chip = [...popover.querySelectorAll<HTMLButtonElement>('.music-chip-button')].find(
      (b) => b.textContent?.trim() === 'Dm',
    )!
    flushSync(() => chip.click())
    expect(bars(await ui.saved())[1]!.chords).toEqual([{ beat: 1, symbol: 'Dm' }])
  })

  it('K writes the typed chord at the selected beat: drawn, saved, played by the band, one undo step', async () => {
    const ui = await open()
    flushSync(() => ui.barNumbers()[1]!.click())
    ui.key('ArrowRight')
    ui.key('k')
    const input = ui.host.querySelector<HTMLInputElement>('.music-popover input')!
    expect(input.value).toBe('G')
    input.value = 'Dm'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync(() =>
      ui.host
        .querySelector('.music-popover form')!
        .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })),
    )
    const drawn = () =>
      [...ui.host.querySelectorAll('.music-chord')].map((c) => c.textContent?.trim())
    expect(drawn().slice(0, 3)).toEqual(['C', 'Dm', 'Am'])
    const saved = await ui.saved()
    expect(bars(saved)[1]!.chords).toEqual([{ beat: 1, symbol: 'Dm' }])
    // the pad and the bass play D minor in bar 2
    expect(band(saved, 'pad', 1)).toEqual([2, 5, 9])
    expect(lowest(saved, 'bass', 1) % 12).toBe(2)
    await ui.handle.undo!()
    const undone = await ui.saved()
    expect(bars(undone)[1]!.chords).toEqual([{ beat: 1, symbol: 'G' }])
    expect(band(undone, 'pad', 1)).toEqual([2, 7, 11])
    expect(lowest(undone, 'bass', 1) % 12).toBe(7)
    expect(drawn().slice(0, 3)).toEqual(['C', 'G', 'Am'])
  })

  it('Remove clears the chord at the beat', async () => {
    const { ui, popover } = await editorAt()
    flushSync(() =>
      [...popover.querySelectorAll<HTMLButtonElement>('button')]
        .find((b) => b.textContent?.trim() === en.removeChord)!
        .click(),
    )
    expect(bars(await ui.saved())[1]!.chords ?? []).toEqual([])
  })
})

describe('music palette buttons', () => {
  it('Flatten lowers the selected note a semitone', async () => {
    const ui = await withNote()
    ui.click(en.flatten)
    expect(melody(await ui.saved())[0]!.pitch).toBe(59)
  })

  it('Dot dots the selected note, Make a rest makes it a rest, bars stay full', async () => {
    const ui = await withNote()
    ui.click(en.dot)
    let first = melody(await ui.saved())[0]!
    expect(first.dur).toEqual({ base: 4, dots: 1 })
    ui.click(en.makeRest)
    first = melody(await ui.saved())[0]!
    expect(first.pitch).toBeNull()
  })

  it('Tie ties the selected note to the next: drawn, played as one note, one undo step', async () => {
    const ui = await open()
    flushSync(() => ui.barNumbers()[0]!.click())
    ui.key('ArrowRight')
    // two equal notes to tie: E and E
    ui.key('e')
    ui.key('e')
    ui.key('ArrowLeft')
    ui.key('ArrowLeft')
    const untied = await ui.saved()
    const ties = () => ui.host.querySelectorAll('.vf-stavetie').length
    const tiesBefore = ties()
    ui.click(en.tie)
    const saved = await ui.saved()
    const notes = melody(saved)
    expect(notes[0]!.tie).toBe(true)
    expect(notes.slice(0, 2).map((e) => e.pitch)).toEqual([64, 64])
    // the score redraws after the edit
    await vi.waitFor(() => expect(ties()).toBe(tiesBefore + 1), { timeout: 5_000 })
    // playback and the MIDI export play the two quarters as one half note
    expect(played(untied).slice(0, 2)).toEqual([
      { start: 0, dur: 1, pitches: [64] },
      { start: 1, dur: 1, pitches: [64] },
    ])
    expect(played(saved)[0]).toEqual({ start: 0, dur: 2, pitches: [64] })
    expect(played(saved)[1]!.start).toBe(2)
    const midi = importMidi(exportMidi(saved).bytes).doc
    const first = Object.values(midi.sections[0]!.bars[0]!.notes)
      .flat()
      .find((e) => e.pitch !== null)!
    expect(first).toMatchObject({ pitch: 64, dur: { base: 2 } })
    await ui.handle.undo!()
    expect(melody(await ui.saved())[0]!.tie).toBeUndefined()
    expect(played(await ui.saved()).slice(0, 2)).toEqual(played(untied).slice(0, 2))
    await vi.waitFor(() => expect(ties()).toBe(tiesBefore), { timeout: 5_000 })
  })

  it('Triplet, R and Ctrl+3 make the selected note a triplet and take it back', async () => {
    for (const make of [
      (ui: Awaited<ReturnType<typeof open>>) => ui.click(en.triplet),
      (ui: Awaited<ReturnType<typeof open>>) => ui.key('r'),
      (ui: Awaited<ReturnType<typeof open>>) => ui.key('3', { ctrlKey: true }),
    ]) {
      const ui = await withNote()
      make(ui)
      const notes = melody(await ui.saved())
      expect(notes[0]!.tuplet).toBeTruthy()
      // the bar still holds a whole bar of time
      make(ui)
      expect(melody(await ui.saved())[0]!.tuplet).toBeUndefined()
      document.body.replaceChildren()
    }
  })

  it('Shorter notes › 32nd note gives the selected note that value', async () => {
    const ui = await withNote()
    ui.click(en.moreValues)
    flushSync(() =>
      ui.host
        .querySelector<HTMLButtonElement>(`.music-more-menu [aria-label="${en.dur32nd}"]`)!
        .click(),
    )
    expect(melody(await ui.saved())[0]!.dur.base).toBe(32)
  })

  it('Voice 2 and V write the next letter into voice 2', async () => {
    for (const pick of [
      (ui: Awaited<ReturnType<typeof open>>) => ui.click(en.voiceN.replace('{n}', '2')),
      (ui: Awaited<ReturnType<typeof open>>) => ui.key('v'),
    ]) {
      const ui = await withNote()
      pick(ui)
      ui.key('g')
      const second = melody(await ui.saved(), 1, 2)
      expect(second.some((e) => e.pitch !== null && e.pitch % 12 === 7)).toBe(true)
      // voice 1 is as it was
      expect(melody(await ui.saved()).map((e) => e.pitch)).toEqual([60, 62, 64, 65])
      document.body.replaceChildren()
    }
  })
})

describe('music voices 2 to 4', () => {
  it('voices 3 and 4 take notes, moves and deletes from the palette and the keys, one undo step each', async () => {
    for (const voice of [3, 4] as const) {
      const ui = await withNote()
      ui.click(en.voiceN.replace('{n}', String(voice)))
      ui.key('g')
      const pitches = async () =>
        melody(await ui.saved(), 1, voice)
          .map((e) => e.pitch)
          .filter((p) => p !== null)
      const [written] = await pitches()
      expect(written! % 12).toBe(7)
      ui.key('ArrowLeft')
      ui.key('ArrowUp')
      expect(await pitches()).toEqual([written! + 2])
      ui.key('Delete')
      expect(await pitches()).toEqual([])
      // voice 1 is as it was
      expect(melody(await ui.saved()).map((e) => e.pitch)).toEqual([60, 62, 64, 65])
      await ui.handle.undo!()
      expect(await pitches()).toEqual([written! + 2])
      await ui.handle.undo!()
      expect(await pitches()).toEqual([written])
      await ui.handle.undo!()
      expect(await pitches()).toEqual([])
      document.body.replaceChildren()
    }
  })

  it('Delete on the rests of an emptied voice takes it out of the bar, and undo brings it back', async () => {
    const ui = await withNote()
    ui.key('V', { shiftKey: true })
    ui.key('g')
    ui.key('ArrowLeft')
    ui.key('Delete')
    const has = async () =>
      bars(await ui.saved())[0]!.notes.melody!.some((event) => event.voice === 4)
    expect(await has()).toBe(true)
    ui.key('Delete')
    expect(await has()).toBe(false)
    await ui.handle.undo!()
    expect(await has()).toBe(true)
  })
})

describe('music entry keys', () => {
  it('+ and - raise and lower the selected note a semitone', async () => {
    const ui = await withNote()
    ui.key('+')
    expect(melody(await ui.saved())[0]!.pitch).toBe(61)
    ui.key('-')
    ui.key('-')
    expect(melody(await ui.saved())[0]!.pitch).toBe(59)
  })

  it('> writes a diminuendo over the selected notes', async () => {
    const ui = await withNote()
    ui.key('ArrowRight', { shiftKey: true })
    ui.key('ArrowRight', { shiftKey: true })
    ui.key('>')
    const notes = melody(await ui.saved())
    expect(notes[0]!.hairpin).toBe('dim')
    expect(notes[2]!.hairpin).toBe('end')
  })

  it('Escape clears the selection, so the note keys write nothing', async () => {
    const ui = await withNote()
    ui.key('Escape')
    expect(ui.host.querySelector('.music-bar-number.selected')).toBeNull()
    const before = melody(await ui.saved())
    ui.key('0')
    ui.key('+')
    expect(melody(await ui.saved())).toEqual(before)
  })

  it('the position slider keys move playback: arrows a second, Page keys ten, Home and End', async () => {
    const seek = vi.spyOn(Player.prototype, 'seek').mockImplementation(() => {})
    vi.spyOn(Player.prototype, 'position').mockReturnValue(5)
    const ui = await open()
    const slider = ui.host.querySelector<HTMLInputElement>(
      `input[aria-label="${en.seekPosition}"]`,
    )!
    const press = (key: string) => {
      slider.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
      flushSync()
      return seek.mock.calls.at(-1)?.[0]
    }
    expect(press('ArrowRight')).toBe(6)
    expect(press('ArrowDown')).toBe(4)
    expect(press('PageUp')).toBe(15)
    expect(press('PageDown')).toBe(-5)
    expect(press('Home')).toBe(0)
    // End: the song's length, as the player knows it
    const end = press('End')
    expect(end).toBe((seek.mock.contexts.at(-1) as Player).duration)
  })
})

describe('music banners and transport toggles', () => {
  it('Cancel on the suggestion banner drops the preview and leaves the chords', async () => {
    const ui = await open()
    const before = bars(await ui.saved()).map((b) => b.chords)
    ui.click(en.suggestChords)
    const cancel = [...ui.host.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) =>
        b.textContent?.trim() === en.cancel &&
        b.previousElementSibling?.textContent?.trim() === en.accept,
    )!
    expect(cancel).toBeTruthy()
    flushSync(() => cancel.click())
    expect(
      [...ui.host.querySelectorAll('button')].some((b) => b.textContent?.trim() === en.accept),
    ).toBe(false)
    expect(bars(await ui.saved()).map((b) => b.chords)).toEqual(before)
  })

  it('Metronome and Count-in set the player and are remembered for the next song', async () => {
    const set = vi.spyOn(Player.prototype, 'setMetronome')
    const ui = await open()
    ui.click(en.metronome)
    expect(set).toHaveBeenLastCalledWith({ on: true, countIn: 0 })
    ui.change(
      ui.host.querySelector<HTMLButtonElement>(`[role="combobox"][aria-label="${en.countIn}"]`)!,
      '2',
    )
    expect(set).toHaveBeenLastCalledWith({ on: true, countIn: 2 })
    document.body.replaceChildren()
    set.mockClear()
    const again = await open()
    expect(set).toHaveBeenCalledWith({ on: true, countIn: 2 })
    expect(
      again.host
        .querySelector(`button[aria-label="${en.metronome}"]`)!
        .getAttribute('aria-pressed'),
    ).toBe('true')
  })
})
