// SPDX-License-Identifier: Apache-2.0
// Labels (docs/spec/audio.md, More effects › Labels).
import { describe, expect, it } from 'vitest'
import { describeAudio } from '../src/inspect'
import { labelParts } from '../src/label-parts'
import { AudioDoc } from '../src/model'
import { applyAudioOps, NON_SOUND_OPS } from '../src/ops'
import { readWav, writeWav } from '../src/wav'
import { readWavLabels, withWavLabels } from '../src/wav-labels'
import { ramp } from './helpers'

const RATE = 8000

function doc() {
  const left = ramp(4 * RATE)
  return AudioDoc.fromChannels([left, left.slice()], RATE, 'Voice')
}

describe('labels', () => {
  it('a sound edit is decided by op kind: only the Info, select and copy leave the sound as opened', async () => {
    // review r9: setTrack pan 0 on a track without pan, a neutral edit, picked the encoder by
    // value; now every op of a sound kind counts, and the encode is faithful
    const d = doc()
    expect(d.soundEdited).toBe(false)
    await applyAudioOps(d, [
      { op: 'select', from: 0, to: 1 },
      { op: 'copy' },
      { op: 'setDocumentInfo', title: 'T' },
    ])
    expect(d.soundEdited).toBe(false)
    expect([...NON_SOUND_OPS].sort()).toEqual(['copy', 'select', 'setDocumentInfo'])
    await applyAudioOps(d, [{ op: 'setTrack', pan: 0 }])
    expect(d.soundEdited).toBe(true)
    // a label added is one too; an undo back to the saved sound is none (review r10), a redo is
    const e = doc()
    await applyAudioOps(e, [{ op: 'addLabel', text: 'x', at: 1 }])
    expect(e.soundEdited).toBe(true)
    e.undo()
    expect(e.soundEdited).toBe(false)
    e.redo()
    expect(e.soundEdited).toBe(true)
  })

  it('a label or a track name alone is no sound edit for a file that holds no labels', async () => {
    // area review 2026-12-17: an MP3 marked with chapters was encoded again, and lost them anyway
    const d = doc()
    d.labelsHeld = false
    const track = d.tracks[0]!.id
    await applyAudioOps(d, [
      { op: 'addLabel', text: 'Chapter 1', at: 1 },
      { op: 'setLabel', label: 'l1', text: 'Intro' },
      { op: 'setTrack', track, name: 'Talk', colour: 'blue' },
    ])
    expect(d.labels).toHaveLength(1)
    expect(d.tracks[0]!.name).toBe('Talk')
    expect(d.soundEdited).toBe(false)
    d.undo()
    d.redo()
    expect(d.soundEdited).toBe(false)
    await applyAudioOps(d, [{ op: 'removeLabel', label: 'l1' }])
    expect(d.soundEdited).toBe(false)
    // anything the sound file holds is still one, a neutral value too
    await applyAudioOps(d, [{ op: 'setTrack', track, name: 'Talk', volume: 1 }])
    expect(d.soundEdited).toBe(true)
    // a WAV holds its labels as cue points: there a label is a sound edit
    const wav = doc()
    await applyAudioOps(wav, [{ op: 'addLabel', text: 'x', at: 1 }])
    expect(wav.soundEdited).toBe(true)
    const named = doc()
    await applyAudioOps(named, [{ op: 'setTrack', track: named.tracks[0]!.id, name: 'Talk' }])
    expect(named.soundEdited).toBe(false)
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

  it('a label an older sound editor wrote in Windows-1252 reads as it was typed', () => {
    const bytes = withWavLabels(writeWav([ramp(RATE)], RATE), [
      { id: 'l1', at: 100, end: 100, text: 'Gr__e' },
    ])
    const at = bytes.lastIndexOf('_'.charCodeAt(0))
    bytes.set([0xf6, 0xdf], at - 1)
    expect(readWavLabels(bytes).map((l) => l.text)).toEqual(['Größe'])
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
