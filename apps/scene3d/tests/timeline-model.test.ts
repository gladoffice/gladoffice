// SPDX-License-Identifier: Apache-2.0
// The timeline's state (docs/spec/scene3d.md, Phase 2: animation › Timeline) on a real
// SceneDoc and Player from core.
import { afterEach, describe, expect, it } from 'vitest'
import { SceneDoc } from '@gladoffice/scene3d-core/doc'
import { TimelineState } from '../src/timeline/model.svelte'
import { animatedModel } from '../../../packages/scene3d-core/tests/anim-helpers'

let state: TimelineState | undefined
afterEach(() => {
  state?.dispose()
  state = undefined
})

async function boxDoc() {
  const doc = SceneDoc.create()
  await doc.apply([{ op: 'add', id: 'b', node: { kind: 'primitive', shape: 'box', name: 'Box' } }])
  return doc
}

function timeline(doc: SceneDoc, selection: string[] = []) {
  state = new TimelineState({ doc, selection: () => selection, frames: () => () => {} })
  return state
}

const times = (doc: SceneDoc, property = 'position') =>
  doc
    .describeAnimation()
    .tracks.find((t) => t.id === 'b' && t.property === property)
    ?.keys.map((k) => k.time) ?? []

describe('timeline state', () => {
  it('set key at the playhead is one undo step', async () => {
    const doc = await boxDoc()
    const tl = timeline(doc, ['b'])
    tl.seek(1)
    await tl.setKey()
    expect(
      doc.describeAnimation().tracks.map((t) => [t.property, t.keys.map((k) => k.time)]),
    ).toEqual([
      ['position', [1]],
      ['rotation', [1]],
      ['scale', [1]],
    ])
    expect(tl.rows.map((r) => r.type)).toEqual(['node'])
    doc.undo()
    expect(doc.describeAnimation().tracks).toEqual([])
    expect(tl.rows).toEqual([])
  })

  it("auto key keys the editor's edit at the playhead", async () => {
    const doc = await boxDoc()
    const tl = timeline(doc, ['b'])
    tl.seek(2)
    expect(tl.applyOptions()).toEqual({})
    tl.autoKey = true
    await doc.apply([{ op: 'transform', id: 'b', position: [1, 0, 0] }], 'move', tl.applyOptions())
    expect(doc.describeAnimation().tracks).toEqual([
      {
        id: 'b',
        property: 'position',
        // the new track starts at 0 s with the value from before the edit
        keys: [
          { time: 0, value: [0, 0, 0], ease: 'linear' },
          { time: 2, value: [1, 0, 0], ease: 'linear' },
        ],
      },
    ])
    doc.undo()
    expect(doc.describeAnimation().tracks).toEqual([])
  })

  it('changes the ease of the selected keys', async () => {
    const doc = await boxDoc()
    await doc.apply([
      { op: 'key', id: 'b', property: 'position', time: 0, value: [0, 0, 0] },
      { op: 'key', id: 'b', property: 'position', time: 1, value: [2, 0, 0] },
      { op: 'key', id: 'b', property: 'visible', time: 0, value: true },
    ])
    const tl = timeline(doc)
    tl.selectKeys([
      { id: 'b', property: 'position', time: 0 },
      { id: 'b', property: 'visible', time: 0 },
    ])
    await tl.setEase('smooth')
    const track = doc.describeAnimation().tracks.find((t) => t.property === 'position')!
    expect(track.keys.map((k) => [k.time, k.value, k.ease])).toEqual([
      [0, [0, 0, 0], 'smooth'],
      [1, [2, 0, 0], 'linear'],
    ])
    expect(
      doc.describeAnimation().tracks.find((t) => t.property === 'visible')!.keys[0]!.ease,
    ).toBe('step')
    doc.undo()
    expect(
      doc.describeAnimation().tracks.find((t) => t.property === 'position')!.keys[0]!.ease,
    ).toBe('linear')
  })

  it('copies keys and pastes them at the playhead in one undo step', async () => {
    const doc = await boxDoc()
    await doc.apply([
      { op: 'key', id: 'b', property: 'position', time: 0, value: [0, 0, 0] },
      { op: 'key', id: 'b', property: 'position', time: 1, value: [2, 0, 0], ease: 'step' },
    ])
    const tl = timeline(doc)
    tl.selectKeys([
      { id: 'b', property: 'position', time: 0 },
      { id: 'b', property: 'position', time: 1 },
    ])
    tl.copyKeys()
    tl.seek(3)
    await tl.pasteKeys()
    const track = doc.describeAnimation().tracks[0]!
    expect(track.keys.map((k) => [k.time, k.value, k.ease])).toEqual([
      [0, [0, 0, 0], 'linear'],
      [1, [2, 0, 0], 'step'],
      [3, [0, 0, 0], 'linear'],
      [4, [2, 0, 0], 'step'],
    ])
    expect(tl.selected.map((k) => k.time)).toEqual([3, 4])
    // past the end (5 s) is left out
    tl.seek(4.5)
    await tl.pasteKeys()
    expect(times(doc)).toEqual([0, 1, 3, 4, 4.5])
    doc.undo()
    doc.undo()
    expect(times(doc)).toEqual([0, 1])
  })

  it('moves keys in time snapped to frames, one undo step per drag', async () => {
    const doc = await boxDoc()
    await doc.apply([
      { op: 'key', id: 'b', property: 'position', time: 1, value: [0, 0, 0] },
      { op: 'key', id: 'b', property: 'position', time: 2, value: [2, 0, 0] },
    ])
    const tl = timeline(doc)
    tl.selectKeys([
      { id: 'b', property: 'position', time: 1 },
      { id: 'b', property: 'position', time: 2 },
    ])
    // 1 s on: the key at 2 must move first, or the key at 1 would replace it
    await tl.moveKeys(1.01)
    expect(times(doc)).toEqual([2, 3])
    expect(tl.selected.map((k) => k.time)).toEqual([2, 3])
    doc.undo()
    expect(times(doc)).toEqual([1, 2])
  })

  it('steps a frame back and on', async () => {
    const doc = await boxDoc()
    const tl = timeline(doc)
    tl.step(1)
    expect(tl.time).toBeCloseTo(1 / 30)
    expect(tl.frame).toBe(1)
    const key = (k: string) => tl.keydown(new KeyboardEvent('keydown', { key: k }))
    expect(key('.')).toBe(true)
    expect(key('.')).toBe(true)
    expect(tl.frame).toBe(3)
    expect(key(',')).toBe(true)
    expect(tl.frame).toBe(2)
    tl.seek(0)
    tl.step(-1)
    expect(tl.time).toBe(0)
  })

  it('fps change re-snaps nothing but changes the grid', async () => {
    const doc = await boxDoc()
    await doc.apply([{ op: 'key', id: 'b', property: 'position', time: 0.1, value: [0, 0, 0] }])
    const tl = timeline(doc)
    expect(tl.snap(0.1)).toBeCloseTo(0.1)
    await tl.setFps(24)
    expect(tl.fps).toBe(24)
    expect(times(doc)).toEqual([0.1])
    expect(tl.snap(0.1)).toBeCloseTo(2 / 24)
    tl.step(1)
    expect(tl.time).toBeCloseTo(1 / 24)
    await tl.setDuration(8)
    expect(tl.duration).toBe(8)
    tl.seek(8)
    await tl.setDuration(2)
    expect(tl.time).toBe(2)
  })

  it('clip toggle and trim', async () => {
    const doc = SceneDoc.create()
    const asset = await doc.addAsset(await animatedModel(), 'arm.glb')
    await doc.apply([{ op: 'add', id: 'm', node: { kind: 'model', asset, name: 'Arm' } }])
    const tl = timeline(doc)
    const clipRows = tl.rows.filter((r) => r.type === 'clip')
    expect(tl.rows[0]).toMatchObject({ type: 'node', id: 'm', name: 'Arm' })
    expect(clipRows.length).toBe(2)
    const first = clipRows[0]!.type === 'clip' ? clipRows[0]!.clip : undefined
    expect(first?.playing).toBe(true)
    await tl.setClip(first!.id, { playing: false })
    await tl.setClip(first!.id, { start: 0.25, end: 0.75, loop: false, speed: 2 })
    const info = tl.info.clips.find((c) => c.id === first!.id)!
    expect(info).toMatchObject({ playing: false, start: 0.25, end: 0.75, loop: false, speed: 2 })
    doc.undo()
    expect(tl.info.clips.find((c) => c.id === first!.id)).toMatchObject({
      playing: false,
      start: 0,
    })
    doc.undo()
    expect(tl.info.clips.find((c) => c.id === first!.id)!.playing).toBe(true)
  })

  it('deletes the selected keys with Delete', async () => {
    const doc = await boxDoc()
    await doc.apply([
      { op: 'key', id: 'b', property: 'position', time: 0, value: [0, 0, 0] },
      { op: 'key', id: 'b', property: 'position', time: 1, value: [1, 0, 0] },
    ])
    const tl = timeline(doc)
    tl.selectKeys([{ id: 'b', property: 'position', time: 1 }])
    expect(tl.keydown(new KeyboardEvent('keydown', { key: 'Delete' }))).toBe(true)
    await tl.idle()
    expect(times(doc)).toEqual([0])
    expect(tl.selected).toEqual([])
  })
})
