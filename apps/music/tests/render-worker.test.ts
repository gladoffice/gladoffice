// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { newScore, parseMusicFile, serializeText } from '@gladoffice/music-core'
import type { RenderReply, RenderRequest, WorkerRequest } from '../src/render-worker'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it('the real render worker reports a tempo that is not a number and renders the corrected score', async () => {
  vi.useFakeTimers()
  let receive!: (event: MessageEvent<RenderRequest>) => void
  vi.stubGlobal('addEventListener', (_type: string, listener: typeof receive) => {
    receive = listener
  })
  const post = vi.fn()
  vi.stubGlobal('postMessage', post)
  await import('../src/render-worker')

  const score = newScore()
  score.tracks = score.tracks.filter((track) => track.kind === 'notes')
  score.sections[0]!.bars = [{ notes: { melody: [{ pitch: 60, dur: { base: 1 } }] } }]
  const doc = parseMusicFile(serializeText(score))
  // only a score changed in memory can hold it: a file's tempo is a number
  doc.global.bpm = Number.NaN
  receive(new MessageEvent('message', { data: { id: 1, doc } }))
  // rendering waits for the voices' data files first
  await vi.runAllTimersAsync()
  expect(post.mock.calls[0]![0]).toEqual({
    id: 1,
    error: expect.stringContaining('Invalid typed array length'),
  })

  doc.global.bpm = 120
  receive(new MessageEvent('message', { data: { id: 2, doc } }))
  await vi.runAllTimersAsync()
  const replies = post.mock.calls.slice(1).map(([reply]) => reply as RenderReply)
  expect(replies.every(({ id }) => id === 2)).toBe(true)
  expect(replies.at(-1)).toHaveProperty('kind', 'done')
  const parts = replies.flatMap((reply) => ('left' in reply ? [reply] : []))
  expect(parts.length).toBeGreaterThan(0)
  for (const { left, right } of parts) {
    expect(left.length).toBeGreaterThan(0)
    expect(left.every(Number.isFinite)).toBe(true)
    expect(right.every(Number.isFinite)).toBe(true)
  }
})

it('the render worker measures the render it holds, and stops when the score changes', async () => {
  vi.resetModules()
  let receive!: (event: MessageEvent<WorkerRequest>) => void
  vi.stubGlobal('addEventListener', (_type: string, listener: typeof receive) => {
    receive = listener
  })
  const post = vi.fn()
  vi.stubGlobal('postMessage', post)
  await import('../src/render-worker')
  const send = (data: WorkerRequest) => receive(new MessageEvent('message', { data }))
  const answer = (id: number, kind: string, count = 1) =>
    vi.waitFor(
      () => {
        const replies = post.mock.calls.map(([reply]) => reply)
        const found = replies.filter((reply) => reply.id === id && reply.kind === kind)
        expect(found).toHaveLength(count)
        return found.at(-1)
      },
      { timeout: 15_000 },
    )

  const doc = newScore()
  doc.tracks = doc.tracks.filter((track) => track.kind === 'notes')
  doc.sections[0]!.bars = [{ notes: { melody: [{ pitch: 60, dur: { base: 1 } }] } }]
  send({ id: 1, doc })
  await answer(1, 'done')
  send({ type: 'measure', id: 1, doc })
  const { sound } = await answer(1, 'sound')
  expect(sound.lufs).toBeLessThan(0)
  expect(sound.tracks).toEqual([['melody', expect.any(Number)]])

  send({ type: 'measure', id: 1, doc })
  send({ id: 2, doc })
  expect((await answer(1, 'sound', 2)).sound).toContain('The score changed')
  await answer(2, 'done')
}, 60_000)
