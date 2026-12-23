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
  const reply = post.mock.calls[1]![0] as RenderReply
  expect(reply.id).toBe(2)
  if ('error' in reply) throw new Error(reply.error)
  if (!('left' in reply)) throw new Error('expected the whole render at once')
  expect(reply.left.length).toBeGreaterThan(0)
  expect(reply.left.every(Number.isFinite)).toBe(true)
  expect(reply.right.every(Number.isFinite)).toBe(true)
})

it('the render worker measures the render it holds, and stops when asked or when the score changes', async () => {
  vi.resetModules()
  let receive!: (event: MessageEvent<WorkerRequest>) => void
  vi.stubGlobal('addEventListener', (_type: string, listener: typeof receive) => {
    receive = listener
  })
  const post = vi.fn()
  vi.stubGlobal('postMessage', post)
  await import('../src/render-worker')
  const send = (data: WorkerRequest) => receive(new MessageEvent('message', { data }))
  const replies = (id: number) =>
    post.mock.calls.map(([reply]) => reply).filter((reply) => reply.id === id)
  const answer = async (id: number, count: number) => {
    await vi.waitFor(() => expect(replies(id)).toHaveLength(count), { timeout: 15_000 })
    return replies(id).at(-1)
  }

  const doc = newScore()
  doc.tracks = doc.tracks.filter((track) => track.kind === 'notes')
  doc.sections[0]!.bars = [{ notes: { melody: [{ pitch: 60, dur: { base: 1 } }] } }]
  send({ id: 1, doc })
  expect(await answer(1, 1)).toHaveProperty('left')
  send({ type: 'measure', id: 1, doc })
  const { sound } = await answer(1, 2)
  expect(sound.lufs).toBeLessThan(0)
  expect(sound.tracks).toEqual({ melody: expect.any(Number) })

  send({ type: 'measure', id: 1, doc })
  send({ type: 'stop-measure', id: 1 })
  expect((await answer(1, 3)).sound).toContain('The score changed')
  send({ type: 'measure', id: 1, doc })
  send({ id: 2, doc })
  expect((await answer(1, 4)).sound).toContain('The score changed')
  expect(await answer(2, 1)).toHaveProperty('left')
}, 60_000)
