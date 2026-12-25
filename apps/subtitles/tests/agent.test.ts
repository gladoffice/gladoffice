// SPDX-License-Identifier: Apache-2.0
// The Subtitle editor's agent surface (docs/spec/subtitles.md, 9).
import { expect, it } from 'vitest'
import { open, setup, srt, subtitleFile, ui, written } from './harness'

setup()

const start = async () => {
  await open(subtitleFile(srt(3)), {
    agentSessionId: 'session',
    agentHost: { requestAgent: async () => undefined } as never,
  })
  const agent = ui.handle.agent!
  // an AI looks before it edits (agent-rpc.md, Places)
  await agent.inspect({})
  expect((await agent.beginRun({ runId: 'r1', attachmentIds: [] })).ok).toBe(true)
  return agent
}

async function call(name: string, input: Record<string, unknown> = {}) {
  const reply = await ui.handle.agent!.execute({ runId: 'r1', call: { id: name, name, input } })
  if (!reply.ok) throw new Error(reply.message)
  return { ...reply.value, json: () => JSON.parse(reply.value.output) }
}

it('reads the cues and edits them as one undo step', async () => {
  const agent = await start()
  const read = (await call('subtitles_read', { from: 2 })).json()
  expect(read).toMatchObject({ format: 'srt', cues: 3 })
  expect(read.content[0]).toMatchObject({ id: 2, start: 2, end: 3, text: 'Cue 2' })
  const done = await call('subtitles_apply', {
    ops: [
      { op: 'setCue', id: 1, text: 'One' },
      { op: 'shift', seconds: 1 },
    ],
  })
  expect(done.mutated).toBe(true)
  expect(await written()).toContain('00:00:01,000 --> 00:00:02,000\nOne\n')
  await agent.endRun({ runId: 'r1' })
  expect(ui.handle.undo!()).toBe(true)
  expect(await written()).toBe(srt(3))
  ui.handle.redo!()
  expect((await agent.undoRun({ runId: 'r1' })).ok).toBe(true)
  expect(await written()).toBe(srt(3))
})

it('a rejected op changes nothing and says which', async () => {
  await start()
  const bad = await call('subtitles_apply', {
    ops: [
      { op: 'setCue', id: 1, text: 'One' },
      { op: 'setCue', id: 9, text: 'Nine' },
    ],
  })
  expect(bad.isError).toBe(true)
  expect(bad.json().failure).toMatchObject({ index: 1, reason: 'target_not_found' })
  expect(await written()).toBe(srt(3))
})

it('deleting more than half of the cues asks first', async () => {
  const agent = await start()
  const asked = async (ids: number[]) => {
    const input = { ops: [{ op: 'deleteCues', ids }] }
    const reply = await agent.assess!({
      runId: 'r1',
      call: { id: 'a', name: 'subtitles_apply', input },
    })
    return reply.ok ? reply.value : reply
  }
  expect(await asked([1])).toBeNull()
  expect(await asked([1, 2])).toMatchObject({ kind: 'delete-content', count: 2 })
})
