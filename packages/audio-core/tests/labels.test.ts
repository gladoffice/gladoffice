// SPDX-License-Identifier: Apache-2.0
// Labels (docs/spec/audio.md, More effects › Labels).
import { describe, expect, it } from 'vitest'
import { describeAudio } from '../src/inspect'
import { labelParts } from '../src/label-parts'
import { AudioDoc, soundValue } from '../src/model'
import { applyAudioOps } from '../src/ops'
import { readWav, writeWav } from '../src/wav'
import { readWavLabels, withWavLabels } from '../src/wav-labels'
import { ramp } from './helpers'

const RATE = 8000

function doc() {
  const left = ramp(4 * RATE)
  return AudioDoc.fromChannels([left, left.slice()], RATE, 'Voice')
}

describe('labels', () => {
  it('soundValue compares the sound by value: a no-op track edit or a label added and removed leaves it', async () => {
    // review r8: setTrack mute false on an unmuted track made a new array, and the save encoded
    const d = doc()
    const opened = soundValue(d.state)
    const tracks = d.tracks
    expect('failure' in (await applyAudioOps(d, [{ op: 'setTrack', mute: false }]))).toBe(false)
    expect(d.tracks).not.toBe(tracks)
    expect(soundValue(d.state)).toBe(opened)
    const labels = d.labels
    await applyAudioOps(d, [{ op: 'addLabel', text: 'x', at: 1 }])
    expect(soundValue(d.state)).not.toBe(opened)
    await applyAudioOps(d, [{ op: 'removeLabel', label: d.labels[0]!.id }])
    expect(d.labels).not.toBe(labels)
    expect(soundValue(d.state)).toBe(opened)
    // the Info is not the sound; a real track change is
    await applyAudioOps(d, [{ op: 'setDocumentInfo', title: 'T' }])
    expect(soundValue(d.state)).toBe(opened)
    await applyAudioOps(d, [{ op: 'setTrack', mute: true }])
    expect(soundValue(d.state)).not.toBe(opened)
    // the same samples copied are another sound to a save: compared by identity, never read
    const copy = AudioDoc.fromChannels([ramp(4 * RATE), ramp(4 * RATE)], RATE, 'Voice')
    expect(soundValue(copy.state)).not.toBe(soundValue(doc().state))
  })

  it('label ops add, move, rename and remove labels as one undo step each batch', async () => {
    const d = doc()
    const added = await applyAudioOps(d, [
      { op: 'addLabel', text: 'Verse', at: 2, to: 3 },
      { op: 'addLabel', text: 'Intro', at: 0, to: 1.5 },
      { op: 'select', from: 3.5, to: 3.5 },
      { op: 'addLabel', text: 'Drop' },
    ])
    expect('failure' in added ? added.failure : null).toBeNull()
    // kept in time order, ids in the order they were made
    expect(d.labels.map((l) => [l.id, l.text, l.at, l.end])).toEqual([
      ['l2', 'Intro', 0, 1.5 * RATE],
      ['l1', 'Verse', 2 * RATE, 3 * RATE],
      ['l3', 'Drop', 3.5 * RATE, 3.5 * RATE],
    ])
    expect(describeAudio(d).labels).toEqual([
      { id: 'l2', from: 0, to: 1.5, text: 'Intro' },
      { id: 'l1', from: 2, to: 3, text: 'Verse' },
      { id: 'l3', from: 3.5, to: 3.5, text: 'Drop' },
    ])
    const moved = await applyAudioOps(d, [
      { op: 'setLabel', label: 'l1', at: 1.5, text: 'Verse 1' },
      { op: 'removeLabel', label: 'l3' },
    ])
    expect('failure' in moved ? moved.failure : null).toBeNull()
    expect(d.labels.map((l) => [l.id, l.text, l.at, l.end])).toEqual([
      ['l2', 'Intro', 0, 1.5 * RATE],
      ['l1', 'Verse 1', 1.5 * RATE, 2.5 * RATE],
    ])
    expect(d.undo()).toBe(true)
    expect(d.labels).toHaveLength(3)
    expect(d.undo()).toBe(true)
    expect(d.labels).toHaveLength(0)
    expect(d.dirty).toBe(false)
    // faults name the field
    const bad = await applyAudioOps(d, [{ op: 'setLabel', label: 'l9', text: 'x' }])
    expect(bad).toMatchObject({ failure: { reason: 'target_not_found' } })
    const late = await applyAudioOps(d, [{ op: 'addLabel', text: 'x', at: 9 }])
    if ('failure' in late) expect(late.failure.error).toContain('at: 9 s is past the end')
    const back = await applyAudioOps(d, [{ op: 'addLabel', text: 'x', at: 2, to: 1 }])
    if ('failure' in back) expect(back.failure.error).toContain('to: must not be before at')
  })

  it('labels round-trip through a WAV as cue points with texts and range lengths', () => {
    const wav = writeWav([ramp(RATE)], RATE)
    const labels = [
      { id: 'l1', at: 100, end: 100, text: 'Click' },
      { id: 'l2', at: 2000, end: 6000, text: 'Ünïcode range' },
    ]
    const bytes = withWavLabels(wav, labels)
    expect(readWav(bytes).channels[0]!.length).toBe(RATE)
    expect(readWavLabels(bytes)).toEqual(labels)
    expect(readWavLabels(wav)).toEqual([])
    // the RIFF size covers the added chunks
    expect(new DataView(bytes.buffer).getUint32(4, true)).toBe(bytes.length - 8)
  })

  it('each range label becomes a part of the mix named by its place and text', async () => {
    const d = doc()
    await applyAudioOps(d, [
      { op: 'addLabel', text: 'B: side?', at: 2, to: 3 },
      { op: 'addLabel', text: 'Point', at: 1 },
      { op: 'addLabel', text: 'A', at: 0, to: 0.5 },
    ])
    const parts = labelParts(d)
    expect(parts.map((p) => p.name)).toEqual(['01 A', '02 B side'])
    expect(parts[1]!.channels[0]!.length).toBe(RATE)
    expect(parts[1]!.channels[0]![0]).toBeCloseTo(0.5, 4)
  })
})
