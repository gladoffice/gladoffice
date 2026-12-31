// SPDX-License-Identifier: Apache-2.0
// Tablature drawn and edited (docs/spec/music/editor.md, Tablature).
import { flushSync } from 'svelte'
import { describe, expect, it, vi } from 'vitest'
import { applyMusicOps, type MusicDoc } from '@gladoffice/music-core'
import { layoutScore } from '../src/full-score'
import { drawSystem } from '../src/notation'
import { tabString } from '../src/marks'
import { noteAt, onTab, staffAt } from '../src/score-hit'
import { en } from '../src/strings'
import { open, score, setupEditor } from './editor-open'
import { entries, pick } from './select-helpers'

vi.mock('../src/notation', async (original) => ({
  ...(await original<typeof import('../src/notation')>()),
  loadNotationFont: async () => {},
}))
setupEditor()

const edited = (doc: MusicDoc, ...ops: object[]) => {
  const result = applyMusicOps(doc, ops)
  if ('failure' in result) throw new Error(result.failure.error)
  return result.doc
}
const TAB = { op: 'setTrackTab', track: 'melody', strings: 'guitar' }
const bar = (notes: string) => ({ op: 'setBarNotes', section: 'a', bar: 1, notes })
const draw = (doc: MusicDoc) => {
  const { spec } = layoutScore(doc, 2000, false)[0]!
  const target = document.body.appendChild(document.createElement('div'))
  return { spec, target, bars: drawSystem(target, spec) }
}

describe('music tablature on the score', () => {
  it('numbers stand under their notes on their strings, a held note has none', () => {
    const { target, bars, spec } = draw(edited(score(), TAB, bar('E4/4 C4+G4/4 A2/4~ A2/4')))
    const staff = bars[0]!.staves[0]!
    expect(staff.tab!.top).toBeGreaterThan(staff.bottom)
    const line = (staff.tab!.bottom - staff.tab!.top) / 5
    const on = staff.events.map((e) =>
      e.frets?.map((f) => [1 + (f.y - staff.tab!.top) / line, f.pitch]),
    )
    expect(on).toEqual([
      [[1, 0]],
      [
        [2, 0],
        [1, 1],
      ],
      [[5, 0]],
      undefined,
    ])
    for (const e of staff.events)
      for (const f of e.frets ?? []) expect(f.x + f.w / 2).toBeCloseTo(e.mid, 3)
    const texts = [...target.querySelectorAll('.vf-music-tab')[0]!.querySelectorAll('text')]
    expect(texts.map((e) => e.textContent).join(' ')).toBe('0 1 3 0 T A B')
    // the staff without tablature is as before
    expect(bars[0]!.staves[1]!.tab).toBeUndefined()
    expect(spec.staves[1]!.tab).toBeUndefined()
    expect(JSON.stringify(layoutScore(score(), 2000, false))).not.toMatch(/"tabs?"|frets/)
  })

  it('the tablature is below the lyrics and moves the next staff down', () => {
    const at = { section: 'a', bar: 1, note: 1, track: 'melody' }
    const lyric = { op: 'setLyric', ...at, text: 'la', lang: 'en' }
    const plain = draw(score()).bars[0]!.staves
    const staves = draw(edited(score(), TAB, lyric)).bars[0]!.staves
    const words = staves[0]!.lyrics!
    expect(staves[0]!.tab!.top).toBeGreaterThan(words.base + 5)
    expect(staves[1]!.top).toBeGreaterThan(staves[0]!.tab!.bottom + 14)
    expect(plain[1]!.top).toBeLessThan(staves[1]!.top)
  })

  it('a click on a number is its note, beside it the bar', () => {
    const { bars } = draw(edited(score(), TAB, bar('E4/4 C4+G4/4 r/2')))
    const staff = bars[0]!.staves[0]!
    const chord = staff.events[1]!
    const upper = chord.frets!.find((f) => f.pitch === 1)!
    expect(staffAt(bars[0]!, upper.y)).toBe(staff)
    expect(noteAt(staff, upper.x + 2, upper.y, 1)).toMatchObject({
      drawn: chord,
      pitch: 1,
      fret: true,
    })
    const beside = staff.tab!.bottom
    expect(onTab(staff, beside)).toBe(true)
    expect(noteAt(staff, upper.x + 2, beside, 1)).toBeUndefined()
    // the heads as before, and a staff below keeps its own clicks
    expect(noteAt(staff, chord.mid, chord.heads[0]!, 1)).toMatchObject({ pitch: 0, fret: false })
    const next = bars[0]!.staves[1]!
    expect(staffAt(bars[0]!, next.top)).toBe(next)
  })

  it('Tablature, Capo and String are one undo step each', async () => {
    const { host, controller } = await open(edited(score(), bar('E4/4 C4+G4/4 r/2')))
    const field = (name: string) => host.querySelector<HTMLElement>(`[data-command="${name}"]`)
    const press = (el: HTMLElement) => flushSync(() => el.click())
    const settings = host.querySelector<HTMLElement>('[data-track="melody"] [aria-expanded]')
    if (!field('music.tablature') && settings) press(settings)
    await vi.waitFor(() => expect(field('music.tablature')).not.toBeNull(), 15_000)
    expect(field('music.capo')).toBeNull()
    pick(field('music.tablature')!, 'guitar')
    expect(controller.doc.tracks[0]!.tab).toEqual({ strings: [64, 59, 55, 50, 45, 40] })
    const capo = field('music.capo') as HTMLInputElement
    capo.value = '2'
    flushSync(() => capo.dispatchEvent(new Event('change', { bubbles: true })))
    expect(controller.doc.tracks[0]!.tab!.capo).toBe(2)
    capo.value = '40'
    flushSync(() => capo.dispatchEvent(new Event('change', { bubbles: true })))
    expect(capo.value).toBe('2')
    controller.undo()
    flushSync()
    expect(controller.doc.tracks[0]!.tab!.capo).toBeUndefined()

    // one note of a chord
    controller.select({ section: 'a', bar: 1, note: 2 }, false, 67)
    flushSync()
    press(
      [...host.querySelectorAll<HTMLElement>('[role="tab"]')].find(
        (tab) => tab.textContent!.trim() === en.marks,
      )!,
    )
    await vi.waitFor(() => expect(field('music.tabString')).not.toBeNull(), 15_000)
    expect(entries(field('music.tabString')!)).toEqual([
      { value: '0', label: 'Automatic' },
      { value: '1', label: '1, fret 3' },
      { value: '2', label: '2, fret 8' },
      { value: '3', label: '3, fret 12' },
      { value: '4', label: '4, fret 17' },
      { value: '5', label: '5, fret 22' },
    ])
    pick(field('music.tabString')!, '3')
    const strings = () => controller.doc.sections[0]!.bars[0]!.notes.melody![1]!.strings
    expect(strings()).toEqual([0, 3])
    controller.undo()
    flushSync()
    expect(strings()).toBeUndefined()
    // nor has a held note one of its own
    const held = tabString({
      doc: edited(score(), TAB, bar('E4/2~ E4/2')),
      track: 'melody',
      selected: [{ section: 'a', bar: 1, note: 2 }],
    })
    expect(held).toBeNull()
    // the whole chord has no one string
    controller.select({ section: 'a', bar: 1, note: 2 })
    flushSync()
    expect((field('music.tabString') as HTMLButtonElement).disabled).toBe(true)
  })
})
