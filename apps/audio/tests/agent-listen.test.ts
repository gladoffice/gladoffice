// SPDX-License-Identifier: Apache-2.0
// An AI edit heard before it is kept (docs/spec/ai.md, Hear an AI edit before it is kept).
import { flushSync } from 'svelte'
import { expect, it, vi } from 'vitest'
import type { AgentSurface, ListenRequest, Reply } from '@gladoffice/platform'
import {
  click,
  open,
  ramp,
  RATE,
  saved,
  setup,
  shownLength,
  soundFile,
  sources,
  ui,
} from './harness'

setup()

const value = <T>(reply: Reply<T>): T => {
  if (!reply.ok) throw new Error(`${reply.code}: ${reply.message}`)
  return reply.value
}

/** a four-second sound, open with its agent surface */
async function openSound() {
  const contexts: { currentTime: number }[] = []
  const Base = globalThis.AudioContext
  vi.stubGlobal(
    'AudioContext',
    class extends Base {
      constructor() {
        super()
        contexts.push(this)
      }
    },
  )
  await open(soundFile([ramp(4), ramp(4)]), {
    agentSessionId: 'session',
    agentHost: { requestAgent: vi.fn() },
  })
  const agent = ui.handle!.agent as AgentSurface
  return {
    agent,
    /** the sound's clock at `seconds` */
    clock: (seconds: number) => void (contexts[0]!.currentTime = seconds),
    async run(runId: string, ...batches: Record<string, unknown>[][]) {
      value(await agent.beginRun({ runId, attachmentIds: [] }))
      for (const [i, ops] of batches.entries()) {
        const call = { id: `${i}`, name: 'audio_apply', input: { ops } }
        expect(value(await agent.execute({ runId, call }))).toMatchObject({ mutated: true })
      }
      value(await agent.endRun({ runId }))
      flushSync()
    },
    async listen(request: ListenRequest = {}) {
      const shown = value(await agent.listen!(request))
      flushSync()
      return shown?.shown ?? null
    },
  }
}
const quieter = { op: 'gain', track: 't1', from: 0, to: 4, db: -6 }
const shorter = { op: 'delete', track: 't1', from: 2, to: 4 }
const playing = () => sources.filter((source) => source.started && !source.stopped)

it('Audio plays on at the same second when the side changes', async () => {
  const { run, listen, clock } = await openSound()
  await run('r1', [{ op: 'fadeOut', track: 't1', from: 3, to: 4 }], [quieter])
  expect(await listen()).toBe('after')
  click('transport.play')
  await vi.waitFor(() => expect(playing()).toHaveLength(1))
  clock(1)
  expect(await listen({ show: 'before' })).toBe('before')
  // it sounds on while the other side is made
  expect(playing()).toEqual([sources[0]])
  clock(1.5)
  await vi.waitFor(() => expect(sources).toHaveLength(2))
  // the gain left its range selected: it plays to that range's end
  expect(sources[1]!.started).toEqual([0, 1.5, 2.5])
  expect(playing()).toEqual([sources[1]])
  // stopped, the playhead stays where it is
  ui.handle!.playback!({ action: 'pause' })
  const at = shownLength()
  expect(await listen({ show: 'after' })).toBe('after')
  expect(shownLength()).toBe(at)
  expect(playing()).toHaveLength(0)
})

it('there and back before the other side is made leaves the sound alone', async () => {
  const { run, listen } = await openSound()
  await run('r1', [quieter])
  click('transport.play')
  await vi.waitFor(() => expect(playing()).toHaveLength(1))
  await listen({ show: 'before' })
  await listen({ show: 'after' })
  await vi.waitFor(() => expect(ui.host.querySelector('.au-status')).toBeNull())
  expect(sources).toHaveLength(1)
  expect(playing()).toHaveLength(1)
})

it('a loop goes on in the same loop', async () => {
  const { run, listen, clock } = await openSound()
  await run(
    'r1',
    [quieter],
    [
      { op: 'delete', track: 't1', from: 3.5, to: 4 },
      { op: 'select', track: 't1', from: 1, to: 3 },
    ],
  )
  click('transport.loop')
  click('transport.play')
  await vi.waitFor(() => expect(playing()).toHaveLength(1))
  expect(sources[0]).toMatchObject({ loop: true, loopStart: 1, loopEnd: 3, started: [0, 1] })
  clock(1)
  await listen({ show: 'before' })
  await vi.waitFor(() => expect(sources).toHaveLength(2))
  expect(sources[1]).toMatchObject({ loop: true, loopStart: 1, loopEnd: 3, started: [0, 2] })
})

it('a second past the end of the shorter side ends playback', async () => {
  const { run, listen, clock } = await openSound()
  await run('r1', [shorter])
  await listen({ show: 'before' })
  click('transport.play')
  await vi.waitFor(() => expect(playing()).toHaveLength(1))
  // from the cursor the cut left at 2 s: now at 3 s
  expect(sources[0]!.started).toEqual([0, 2])
  clock(1)
  await listen({ show: 'after' })
  await vi.waitFor(() => expect(playing()).toHaveLength(0))
  expect(sources).toHaveLength(1)
  expect(vi.mocked(ui.ctx.onPlaying!).mock.lastCall![0]).toBe(false)
})

it('Save writes the side shown', async () => {
  const { run, listen } = await openSound()
  await run('r1', [shorter])
  expect((await saved())[0]).toHaveLength(2 * RATE)
  await listen({ show: 'before' })
  expect((await saved())[0]).toHaveLength(4 * RATE)
  // the choice stays open
  expect(await listen({ keep: true })).toBeNull()
  expect((await saved())[0]).toHaveLength(2 * RATE)
  // one undo step is left
  ui.handle!.undo!()
  expect((await saved())[0]).toHaveLength(4 * RATE)
  expect(ui.handle!.undo!()).toBe(false)
})

it('Discard gives back the very same tracks', async () => {
  const { agent, run, listen } = await openSound()
  const before = await saved()
  await run('r1', [quieter], [shorter])
  value(await agent.beginRun({ runId: 'r2', continues: 'r1', attachmentIds: [] }))
  const call = {
    id: 'c',
    name: 'audio_apply',
    input: { ops: [{ op: 'gain', track: 't1', from: 0, to: 1, db: -3 }] },
  }
  value(await agent.execute({ runId: 'r2', call }))
  value(await agent.endRun({ runId: 'r2' }))
  expect(await listen()).toBe('after')
  expect(value(await agent.undoRun({ runId: 'r2' }))).toBe('undone')
  expect(value(await agent.undoRun({ runId: 'r1' }))).toBe('gone')
  expect(await listen()).toBeNull()
  expect(await saved()).toEqual(before)
  expect(ui.handle!.undo!()).toBe(false)
  // Redo still brings it back
  expect(ui.handle!.redo!()).toBe(true)
  expect((await saved())[0]).toHaveLength(2 * RATE)
})

it('a rename, a split or a muted track offers nothing', async () => {
  const { run, listen } = await openSound()
  for (const [i, op] of [
    { op: 'setTrack', track: 't1', name: 'Voice' },
    { op: 'split', track: 't1', at: 2 },
    { op: 'addLabel', text: 'Here', at: 1 },
  ].entries()) {
    await run(`r${i}`, [op])
    expect(await listen(), op.op).toBeNull()
  }
  await run('mute', [{ op: 'setTrack', track: 't1', mute: true }])
  expect(await listen()).toBe('after')
  await run('muted', [quieter])
  expect(await listen()).toBeNull()
})
