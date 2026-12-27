// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { AudioDoc } from '../src/model'
import { ramp } from './helpers'

function docWith(length: number) {
  const left = ramp(length)
  const right = Float32Array.from(left, (v) => -v)
  const doc = AudioDoc.fromChannels([left, right], 1000, 'Track 1')
  return { doc, left, right, id: doc.tracks[0]!.id }
}

describe('edit', () => {
  it('paste keeps trailing silence at the track end', () => {
    const { doc, id, left } = docWith(100)
    doc.insert(id, 150, [left, left])
    doc.paste(id, 250, doc.copy(id, 90, 150))
    expect(doc.length).toBe(310)
    expect(doc.renderTrack(id, 250, 260)[0]).toEqual(left.slice(90))
    expect(doc.renderTrack(id, 260, 310)[0]).toEqual(new Float32Array(50))
    const empty = doc.addTrack('Pause')
    doc.paste(empty.id, 0, doc.copy(id, 100, 150))
    expect(doc.trackEnd(empty.id)).toBe(50)
  })

  it('cut removes the range and paste inserts it at the cursor', () => {
    const { doc, left, id } = docWith(100)
    const clip = doc.cut(id, 10, 30)
    expect(clip.length).toBe(20)
    expect(doc.length).toBe(80)
    const cutDown = doc.renderTrack(id, 0, 80)[0]!
    expect(cutDown[9]).toBe(left[9])
    expect(cutDown[10]).toBe(left[30])
    doc.paste(id, 50, clip)
    expect(doc.length).toBe(100)
    const pasted = doc.renderTrack(id, 0, 100)[0]!
    expect([...pasted.subarray(50, 70)]).toEqual([...left.subarray(10, 30)])
    expect(pasted[70]).toBe(left[70])
    expect(pasted[49]).toBe(left[69])
    // copy leaves the document as it is
    const copied = doc.copy(id, 0, 5)
    expect(copied.length).toBe(5)
    expect(doc.length).toBe(100)
    expect(doc.canUndo).toBe(true)
  })

  it('trim keeps only the selection', () => {
    const { doc, left, right, id } = docWith(100)
    doc.trim(id, 40, 60)
    expect(doc.length).toBe(20)
    const [l, r] = doc.renderTrack(id, 0, 20)
    expect([...l!]).toEqual([...left.subarray(40, 60)])
    expect([...r!]).toEqual([...right.subarray(40, 60)])
  })

  it('delete, split, silence and insert', () => {
    const { doc, left, id } = docWith(100)
    doc.split(id, 50)
    expect(doc.tracks[0]!.clips).toHaveLength(2)
    expect([...doc.renderTrack(id, 0, 100)[0]!]).toEqual([...left])
    doc.silence(id, 20, 30)
    const s = doc.renderTrack(id, 0, 100)[0]!
    expect(s[19]).toBe(left[19])
    expect(s[25]).toBe(0)
    expect(s[30]).toBe(left[30])
    expect(doc.length).toBe(100)
    doc.remove(id, 0, 10)
    expect(doc.length).toBe(90)
    doc.insert(id, doc.trackEnd(id), [new Float32Array(10).fill(0.5), new Float32Array(10)])
    expect(doc.length).toBe(100)
    expect(doc.renderTrack(id, 95, 96)[0]![0]).toBe(0.5)
  })

  it('undo restores the samples without copying the file', () => {
    const length = 2_000_000
    const { doc, left, right, id } = docWith(length)
    doc.cut(id, 1000, 2000)
    doc.remove(id, 500_000, 1_500_000)
    doc.trim(id, 10, 900_000)
    doc.effect(id, 100, 200, (channels) => channels.map((c) => c.fill(0)))
    expect(doc.undo()).toBe(true)
    expect(doc.undo()).toBe(true)
    expect(doc.undo()).toBe(true)
    expect(doc.undo()).toBe(true)
    expect(doc.canUndo).toBe(false)
    expect(doc.dirty).toBe(false)
    // the clips point at the very same buffers: nothing was copied
    for (const clip of doc.tracks[0]!.clips) {
      expect(clip.source[0]).toBe(left)
      expect(clip.source[1]).toBe(right)
    }
    expect(doc.length).toBe(length)
    const back = doc.renderTrack(id, 0, length)
    expect(back[0]!.every((v, i) => v === left[i])).toBe(true)
    // and the effect's new buffer held only the selection
    expect(doc.redo()).toBe(true)
    expect(doc.length).toBe(length - 1000)
  })

  it('tracks are added, changed and removed as undo steps', () => {
    const { doc } = docWith(10)
    const track = doc.addTrack('Voice')
    expect(doc.tracks).toHaveLength(2)
    doc.setTrack(track.id, { volume: 0.5, mute: true })
    expect(doc.tracks[1]!.volume).toBe(0.5)
    doc.removeTrack(track.id)
    expect(doc.tracks).toHaveLength(1)
    doc.undo()
    doc.undo()
    expect(doc.tracks[1]!.volume).toBe(1)
  })
})
