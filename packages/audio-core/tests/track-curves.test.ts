// SPDX-License-Identifier: Apache-2.0
/** Volume and pan over time (docs/format/gladaudio.md, Curves; docs/spec/audio.md, Curves). */
import { describe, expect, it } from 'vitest'
import { PAN_CURVE, VOLUME_CURVE } from '@gladoffice/gladformat/curve'
import { describeAudio } from '../src/inspect'
import { mix } from '../src/mix'
import { AudioDoc } from '../src/model'
import { applyAudioOps } from '../src/ops'
import { LIMITS } from '../src/project-fields'
import { parseProjectJson, projectJsonText } from '../src/project-json'
import { decodeProject, projectBytes, readProject, unpackProject } from '../src/project'
import { movedCurves } from '../src/track-curves'

const RATE = 8000
const S = (seconds: number) => Math.round(seconds * RATE)
const constant = (value: number, length: number) => new Float32Array(length).fill(value)

/** two stereo tracks of steady sound, 0.5 and 0.25, 4 s */
function doc() {
  const d = AudioDoc.fromChannels([constant(0.5, S(4)), constant(0.5, S(4))], RATE, 'Music')
  d.addTrack('Voice', [{ source: [constant(0.25, S(4))], offset: 0, length: S(4), at: 0 }])
  return d
}
const db = (value: number, of: number) => 20 * Math.log10(value / of)

