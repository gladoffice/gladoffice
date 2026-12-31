// SPDX-License-Identifier: Apache-2.0
// An AI edit heard before it is kept (docs/spec/ai.md, Hear an AI edit before it is kept).
import { describe, expect, it, vi } from 'vitest'
import type { ListenRequest, Reply } from '@gladoffice/platform'
import {
  applyMusicOps,
  arrange,
  newScore,
  parseMusicFile,
  type MusicDoc,
} from '@gladoffice/music-core'
import { createMusicAgentSurface } from '../src/agent/surface'
import { MusicController } from '../src/controller.svelte'
import { playbackAt, samePlace } from '../src/loop'
import sample from '../../../fixtures/music/morning-light.gladmusic?raw'

const doc = () => parseMusicFile(sample)
const edited = (from: MusicDoc, ops: unknown[]): MusicDoc => {
  const result = applyMusicOps(from, ops)
  if ('failure' in result) throw new Error(result.failure.error)
  return result.doc
}
const value = <T>(reply: Reply<T>): T => {
  if (!reply.ok) throw new Error(`${reply.code}: ${reply.message}`)
  return reply.value
}

function open() {
  const controller = new MusicController(doc())
  const moved = vi.fn()
  controller.onStep = moved
  const agent = createMusicAgentSurface(controller, { measure: vi.fn() })
  return {
    controller,
    moved,
    agent,
    async run(runId: string, ...batches: Record<string, unknown>[][]) {
      value(await agent.inspect({}))
      value(await agent.beginRun({ runId, attachmentIds: [] }))
      for (const [i, ops] of batches.entries()) {
        const call = { id: `${i}`, name: 'music_apply', input: { ops } }
        expect(value(await agent.execute({ runId, call }))).toMatchObject({ mutated: true })
      }
      value(await agent.endRun({ runId }))
    },
    listen: async (request: ListenRequest = {}) =>
      value(await agent.listen!(request))?.shown ?? null,
  }
}
const faster = { op: 'setGlobal', bpm: 120 }
const note = { op: 'setNote', section: 'a', bar: 1, note: 1, pitch: 80 }

describe('Music: an AI edit heard before it is kept', () => {
  it('Music switches between the score before and after a run', async () => {
    const { controller, moved, agent, run, listen } = open()
    const before = controller.doc
    await run('r1', [faster], [note])
    const after = controller.doc
    expect(await listen()).toBe('after')
    expect(await listen({ show: 'before' })).toBe('before')
    expect(controller.doc).toBe(before)
    expect(moved).toHaveBeenLastCalledWith(after, before)
    expect(await listen({ show: 'after' })).toBe('after')
    expect(controller.doc).toBe(after)
    expect(moved).toHaveBeenLastCalledWith(before, after)
    // the person's own Redo keeps the bar as the row's After does
    await listen({ show: 'before' })
    controller.redo()
    expect(await listen()).toBe('after')
    expect(moved).toHaveBeenLastCalledWith(before, after)
    // Keep on Before brings the run back as one step
    await listen({ show: 'before' })
    expect(await listen({ keep: true })).toBeNull()
    expect(controller.doc).toBe(after)
    expect(value(await agent.undoRun({ runId: 'r1' }))).toBe('undone')
    expect(controller.doc).toBe(before)
    expect(controller.canUndo).toBe(false)
  })

  it('nothing is kept or discarded while the file is open in another window', async () => {
    const { controller, agent, run, listen } = open()
    await run('r1', [note])
    const after = controller.doc
    controller.lockedElsewhere = true
    expect(await agent.undoRun({ runId: 'r1' })).toMatchObject({ ok: false, code: 'forbidden' })
    expect(controller.doc).toBe(after)
    expect(await listen()).toBe('after')
    controller.lockedElsewhere = false
    await listen({ show: 'before' })
    controller.lockedElsewhere = true
    expect(await agent.listen!({ keep: true })).toMatchObject({ ok: false, code: 'forbidden' })
    expect(await listen()).toBe('before')
    controller.lockedElsewhere = false
    expect(await listen({ keep: true })).toBeNull()
  })

  it('a track the run deleted and brought back is not the one held before', async () => {
    const { controller, run, listen } = open()
    const serial = controller.trackSerial('pad')
    await run('r1', [{ op: 'deleteTrack', track: 'pad' }], [note])
    await listen({ show: 'before' })
    expect(controller.trackSerial('pad')).toBeDefined()
    expect(controller.trackSerial('pad')).not.toBe(serial)
  })

  it('the same place in a bar that D.C. plays again is that time round', () => {
    const song = edited(newScore('Song'), [
      { op: 'setBar', section: 'a', bar: 2, fine: true },
      { op: 'setBar', section: 'a', bar: 4, jump: 'dc' },
    ])
    const slower = edited(song, [{ op: 'setGlobal', bpm: song.global.bpm / 2 }])
    // the first bar after the jump
    const at = (4 * 4 + 1) * (60 / song.global.bpm)
    expect(samePlace(song, slower)(at)).toBeCloseTo(2 * at, 6)
  })

  it('the same place is the same bar and beat', () => {
    const before = doc()
    const spb = 60 / 96
    // twice as slow, and four bars put in front
    const after = edited(before, [
      { op: 'setGlobal', bpm: 48 },
      { op: 'setForm', form: ['b', 'intro', 'a', 'b', 'a2'] },
    ])
    const there = samePlace(before, after)
    const bars = (score: MusicDoc, id: string) =>
      score.sections.find((s) => s.id === id)!.bars.length
    const beats = 4 * bars(before, 'b')
    // beat 3 of A's second bar
    const at = (4 * bars(before, 'intro') + 4 + 2) * spb
    expect(there(at)).toBeCloseTo((beats + at / spb) * 2 * spb, 6)
    expect(samePlace(after, before)(there(at))).toBeCloseTo(at, 6)
    // the start stays the start
    expect(there(0)).toBe(0)
    // the second time round the form, not the first
    const twice = edited(before, [{ op: 'setForm', form: ['intro', 'intro', 'a'] }])
    const slower = edited(twice, [{ op: 'setGlobal', bpm: 48 }])
    const second = (4 * bars(before, 'intro') + 1) * spb
    expect(samePlace(twice, slower)(second)).toBeCloseTo(2 * second, 6)
  })

  it('a bar the other side does not have is the nearest one before it', () => {
    const before = doc()
    const after = edited(before, [{ op: 'setForm', form: ['intro', 'a2'] }])
    const spb = 60 / 96
    const intro = before.sections.find((s) => s.id === 'intro')!.bars.length
    // inside A, which the other side does not play: the intro's last bar, on the same beat
    const place = playbackAt(arrange(after), samePlace(before, after)((4 * intro + 8 + 1) * spb))!
    expect(place.bar.section.id).toBe('intro')
    expect(place.bar.bar).toBe(intro)
    expect(place.tick).toBeCloseTo(48, 6)
    // none before it: the start
    const without = edited(before, [{ op: 'setForm', form: ['a2'] }])
    expect(samePlace(before, without)(3 * spb)).toBe(0)
  })
})
