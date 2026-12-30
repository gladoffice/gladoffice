// SPDX-License-Identifier: Apache-2.0
// Labels (docs/spec/audio.md, More effects › Labels).
import { describe, expect, it } from 'vitest'
import { describeAudio } from '../src/inspect'
import { movedLabels } from '../src/label-moves'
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

  describe('in a one-track sound the labels move with it', () => {
    // a range 0–1 s, a point at 2 s, a range 3–4 s
    const marked = async (...ops: object[]) => {
      const d = doc()
      await applyAudioOps(d, [
        { op: 'addLabel', text: 'A', at: 0, to: 1 },
        { op: 'addLabel', text: 'B', at: 2 },
        { op: 'addLabel', text: 'C', at: 3, to: 4 },
      ])
      const result = await applyAudioOps(d, ops)
      return {
        d,
        result,
        places: d.labels.map((l) => [l.text, l.at / RATE, l.end / RATE]),
      }
    }

    it('a cut moves what follows it, cuts a range to what is left, and takes a label whose sound it takes', async () => {
      expect((await marked({ op: 'cut', from: 0.5, to: 1.5 })).places).toEqual([
        ['A', 0, 0.5],
        ['B', 1, 1],
        ['C', 2, 3],
      ])
      const gone = await marked({ op: 'delete', from: 1.5, to: 3.5 })
      expect(gone.places).toEqual([
        ['A', 0, 1],
        ['C', 1.5, 2],
      ])
      expect(gone.d.labelsGone.map((l) => l.text)).toEqual(['B'])
      expect('summary' in gone.result && gone.result.summary[0]).toContain(
        '; 1 label(s) went with their sound: "B"',
      )
      gone.d.undo()
      expect(gone.d.labels).toHaveLength(3)
      expect(gone.d.labelsGone).toEqual([])
    })

    it('a point where the cut begins stays with what follows, but not at the end of the sound', async () => {
      expect((await marked({ op: 'delete', from: 2, to: 2.5 })).places[1]).toEqual(['B', 2, 2])
      expect((await marked({ op: 'delete', from: 2, to: 4 })).places).toEqual([['A', 0, 1]])
    })

    it('a trim starts the labels at its own start', async () => {
      expect((await marked({ op: 'trim', from: 0.5, to: 3.5 })).places).toEqual([
        ['A', 0, 0.5],
        ['B', 1.5, 1.5],
        ['C', 2.5, 3],
      ])
    })

    it('sound put in before a label moves it, and one put in inside a range makes it longer', async () => {
      const paste = [
        { op: 'copy', from: 0, to: 1 },
        { op: 'paste', at: 3.5 },
      ]
      expect((await marked(...paste)).places).toEqual([
        ['A', 0, 1],
        ['B', 2, 2],
        ['C', 3, 5],
      ])
    })

    it('a change of speed moves the labels inside it by its share', async () => {
      const { places } = await marked({ op: 'speed', speed: 200, from: 0, to: 4 })
      for (const [i, at] of [0, 1, 1.5].entries()) expect(places[i]![1]).toBeCloseTo(at, 2)
    })

    it('Reverse keeps a point at the end of the sound', async () => {
      const d = doc()
      await applyAudioOps(d, [{ op: 'addLabel', at: 4, text: 'End' }])
      const before = d.labels
      expect(before).toHaveLength(1)
      const result = await applyAudioOps(d, [{ op: 'reverse' }])
      expect(result).toMatchObject({ changed: true })
      expect(d.labels).toEqual(before)
    })

    it('Reverse takes the labels in it to where their sound is now, in time order', async () => {
      const reverse = { op: 'reverse' }
      // a point marks the frame that starts there
      const point = 2 - 1 / RATE
      expect((await marked(reverse)).places).toEqual([
        ['C', 0, 1],
        ['B', point, point],
        ['A', 3, 4],
      ])
      const twice = await marked(reverse, reverse)
      expect(twice.places).toEqual((await marked()).places)
      // a range over its edge stays, and so does a point that marks what follows it
      expect((await marked({ ...reverse, from: 0.5, to: 2 })).places).toEqual(
        (await marked()).places,
      )
      expect((await marked({ ...reverse, from: 0.5, to: 3 })).places[1]).toEqual([
        ...['B', 1.5 - 1 / RATE, 1.5 - 1 / RATE],
      ])
      // a point where the part starts is back there after a second Reverse
      const part = { ...reverse, from: 2, to: 3 }
      expect((await marked(part)).places[1]).toEqual(['B', 3 - 1 / RATE, 3 - 1 / RATE])
      expect((await marked(part, part)).places).toEqual((await marked()).places)
    })

    it('a trim and a delete keep the silence at the end of what is left, and the labels in it', async () => {
      const silence = { op: 'silence', from: 1.5, to: 3.5 }
      const trimmed = await marked(silence, { op: 'trim', from: 1, to: 3 })
      expect(trimmed.d.length / RATE).toBe(2)
      expect(trimmed.places).toEqual([['B', 1, 1]])
      const deleted = await marked(silence, { op: 'delete', from: 3.5, to: 4 })
      expect(deleted.d.length / RATE).toBe(3.5)
      expect(deleted.places.at(-1)).toEqual(['C', 3, 3.5])
    })

    it('an effect that keeps the length keeps the labels', async () => {
      const { d } = await marked({ op: 'gain', db: -3 })
      expect(d.labels.map((l) => l.at / RATE)).toEqual([0, 2, 3])
    })

    it('silence removed from its middle takes the labels in it, whose place nothing says', () => {
      const labels = [
        { id: 'l1', at: 5, end: 5, text: 'in' },
        { id: 'l2', at: 0, end: 5, text: 'into' },
        { id: 'l3', at: 20, end: 30, text: 'after' },
      ]
      expect(movedLabels(labels, { from: 0, to: 10, length: 6 })).toEqual([
        { ...labels[1], end: 0 },
        { ...labels[2], at: 16, end: 26 },
      ])
    })

    it('beside another track they stay: its sound does', async () => {
      const { places } = await marked(
        { op: 'addTrack' },
        { op: 'delete', track: 't1', from: 0, to: 1 },
      )
      expect(places.map((p) => p[1])).toEqual([0, 2, 3])
    })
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