describe('curves', () => {
  it('the file format and the mix agree on the ranges', () => {
    expect(LIMITS.volumeCurve).toEqual([VOLUME_CURVE.min, VOLUME_CURVE.max])
    expect(LIMITS.panCurve).toEqual([PAN_CURVE.min, PAN_CURVE.max])
  })

  it('a volume curve fades a track to silence and leaves the others', () => {
    const d = doc()
    d.setTrack('t1', {
      volume: 0.8,
      curves: {
        volume: [
          { at: S(1), value: 0 },
          { at: S(2), value: -20 },
          { at: S(3), value: -60 },
        ],
      },
    })
    const [left] = mix(d)
    const track = (seconds: number) => left![S(seconds)]! - 0.25
    expect(track(0.5)).toBeCloseTo(0.4, 6)
    expect(db(track(1.5), 0.4)).toBeCloseTo(-10, 2)
    expect(db(track(2), 0.4)).toBeCloseTo(-20, 2)
    expect(track(3.5)).toBe(0)
    // a part of the mix is the same as the whole's
    expect([...mix(d, S(1.2), S(2.4))[0]!]).toEqual([...left!.subarray(S(1.2), S(2.4))])
  })

  it('a pan curve moves a track from left to right, in place of its pan', () => {
    const d = AudioDoc.fromChannels([constant(0.5, S(2)), constant(0.5, S(2))], RATE, 'Music')
    d.setTrack('t1', {
      pan: 0.7,
      curves: {
        pan: [
          { at: 0, value: -1 },
          { at: S(2), value: 1 },
        ],
      },
    })
    const [left, right] = mix(d) as [Float32Array, Float32Array]
    expect([left[0], right[0]]).toEqual([0.5, 0])
    expect([left[S(1)], right[S(1)]]).toEqual([0.5, 0.5])
    expect(left[S(1.5)]).toBeCloseTo(0.25, 6)
    expect(right[S(1.5)]).toBe(0.5)
  })

  it('ducking hears a voice before its curve and still lowers a track with one', () => {
    const d = doc()
    d.setTrack('t2', {
      ducking: { amount: 20, attack: 0, release: 0 },
      curves: { volume: [{ at: 0, value: -60 }] },
    })
    d.setTrack('t1', { curves: { volume: [{ at: 0, value: 0 }] } })
    expect(mix(d)[0]![S(3)]).toBeCloseTo(0.05, 4)
  })

  it('deleting, inserting and stretching time moves the curve with the sound', () => {
    const volume = [
      { at: 100, value: 0 },
      { at: 200, value: -10 },
      { at: 300, value: 0 },
    ]
    const after = (from: number, to: number, length: number, how?: 'stretched' | 'reversed') =>
      movedCurves({ volume }, { from, to, length, how })!.volume!.map((p) => [p.at, p.value])
    // each side of the cut keeps its value
    expect(after(150, 250, 0)).toEqual([
      [100, 0],
      [149, -4.9],
      [150, -5],
      [200, 0],
    ])
    expect(after(0, 200, 0)).toEqual([
      [0, -10],
      [100, 0],
    ])
    expect(after(200, Infinity, 0)).toEqual([
      [100, 0],
      [199, -9.9],
    ])
    expect(after(150, 150, 1000)).toEqual([
      [100, 0],
      [150, -5],
      [1150, -5],
      [1200, -10],
      [1300, 0],
    ])
    expect(after(100, 300, 400, 'stretched')).toEqual([
      [100, 0],
      [300, -10],
      [500, 0],
    ])
    // a step between two frames stays one, cut beside and played faster
    const step = [
      { at: 0, value: 0 },
      { at: 7999, value: 0 },
      { at: 8000, value: -60 },
    ]
    const beside = { from: 8000, to: 12000, length: 0 }
    expect(movedCurves({ volume: [...step, { at: 16000, value: -60 }] }, beside)!.volume).toEqual([
      ...step,
      { at: 12000, value: -60 },
    ])
    const faster = { from: 0, to: 8000, length: 4000, how: 'stretched' as const }
    expect(movedCurves({ volume: step }, faster)!.volume).toEqual([
      { at: 0, value: 0 },
      { at: 3999, value: 0 },
      { at: 4000, value: -60 },
    ])
    // nothing left of a curve: no curve
    expect(movedCurves({ volume }, { from: 0, to: Infinity, length: 0 })).toBeUndefined()

    const curves = { volume }
    expect(movedCurves(curves, { from: 100, to: 300, length: 200, how: 'reversed' })).toBe(curves)
    expect(movedCurves(curves, { from: 300, to: 900, length: 0 })).toBe(curves)

    // the other track's curve stays, and undo brings the points back
    const d = doc()
    const curve = {
      volume: [
        { at: S(1), value: 0 },
        { at: S(3), value: -20 },
      ],
    }
    for (const { id } of d.tracks) d.setTrack(id, { curves: curve })
    d.remove('t1', S(0), S(1))
    expect(d.track('t1').curves!.volume).toEqual([
      { at: 0, value: 0 },
      { at: S(2), value: -20 },
    ])
    expect(d.track('t2').curves).toBe(curve)
    d.undo()
    expect(d.track('t1').curves).toBe(curve)
  })

  it('Remove silence moves the curve by each stretch it takes out', async () => {
    const sound = new Float32Array(S(5)).fill(0.5)
    sound.fill(0, S(1), S(2))
    const d = AudioDoc.fromChannels([sound], RATE, 'A')
    const volume = [
      { at: 0, value: 0 },
      { at: S(2), value: -60 },
      { at: S(3), value: -60 },
      { at: S(4), value: 0 },
    ]
    d.setTrack('t1', { curves: { volume } })
    const result = await applyAudioOps(d, [{ op: 'removeSilence' }])
    expect(result).not.toHaveProperty('failure')
    expect(d.length).toBe(S(4))
    expect(d.tracks[0]!.curves!.volume!.slice(-3)).toEqual([
      { at: S(1), value: -60 },
      { at: S(2), value: -60 },
      { at: S(3), value: 0 },
    ])
    // what audio_read says can be given back
    const [track] = describeAudio(d).tracks
    const again = await applyAudioOps(d, [
      { op: 'setTrackCurve', param: 'volume', points: track!.curves!.volume! },
    ])
    expect(again).not.toHaveProperty('failure')
    expect(d.tracks[0]!.curves!.volume!.at(-1)).toEqual({ at: S(3), value: 0 })
  })

  it('a track of silence alone has no curve once Remove silence took it all', async () => {
    const d = AudioDoc.fromChannels([new Float32Array(S(2))], RATE, 'A')
    const volume = [
      { at: 0, value: 0 },
      { at: S(2), value: -60 },
    ]
    d.setTrack('t1', { curves: { volume } })
    const result = await applyAudioOps(d, [{ op: 'removeSilence' }])
    expect(result).not.toHaveProperty('failure')
    expect(d.length).toBe(0)
    expect(d.tracks[0]!.curves).toBeUndefined()
  })

  it('setTrackCurve replaces a part and removes, and refuses what a file cannot hold', async () => {
    const d = doc()
    const run = (op: object) =>
      applyAudioOps(d, [{ op: 'setTrackCurve', track: 't1', param: 'volume', ...op }])
    await run({
      points: [
        { at: 3, value: 0 },
        { at: 1, value: -6 },
        { at: 2, value: -12 },
      ],
    })
    await run({ from: 1.5, to: 2.5, points: [{ at: 2.5, value: -3 }] })
    const read = describeAudio(d).tracks[0]!.curves
    expect(read).toEqual({
      volume: [
        { at: 1, value: -6 },
        { at: 2.5, value: -3 },
        { at: 3, value: 0 },
      ],
    })
    for (const points of [
      [{ at: 1, value: 13 }],
      [
        { at: 1, value: 0 },
        { at: 1, value: 1 },
      ],
      [{ at: 1 }],
      [null],
    ])
      expect(await run({ points })).toHaveProperty('failure')
    expect(await run({ from: 1, to: 2, points: [{ at: 3, value: 0 }] })).toHaveProperty('failure')
    expect(d.track('t1').curves!.volume).toHaveLength(3)
    await run({ points: [] })
    expect(d.track('t1').curves).toBeUndefined()
  })

  it('curves are saved, open again and raise the minor only when used', async () => {
    const d = doc()
    const bytes = () => projectBytes(d, { bits: 16 })
    const minor = async () =>
      JSON.parse(new TextDecoder().decode((await unpackProject(await bytes())).get('project.json')))
        .minor
    expect(await minor()).toBeUndefined()
    const curves = {
      volume: [
        { at: 0, value: -60 },
        { at: S(1), value: 0.5 },
      ],
      pan: [{ at: 7, value: -1 }],
    }
    d.setTrack('t1', { curves })
    expect(await minor()).toBe(2)
    const again = await decodeProject(await readProject(await bytes()))
    expect(again.doc.tracks[0]!.curves).toEqual(curves)
    expect([...mix(again.doc)[0]!.subarray(0, 50)]).toEqual([...mix(d)[0]!.subarray(0, 50)])
  })

  it('a malformed curve is refused with its place', () => {
    const text = (curves: unknown) =>
      JSON.stringify({
        format: 'gladaudio',
        schema: 1,
        minor: 2,
        sampleRate: RATE,
        channels: 2,
        sources: [],
        tracks: [{ id: 't1', name: 'A', curves, clips: [] }],
      })
    const good = text({
      volume: [
        [0, -60],
        [8000, 0],
      ],
    })
    expect(projectJsonText(parseProjectJson(good).project)).toContain(
      '"curves": {"volume": [[0, -60], [8000, 0]]}',
    )
    for (const [curves, why] of [
      [
        {
          volume: [
            [5, 0],
            [5, 1],
          ],
        },
        'tracks[0].curves.volume[1]: the points must be in time order',
      ],
      [{ volume: [[0, 13]] }, 'tracks[0].curves.volume[0].value: 13 is outside -60 to 12'],
      [{ pan: [[0]] }, 'tracks[0].curves.pan[0]: not [at, value]'],
      [{ pan: [] }, 'tracks[0].curves.pan: no points'],
      [{ gain: [[0, 0]] }, 'tracks[0].curves.gain: unknown field'],
    ] as const)
      expect(() => parseProjectJson(text(curves))).toThrow(why)
  })
})
