// SPDX-License-Identifier: Apache-2.0
// An AI edit heard before it is kept (docs/spec/ai.md, Hear an AI edit before it is kept).
import { setFlagsFromString } from 'node:v8'
import { runInNewContext } from 'node:vm'
import { flushSync } from 'svelte'
import { expect, it, vi } from 'vitest'
import { AudioDoc } from '@gladoffice/audio-core'
import type { AgentSurface, ListenRequest, Reply } from '@gladoffice/platform'
import { createAudioAgentSurface } from '../src/agent/surface'
import { AudioController } from '../src/controller.svelte'
import { click, open, ramp, RATE, saved, setup, soundFile, sources, ui } from './harness'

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
      value(await agent.inspect({}))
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
const time = () => ui.host.querySelector('.au-time')!.textContent
const playing = () => sources.filter((source) => source.started && !source.stopped)

it('Audio plays on at the same second when the side changes', async () => {
  const { run, listen, clock } = await openSound()
  await run('r1', [{ op: 'fadeOut', track: 't1', from: 3, to: 4 }], [quieter])
  expect(await listen()).toBe('after')
  click('transport.play')
  await vi.waitFor(() => expect(playing()).toHaveLength(1))
  clock(1)
  expect(await listen({ show: 'before' })).toBe('before')
  await vi.waitFor(() => expect(sources).toHaveLength(2))
  // the gain left its range selected: it plays to that range's end
  expect(sources[1]!.started).toEqual([0, 1, 3])
  expect(playing()).toEqual([sources[1]])
  // stopped, the playhead stays where it is
  clock(2)
  ui.handle!.playback!({ action: 'pause' })
  flushSync()
  expect(time()).toBe('0:02.000')
  expect(await listen({ show: 'after' })).toBe('after')
  expect(time()).toBe('0:02.000')
  expect(playing()).toHaveLength(0)
})

it('there and back before the other side is made plays on from the same second', async () => {
  const { run, listen, clock } = await openSound()
  // the file's own samples play as they are; a track's volume needs a mix
  await run('r1', [{ op: 'setTrack', track: 't1', volume: 0.5 }])
  await listen({ show: 'before' })
  click('transport.play')
  await vi.waitFor(() => expect(playing()).toHaveLength(1))
  clock(1)
  // nothing sounds yet when the side changes again
  await listen({ show: 'after' })
  expect(playing()).toHaveLength(0)
  await listen({ show: 'before' })
  await vi.waitFor(() => expect(playing()).toHaveLength(1))
  expect(playing()[0]!.started).toEqual([0, 1])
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

it('a pause inside a loop goes on from there on the other side', async () => {
  const { run, listen, clock } = await openSound()
  await run('r1', [quieter, { op: 'select', track: 't1', from: 1, to: 3 }])
  click('transport.loop')
  click('transport.play')
  await vi.waitFor(() => expect(playing()).toHaveLength(1))
  clock(1)
  ui.handle!.playback!({ action: 'pause' })
  flushSync()
  await listen({ show: 'before' })
  expect(playing()).toHaveLength(0)
  click('transport.play')
  await vi.waitFor(() => expect(playing()).toHaveLength(1))
  expect(playing()[0]).toMatchObject({ loop: true, loopStart: 1, loopEnd: 3, started: [0, 2] })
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

it('the sound of a run that Undo and Redo no longer hold is let go', async () => {
  setFlagsFromString('--expose_gc')
  const gc = runInNewContext('gc') as () => void
  const doc = AudioDoc.fromChannels([new Float32Array(4 * RATE).fill(0.5)], RATE, 'A')
  const none = () => {}
  const controller = new AudioController(doc, none, none, async () => null)
  const agent = createAudioAgentSurface(controller)
  const made: WeakRef<Float32Array>[] = []
  for (const db of [-1, -2, -3]) {
    const runId = `r${db}`
    value(await agent.inspect({}))
    value(await agent.beginRun({ runId, attachmentIds: [] }))
    const input = { ops: [{ op: 'gain', track: 't1', from: 0, to: 4, db }] }
    value(await agent.execute({ runId, call: { id: 'c', name: 'audio_apply', input } }))
    value(await agent.endRun({ runId }))
    made.push(new WeakRef(doc.tracks[0]!.clips[0]!.source[0]!))
    // heard, not wanted, and the person goes on from Before
    value(await agent.listen!({ show: 'before' }))
    doc.setTrack('t1', { name: runId })
  }
  // the surface keeps the last two documents its reader saw
  for (let look = 0; look < 2; look++) value(await agent.inspect({}))
  await vi.waitFor(() => {
    gc()
    expect(made.map((sound) => sound.deref()?.length)).toEqual([undefined, undefined, undefined])
  })
})

it('Discard gives back the very same tracks', async () => {
  const { agent, run, listen } = await openSound()
  const before = await saved()
  await run('r1', [quieter], [shorter])
  value(await agent.inspect({}))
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
