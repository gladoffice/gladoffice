// SPDX-License-Identifier: Apache-2.0
/** Accompaniment styles (docs/spec/music.md, Accompaniment styles). */
import { describe, expect, it } from 'vitest'
import {
  ACCOMPANIMENT_STYLES,
  accompanimentStyleOps,
  applyMusicOps,
  arrange,
  defaultTracks,
  fittingStyles,
  newScore,
  type ArpPattern,
  type BassPattern,
  type DrumPattern,
  type MusicDoc,
} from '../src'

function applied(doc: MusicDoc, ops: unknown[]): MusicDoc {
  const result = applyMusicOps(doc, ops)
  if ('failure' in result) throw new Error(JSON.stringify(result.failure))
  return result.doc
}
const track = (doc: MusicDoc, id: string) => doc.tracks.find((t) => t.id === id)!

describe('accompaniment styles', () => {
  it("every accompaniment style sets the band's patterns, keeping registers, overrides and other drum voices", () => {
    const base = applied(newScore('Song'), [
      { op: 'addTrack', kind: 'notes', preset: 'clap', name: 'Clap notes' },
      { op: 'addTrack', kind: 'auto', role: 'drums', drum: 'hat', preset: 'shaker', id: 'shaker' },
      {
        op: 'setTrackPattern',
        track: 'kick',
        section: newScore().sections[0]!.id,
        pattern: null,
      },
    ])
    const lowArp = { ...(track(base, 'arp').pattern as ArpPattern), low: 72 }
    const doc = applied(base, [{ op: 'setTrackPattern', track: 'arp', pattern: lowArp }])
    for (const style of ACCOMPANIMENT_STYLES.filter((s) => s.meter[0] === 4)) {
      const ops = accompanimentStyleOps(doc, style.id)
      // only pattern defaults, never an override
      expect(ops.every((op) => op.op === 'setTrackPattern' && !('section' in op))).toBe(true)
      const after = applied(doc, ops)
      expect(track(after, 'arp').pattern).toMatchObject({
        role: 'arp',
        low: 72,
        rootLow: lowArp.rootLow,
      })
      expect((track(after, 'bass').pattern as BassPattern).low).toBe(
        (track(doc, 'bass').pattern as BassPattern).low,
      )
      expect((track(after, 'kick').pattern as DrumPattern).steps).toHaveLength(16)
      // the shaker (another drum voice) and the kick's override stay
      expect(track(after, 'shaker').pattern).toEqual(track(doc, 'shaker').pattern)
      expect(after.sections[0]!.patterns).toEqual(doc.sections[0]!.patterns)
    }
    // Pop is the starter band's own patterns
    const pop = applied(doc, accompanimentStyleOps(doc, 'pop'))
    const band = defaultTracks()
    for (const id of ['bass', 'kick', 'snare', 'hat'])
      expect(track(pop, id).pattern).toEqual(band.find((t) => t.id === id)!.pattern)
    // the styles differ from each other
    const rock = applied(doc, accompanimentStyleOps(doc, 'rock'))
    expect(track(rock, 'bass').pattern).not.toEqual(track(pop, 'bass').pattern)
  })

  it('styles are offered by meter and their drum rows fit the bar', () => {
    const ids = (timeSig: [number, number]) => {
      const doc = newScore('Song')
      doc.global.timeSig = timeSig
      return fittingStyles(doc).map((s) => s.id)
    }
    expect(ids([4, 4])).toEqual([
      'pop',
      'ballad',
      'rock',
      'disco',
      'bossa',
      'latin',
      'funk',
      'reggae',
      'country',
    ])
    expect(ids([2, 4])).toContain('rock')
    expect(ids([3, 4])).toEqual(['waltz'])
    expect(ids([6, 8])).toEqual(['ballad68'])
    expect(ids([12, 8])).toEqual(['ballad68'])
    expect(ids([5, 4])).toEqual(['fiveFour'])
    expect(ids([7, 8])).toEqual([])
    const waltz = applied(newScore('Song'), [{ op: 'setGlobal', timeSig: [3, 4] }])
    const after = applied(waltz, accompanimentStyleOps(waltz, 'waltz'))
    for (const id of ['kick', 'snare', 'hat'])
      expect((track(after, id).pattern as DrumPattern).steps).toHaveLength(12)
    const twoFour = applied(newScore('Song'), [{ op: 'setGlobal', timeSig: [2, 4] }])
    expect(
      (
        track(applied(twoFour, accompanimentStyleOps(twoFour, 'rock')), 'hat')
          .pattern as DrumPattern
      ).steps,
    ).toHaveLength(8)
  })

  it('every style fills each bar of its own meter and of one twice as long, and no more', () => {
    for (const style of ACCOMPANIMENT_STYLES)
      for (const times of [1, 2]) {
        const [n, unit] = style.meter
        if (n * times > 16) continue
        const start = applied(newScore('Song'), [
          { op: 'setGlobal', timeSig: [n * times, unit] },
          { op: 'setChord', section: 'a', bar: 1, symbol: 'Am' },
        ])
        const doc = applied(start, [{ op: 'setAccompanimentStyle', style: style.id }])
        const { tracks, bars } = arrange(doc)
        const own = (n * 4) / unit
        for (const role of ['arp', 'bass'] as const) {
          const starts = tracks
            .find((t) => t.track.role === role)!
            .events.filter((e) => e.bar === 0)
            .map((e) => e.start)
          const first = starts.filter((at) => at < own)
          expect(first.length, `${style.id} ${role}`).toBeGreaterThan(0)
          // the second half of a double bar is the first again
          if (times === 2)
            expect(starts.filter((at) => at >= own).map((at) => at - own)).toEqual(first)
        }
        for (const { events } of tracks)
          for (const e of events) {
            expect(e.start).toBeLessThan(bars[e.bar]!.start + bars[e.bar]!.beats)
            expect(e.vel).toBeGreaterThan(0)
          }
      }
  })

  it('in half its meter a style keeps its drums and holds no bass note past the bar', () => {
    const doc = applied(newScore('Song'), [{ op: 'setGlobal', timeSig: [2, 4] }])
    const styles = fittingStyles(doc)
    expect(styles.map((s) => s.id)).toContain('latin')
    expect(styles.map((s) => s.id)).not.toContain('reggae')
    for (const { id } of styles) {
      const { tracks, bars } = arrange(applied(doc, [{ op: 'setAccompanimentStyle', style: id }]))
      const struck = tracks.filter((t) => ['kick', 'snare'].includes(t.track.id))
      expect(struck.flatMap((t) => t.events).length, id).toBeGreaterThan(0)
      for (const e of tracks.find((t) => t.track.role === 'bass')!.events)
        expect(e.start + e.dur).toBeLessThanOrEqual(bars[e.bar]!.start + bars[e.bar]!.beats)
    }
  })

  it("setAccompanimentStyle sets a style's patterns and refuses one that does not fit", () => {
    const doc = newScore('Song')
    const rock = applyMusicOps(doc, [{ op: 'setAccompanimentStyle', style: 'rock' }])
    if ('failure' in rock) throw new Error(JSON.stringify(rock.failure))
    expect(rock.doc).toEqual(applied(doc, accompanimentStyleOps(doc, 'rock')))
    expect(rock.summary[0]).toMatch(/rock/i)
    const waltz = applyMusicOps(doc, [{ op: 'setAccompanimentStyle', style: 'waltz' }])
    expect(waltz).toMatchObject({ failure: { index: 0, reason: 'op_rejected' } })
    expect(('failure' in waltz && waltz.failure.error) || '').toContain('pop, ballad')
    const bandless = applied(
      doc,
      doc.tracks.filter((t) => t.kind === 'auto').map((t) => ({ op: 'deleteTrack', track: t.id })),
    )
    expect(applyMusicOps(bandless, [{ op: 'setAccompanimentStyle', style: 'pop' }])).toMatchObject({
      failure: { reason: 'op_rejected' },
    })
    expect(applyMusicOps(doc, [{ op: 'setAccompanimentStyle', style: 'polka' }])).toMatchObject({
      failure: { index: 0 },
    })
  })

  it("a style for one section writes that section's overrides and none silences it", () => {
    const start = applied(newScore('Song'), [{ op: 'addSection', name: 'B' }])
    const a = start.sections[0]!.id
    // a bar of A plays its own kick: a style keeps it, none removes it
    const kick = track(start, 'kick').pattern
    const doc = applied(start, [
      { op: 'setTrackPattern', track: 'kick', section: a, bar: 1, pattern: kick },
    ])
    const rock = applied(doc, [{ op: 'setAccompanimentStyle', style: 'rock', section: a }])
    // the defaults and section B are untouched
    expect(rock.tracks).toEqual(doc.tracks)
    expect(rock.sections[1]).toEqual(doc.sections[1])
    // A's overrides are the whole-song style's patterns
    const whole = applied(doc, accompanimentStyleOps(doc, 'rock'))
    const inA = rock.sections[0]!.patterns!
    for (const id of ['arp', 'bass', 'kick', 'snare', 'hat'])
      expect(inA[id]).toEqual(track(whole, id).pattern)
    expect(inA.pad).toBeUndefined()
    expect(rock.sections[0]!.bars[0]!.patterns).toEqual({ kick })
    // none silences every auto track in A, keeping the tracks
    const none = applied(rock, [{ op: 'setAccompanimentStyle', style: 'none', section: a }])
    expect(none.tracks).toEqual(doc.tracks)
    const autos = doc.tracks.filter((t) => t.kind === 'auto').map((t) => t.id)
    expect(none.sections[0]!.patterns).toEqual(Object.fromEntries(autos.map((id) => [id, null])))
    expect(none.sections[1]).toEqual(doc.sections[1])
    expect(none.sections[0]!.bars[0]!.patterns).toBeUndefined()
    // a style that changes none of the band (a pad alone) is refused: no empty undo step
    const padOnly = applied(
      doc,
      ['arp', 'bass', 'kick', 'snare', 'hat'].map((id) => ({ op: 'deleteTrack', track: id })),
    )
    expect(
      applyMusicOps(padOnly, [{ op: 'setAccompanimentStyle', style: 'rock', section: a }]),
    ).toMatchObject({ failure: { reason: 'op_rejected' } })
    // a style for A again lifts the silence, the pad inheriting
    const pop = applied(none, [{ op: 'setAccompanimentStyle', style: 'pop', section: a }])
    expect(pop.sections[0]!.patterns!.pad).toBeUndefined()
    expect(pop.sections[0]!.patterns!.bass).toEqual(track(doc, 'bass').pattern)
    expect(
      applyMusicOps(doc, [{ op: 'setAccompanimentStyle', style: 'pop', section: 'zz' }]),
    ).toMatchObject({ failure: { index: 0 } })
  })

  it('setAccompanimentStyle none deletes every auto track and keeps the notes and chords', () => {
    const start = newScore('Song')
    const doc = applied(start, [
      { op: 'setGlobal', timeSig: [6, 8] },
      { op: 'setChord', section: start.sections[0]!.id, bar: 1, symbol: 'Am' },
    ])
    const none = applyMusicOps(doc, [{ op: 'setAccompanimentStyle', style: 'none' }])
    if ('failure' in none) throw new Error(JSON.stringify(none.failure))
    expect(none.doc.tracks.map((t) => t.kind)).toEqual(
      doc.tracks.filter((t) => t.kind === 'notes').map(() => 'notes'),
    )
    expect(none.doc.sections).toEqual(doc.sections)
    expect(none.summary[0]).toMatch(/no accompaniment/i)
    // nothing left to remove, or nothing but the band: refused
    expect(applyMusicOps(none.doc, [{ op: 'setAccompanimentStyle', style: 'none' }])).toMatchObject(
      { failure: { reason: 'op_rejected' } },
    )
    const bandOnly = { ...doc, tracks: doc.tracks.filter((t) => t.kind === 'auto') }
    // with a section, a band of auto tracks alone is fine: nothing is deleted
    expect(
      'doc' in
        applyMusicOps(bandOnly, [
          { op: 'setAccompanimentStyle', style: 'none', section: doc.sections[0]!.id },
        ]),
    ).toBe(true)
    expect(applyMusicOps(bandOnly, [{ op: 'setAccompanimentStyle', style: 'none' }])).toMatchObject(
      { failure: { reason: 'op_rejected' } },
    )
  })
})
