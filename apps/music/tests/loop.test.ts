// SPDX-License-Identifier: Apache-2.0
// Selecting bars and looping them (docs/spec/music.md, Transport).
import { describe, expect, it } from 'vitest'
import {
  TICKS_PER_QUARTER,
  applyMusicOps,
  arrange,
  parseMusicFile,
  type MusicDoc,
} from '@gladoffice/music-core'
import sample from '../../../fixtures/music/morning-light.gladmusic?raw'
import { secondsAt } from '@gladoffice/music-core'
import { cursorX, tickAtX } from '../src/layout'
import {
  barsAt,
  barsOf,
  displayBars,
  loopRange,
  playbackAt,
  secondsAtBar,
  secondsAtTick,
  selectBar,
  wrapPosition,
} from '../src/loop'
import type { DrawnBar } from '../src/notation'

const doc = () => parseMusicFile(sample)
const spb = 60 / 96

describe('music loop', () => {
  it('selects bars: a click picks a bar, shift extends to a range', () => {
    let selection = selectBar(null, 10, false)
    expect(barsOf(selection)).toEqual({ from: 10, to: 10 })
    selection = selectBar(selection, 13, true)
    expect(barsOf(selection)).toEqual({ from: 10, to: 13 })
    // extending backwards keeps the anchor
    selection = selectBar(selection, 8, true)
    expect(barsOf(selection)).toEqual({ from: 8, to: 10 })
    selection = selectBar(selection, 20, false)
    expect(barsOf(selection)).toEqual({ from: 20, to: 20 })
  })

  it('loops the selected written bars where the form first plays them', () => {
    // B's first bar is written bar 10, 4 beats a bar
    expect(loopRange(doc(), { from: 10, to: 13 })).toEqual({
      start: 40 * spb,
      end: 56 * spb,
    })
    // the score lists the sections once: a bar plays where the form first has it
    const twice = applyMusicOps(doc(), [{ op: 'set_form', form: ['a', 'intro', 'a'] }]) as {
      doc: MusicDoc
    }
    expect(displayBars(twice.doc)).toHaveLength(27)
    // Intro (bars 0-1 of the score) plays after A here: from beat 32
    expect(loopRange(twice.doc, { from: 0, to: 1 })).toEqual({
      start: 32 * spb,
      end: 40 * spb,
    })
  })

  it('loops the whole song when no bars are selected', () => {
    expect(loopRange(doc(), null)).toEqual({ start: 0, end: 108 * spb })
  })

  it('maps a playing time to the written bar of the current pass', () => {
    const twice = applyMusicOps(doc(), [{ op: 'set_form', form: ['intro', 'a', 'a'] }]) as {
      doc: MusicDoc
    }
    const arrangement = arrange(twice.doc)
    // the second pass of A starts at timeline bar 10: beat 40
    const at = playbackAt(arrangement, secondsAt(arrangement, 41))!
    expect(at.bar).toMatchObject({ section: { id: 'a' }, bar: 1, pass: 1 })
    expect(at.tick).toBe(48)
    const first = playbackAt(arrangement, secondsAt(arrangement, 9))!
    expect(first.bar).toMatchObject({ section: { id: 'a' }, bar: 1, pass: 0 })
  })

  it('keeps the cursor at the last bar during the sound tail', () => {
    const arrangement = arrange(doc())
    const last = arrangement.bars.at(-1)!
    const end = secondsAt(arrangement, last.start + last.beats)
    for (const seconds of [end, end + 2]) {
      const position = playbackAt(arrangement, seconds)
      expect(position?.bar).toBe(last)
      expect(position?.tick).toBe(last.beats * TICKS_PER_QUARTER)
    }
  })

  it('maps loop bands back through a tempo ramp and a pickup', () => {
    const changed = applyMusicOps(doc(), [
      {
        op: 'set_bar',
        section: 'intro',
        bar: 1,
        partial: 48,
        tempo: 120,
        ramp: { bpm: 60, bars: 2 },
      },
      { op: 'set_bar', section: 'intro', bar: 2, timeSig: [3, 4] },
    ]) as { doc: MusicDoc }
    const range = loopRange(changed.doc, { from: 0, to: 1 })
    expect(range.end).toBeGreaterThan(2)
    expect(range.end).toBeLessThan(4)
    expect(barsAt(changed.doc, range)).toEqual({ from: 0, to: 1 })
  })

  it('wraps playback inside the loop', () => {
    const loop = { start: 10, end: 14 }
    expect(wrapPosition(9, loop)).toBe(9)
    expect(wrapPosition(12, loop)).toBe(12)
    expect(wrapPosition(14, loop)).toBe(10)
    expect(wrapPosition(15.5, loop)).toBe(11.5)
    expect(wrapPosition(23, loop)).toBe(11)
    expect(wrapPosition(5, null)).toBe(5)
  })

  it('music layout maps a cursor x back to its tick', () => {
    // a 4/4 bar (1920 ticks) whose quarters sit unevenly, as notation spaces them
    const bar = {
      x: 100,
      width: 400,
      notesX: 130,
      staves: [
        {
          events: [0, 480, 960, 1440].map((start, i) => ({
            start,
            ticks: 480,
            rest: false,
            x: [130, 200, 330, 400][i]!,
          })),
        },
      ],
    } as unknown as DrawnBar
    for (const tick of [0, 100, 480, 700, 960, 1500, 1919])
      expect(tickAtX(bar, cursorX(bar, tick, 1920), 1920)).toBeCloseTo(tick, 6)
    // before the first note is the bar's start, past the barline its end
    expect(tickAtX(bar, 90, 1920)).toBe(0)
    expect(tickAtX(bar, 600, 1920)).toBe(1920)
  })

  it('maps a bar and tick back to seconds, nearest to playback where the form repeats a bar', () => {
    const arrangement = arrange(doc())
    // the full score: bar 10 of the timeline starts at beat 40
    expect(secondsAtTick(arrangement, 10, TICKS_PER_QUARTER)).toBeCloseTo(41 * spb, 9)
    const back = playbackAt(arrangement, secondsAtTick(arrangement, 10, 2 * TICKS_PER_QUARTER))!
    expect(back.index).toBe(10)
    expect(back.tick).toBeCloseTo(2 * TICKS_PER_QUARTER, 6)
    // the melody score: A's bar 1 plays twice in ['a', 'intro', 'a']
    const twice = (
      applyMusicOps(doc(), [{ op: 'set_form', form: ['a', 'intro', 'a'] }]) as { doc: MusicDoc }
    ).doc
    const played = arrange(twice)
    const first = secondsAtBar(played, 'a', 1, 0, 0)!
    const second = secondsAtBar(played, 'a', 1, 0, 1_000)!
    const last = played.bars.reduce(
      (found, b, i) => (b.section.id === 'a' && b.bar === 1 ? i : found),
      -1,
    )
    expect(first).toBe(0)
    expect(last).toBeGreaterThan(0)
    expect(second).toBeCloseTo(secondsAtTick(played, last, 0), 9)
    expect(second).toBeGreaterThan(first)
    expect(secondsAtBar(played, 'nowhere', 1, 0, 0)).toBeNull()
  })
})
