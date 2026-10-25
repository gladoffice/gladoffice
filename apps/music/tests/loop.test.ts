// SPDX-License-Identifier: Apache-2.0
// Selecting bars and looping them (docs/spec/music.md, Transport).
import { describe, expect, it } from 'vitest'
import { applyMusicOps, parseMusicFile, type MusicDoc } from '@gladoffice/music-core'
import sample from '../../../fixtures/music/morning-light.gladmusic?raw'
import { arrange, secondsAt } from '@gladoffice/music-core'
import {
  barsAt,
  barsOf,
  displayBars,
  loopRange,
  playbackAt,
  selectBar,
  wrapPosition,
} from '../src/loop'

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
})
