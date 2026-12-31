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
  parseMusicFile,
  serializeText,
  type ArpPattern,
  type BassPattern,
  type DrumPattern,
  type MusicDoc,
} from '../src'
import { undoable } from './helpers'

function applied(doc: MusicDoc, ops: unknown[]): MusicDoc {
  const result = applyMusicOps(doc, ops)
  if ('failure' in result) throw new Error(JSON.stringify(result.failure))
  return result.doc
}
const fits = (timeSig: readonly [number, number]) =>
  fittingStyles(applied(newScore('Song'), [{ op: 'setGlobal', timeSig }]))[0]!.id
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

  it('drum fills end every section but the last in what the kit plays, and change nothing else', () => {
    const start = applied(newScore('Song'), [
      { op: 'addSection', name: 'B', id: 'b', bars: 2 },
      { op: 'setForm', form: ['a', 'b', 'a'] },
      { op: 'setAccompanimentStyle', style: 'reggae' },
    ])
    const doc = applied(start, [{ op: 'setGlobal', fills: true }])
    const bars = arrange(doc).bars
    const last = doc.sections[0]!.bars.length
    /** a drum's velocities by 16th in a bar of the timeline */
    const row = (score: MusicDoc, id: string, bar: number) => {
      const out = Array<number>(16).fill(0)
      const { events } = arrange(score).tracks.find((t) => t.track.id === id)!
      for (const e of events) if (e.bar === bar) out[(e.start - bars[bar]!.start) * 4] = e.vel
      return out
    }
    const fill = row(doc, 'snare', last - 1)
    // the first half of the bar is the style's; the snare grows to its own loudest hit
    expect(fill.slice(0, 8)).toEqual(row(start, 'snare', last - 1).slice(0, 8))
    expect(fill.slice(8).filter(Boolean)).toHaveLength(7)
    expect(Math.max(...fill)).toBe(0.9)
    expect(row(doc, 'kick', last - 1).slice(8)).toEqual([1, 0, 0, 0, 0, 0, 0, 0])
    expect(
      row(doc, 'hat', last - 1)
        .slice(8)
        .some(Boolean),
    ).toBe(false)
    expect(
      row(doc, 'snare', last + 1)
        .slice(8)
        .filter(Boolean),
    ).toHaveLength(7)
    // no other bar, no other track, and not the song's end
    for (let bar = 0; bar < bars.length; bar++)
      if (bar !== last - 1 && bar !== last + 1)
        for (const id of ['kick', 'snare', 'hat'])
          expect(row(doc, id, bar), `${id} ${bar}`).toEqual(row(start, id, bar))
    const others = (score: MusicDoc) =>
      arrange(score).tracks.filter((t) => t.track.role !== 'drums')
    expect(others(doc).map((t) => t.events)).toEqual(others(start).map((t) => t.events))
    // a bar's own pattern plays as written, and off is the song as it was
    const steps = Array<number>(16).fill(1)
    const pattern = { role: 'drums', steps }
    const own = applied(doc, [
      { op: 'setTrackPattern', track: 'snare', section: 'a', bar: last, pattern },
    ])
    expect(row(own, 'snare', last - 1)).toEqual(steps)
    const off = applied(doc, [{ op: 'setGlobal', fills: false }])
    expect(serializeText(off)).toBe(serializeText(start))
  })

  it('a drum fill takes a beat of a short or compound bar and stays in the bar', () => {
    for (const [timeSig, steps] of [
      [[2, 4], 4],
      [[3, 4], 4],
      [[6, 8], 6],
      [[7, 8], 4],
      [[5, 4], 8],
    ] as const) {
      const doc = applied(newScore('Song'), [
        { op: 'setGlobal', timeSig, fills: true },
        { op: 'addSection', name: 'B' },
        ...(timeSig[0] === 7 ? [] : [{ op: 'setAccompanimentStyle', style: fits(timeSig) }]),
      ])
      const { bars, tracks } = arrange(doc)
      const bar = doc.sections[0]!.bars.length - 1
      const end = bars[bar]!.start + bars[bar]!.beats
      const hits = (id: string) =>
        tracks.find((t) => t.track.id === id)!.events.filter((e) => e.bar === bar)
      const at = end - steps / 4
      expect(hits('snare').at(-1)!.start, `${timeSig}`).toBe(end - 0.25)
      expect(hits('snare').some((e) => e.start === at)).toBe(true)
      expect(hits('hat').some((e) => e.start >= at)).toBe(false)
      expect(hits('hat').length).toBeGreaterThan(0)
    }
  })

  it('a drum fill comes where a jump ends the section', () => {
    const doc = applied(newScore('Song'), [
      { op: 'setGlobal', fills: true },
      { op: 'setBar', section: 'a', bar: 2, fine: true },
      { op: 'setBar', section: 'a', bar: 4, jump: 'dc' },
      { op: 'addSection', name: 'B' },
    ])
    const { bars, tracks } = arrange(doc)
    const end = bars.findIndex((b) => b.section.id !== 'a') - 1
    expect(bars[end]!.bar).toBe(2)
    const hits = (bar: number) =>
      tracks.find((t) => t.track.id === 'snare')!.events.filter((e) => e.bar === bar).length
    expect(hits(end)).toBeGreaterThan(4)
    // the first time through the bar leads on inside the section
    expect(hits(1)).toBe(2)
  })

  it('drum fills are saved in the song and need version 2.2', () => {
    const doc = applied(newScore('Song'), [{ op: 'setGlobal', fills: true }])
    const text = serializeText(doc)
    expect(JSON.parse(text)).toMatchObject({ minor: 2, global: { fills: true } })
    expect(parseMusicFile(text).global.fills).toBe(true)
    expect(() => parseMusicFile(text.replace('"minor": 2', '"minor": 1'))).toThrow('drum fills')
    expect(serializeText(newScore('Song'))).not.toContain('fills')
  })

  /** eight bars in A minor, a pad, arpeggio, bass and kit; B in 3/4 at another tempo */
  const song = () =>
    applied(newScore('Song'), [
      { op: 'setGlobal', key: 'A minor', bpm: 120 },
      ...['Am', 'F', 'C', 'E7'].map((symbol, i) => ({
        op: 'setChord',
        section: 'a',
        bar: i + 1,
        symbol,
      })),
      { op: 'addSection', name: 'B', id: 'b', bars: 3 },
      { op: 'setBar', section: 'b', bar: 1, timeSig: [3, 4], tempo: 90, key: 'C major' },
      { op: 'setChord', section: 'b', bar: 1, symbol: 'F' },
      { op: 'setChord', section: 'b', bar: 3, beat: 3, symbol: 'G7' },
    ])
  const chords = (doc: MusicDoc, id: string) =>
    doc.sections.find((s) => s.id === id)!.bars.map((b) => b.chords?.map((c) => c.symbol) ?? [])

  it("an intro is the band on the first section's last four bars, before it", () => {
    const start = song()
    const doc = undoable(start, [{ op: 'addSection', name: 'Intro', generate: 'intro' }])
    expect(doc.form).toEqual(['intro', ...start.form])
    expect(doc.sections[0]!.id).toBe('intro')
    expect(chords(doc, 'intro')).toEqual(chords(start, 'a').slice(-4))
    expect(doc.sections.slice(1)).toEqual(start.sections)
    const { bars, tracks } = arrange(doc)
    for (const { track, events } of tracks)
      expect(
        events.some((e) => e.bar < 4),
        track.id,
      ).toBe(track.kind === 'auto')
    // what follows sounds as before, later by the intro
    const at = bars[4]!.start
    const was = arrange(start)
    for (const [i, { events }] of tracks.entries())
      expect(events.filter((e) => e.bar >= 4).map((e) => [e.start - at, e.pitches])).toEqual(
        was.tracks[i]!.events.map((e) => [e.start, e.pitches]),
      )
  })

  it('an ending repeats the last two bars, slows and holds the home chord', () => {
    const doc = undoable(song(), [{ op: 'addSection', name: 'Ending', generate: 'ending' }])
    expect(doc.form.at(-1)).toBe('ending')
    // the chord that sounds on from before is written, B's key, meter and tempo too
    expect(chords(doc, 'ending')).toEqual([['F'], ['G7'], ['C']])
    const { bars } = doc.sections.at(-1)!
    expect(bars[0]).toMatchObject({ key: 'C major', timeSig: [3, 4], tempo: 90 })
    expect(bars[1]!.ramp).toEqual({ bpm: 72, bars: 1 })
    const { bars: played, tracks } = arrange(doc)
    const last = played.length - 1
    const on = (id: string) =>
      tracks.find((t) => t.track.id === id)!.events.filter((e) => e.bar === last)
    expect(on('bass')).toEqual([expect.objectContaining({ start: played[last]!.start, dur: 3 })])
    expect(['kick', 'hat', 'snare', 'arp'].map((id) => on(id).length)).toEqual([1, 1, 0, 0])
    expect(on('pad')).toHaveLength(1)
  })

  it("an ending in a minor key goes home to its minor chord, and to the song's own colour of it", () => {
    const minor = applied(song(), [{ op: 'setForm', form: ['a'] }])
    const end = (doc: MusicDoc) =>
      chords(applied(doc, [{ op: 'addSection', name: 'End', generate: 'ending' }]), 'end').at(-1)
    expect(end(minor)).toEqual(['Am'])
    const last = minor.sections[0]!.bars.length
    expect(
      end(applied(minor, [{ op: 'setChord', section: 'a', bar: last, symbol: 'Am7' }])),
    ).toEqual(['Am7'])
  })

  it('an ending takes what is played last: the tempo, a held chord, a short bar', () => {
    const generate = { op: 'addSection', name: 'End', id: 'end', generate: 'ending' }
    const bars = (doc: MusicDoc) =>
      applied(doc, [generate]).sections.find((s) => s.id === 'end')!.bars
    const volta = applied(newScore('Song'), [{ op: 'setGlobal', bpm: 100 }])
    const written = volta.sections[0]!.bars
    const n = written.length
    written[0]!.repeatStart = true
    Object.assign(written[n - 2]!, { ending: [1], repeatEnd: 2, tempo: 60 })
    written[n - 1]!.ending = [2]
    expect(bars(volta)[0]!.tempo).toBeUndefined()
    expect(bars(volta).at(-2)!.ramp!.bpm).toBe(80)

    const held = applied(newScore('Song'), [{ op: 'setGlobal', key: 'C major' }])
    for (const bar of held.sections[0]!.bars) delete bar.chords
    held.sections[0]!.bars[n - 2]!.chords = [{ beat: 1, symbol: 'Cmaj7' }]
    held.sections[0]!.bars[n - 1]!.partial = 48
    expect(bars(held).at(-1)!.chords).toEqual([{ beat: 1, symbol: 'Cmaj7' }])
    expect(bars(held).map((bar) => bar.partial)).toEqual([undefined, 48, undefined])
  })

  it('an intro or ending needs a band and chords, and places itself', () => {
    const intro = { op: 'addSection', name: 'Intro', generate: 'intro' }
    const error = (doc: MusicDoc, op: object) => {
      const result = applyMusicOps(doc, [op])
      return 'failure' in result ? result.failure.error : ''
    }
    const bare = applied(song(), [{ op: 'setAccompanimentStyle', style: 'none' }])
    expect(error(bare, intro)).toMatch(/no auto tracks/)
    const mute = song()
    for (const s of mute.sections) for (const bar of s.bars) delete bar.chords
    expect(error(mute, intro)).toMatch(/no chord symbols/)
    expect(error(song(), { ...intro, bars: 8 })).toMatch(/leave out/)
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
