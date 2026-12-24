// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { newScore, parseMusicFile, serializeText } from '@gladoffice/music-core'
import type { StemRequest } from '../src/render-worker'

afterEach(() => vi.unstubAllGlobals())

it('the render Worker renders one stem with its progress', async () => {
  let receive!: (event: MessageEvent<StemRequest>) => void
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
  const ask = async (index: number) => {
    post.mockClear()
    const data: StemRequest = { type: 'stem', doc, index, muted: false, lossy: false }
    receive(new MessageEvent('message', { data }))
    await vi.waitFor(() => expect(post.mock.lastCall?.[0]).toHaveProperty('stem'), {
      timeout: 30_000,
    })
    return post.mock.lastCall![0].stem
  }
  const stem = await ask(0)
  expect(stem).toMatchObject({ id: 'melody', count: 1, sampleRate: 44_100 })
  expect(stem.left.length).toBe(stem.right.length)
  expect(stem.peak).toBeGreaterThan(0.01)
  expect(post.mock.calls[0]![0]).toEqual({ progress: expect.any(Number) })
  // past the last stem there is none
  expect(await ask(1)).toBeNull()
}, 60_000)
