// SPDX-License-Identifier: Apache-2.0
// The render Worker's progressive path (docs/spec/music.md, Progressive playback).
import { afterEach, expect, it, vi } from 'vitest'
import {
  MusicRenderer,
  applyMusicOps,
  defaultParams,
  newScore,
  type MusicDoc,
} from '@gladoffice/music-core'
import type { RenderReply, WorkerRequest } from '../src/render-worker'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

/** 12 bars at 60 BPM: about 50 s, more than a quick render. */
function long(): MusicDoc {
  const doc = newScore()
  doc.global.bpm = 60
  // a light synth voice, so the test stays quick
  doc.tracks = doc.tracks
    .filter((track) => track.id === 'melody')
    .map((track) => ({
      ...track,
      instrument: { preset: 'epiano', params: defaultParams('epiano') },
    }))
  doc.sections[0]!.bars = Array.from({ length: 12 }, (_, b) => ({
    notes: { melody: [{ pitch: 60 + (b % 5), dur: { base: 1 } }] },
  }))
  return doc
}

it('music render worker streams chunks for a long score and patches a small edit', async () => {
  vi.useFakeTimers()
  let receive!: (event: MessageEvent<WorkerRequest>) => void
  vi.stubGlobal('addEventListener', (_type: string, listener: typeof receive) => {
    receive = listener
  })
  const replies: RenderReply[] = []
  vi.stubGlobal('postMessage', (reply: RenderReply) => replies.push(reply))
  const fetched: string[] = []
  vi.stubGlobal('fetch', async (url: string) => {
    fetched.push(String(url))
    return new Response(new Uint8Array(4))
  })
  await import('../src/render-worker')

  // a preload fetches the data files of the presets named, with no render
  receive(
    new MessageEvent('message', {
      data: { type: 'preload', tracks: [{ instrument: { preset: 'violin' } }] },
    }),
  )
  // the data file's URL comes from a module import first
  await vi.waitFor(() => expect(fetched.some((url) => url.includes('violin'))).toBe(true))
  expect(replies).toHaveLength(0)

  const doc = long()
  receive(new MessageEvent('message', { data: { id: 1, doc } }))
  await vi.runAllTimersAsync()
  const begin = replies[0]!
  expect(begin).toMatchObject({ id: 1, kind: 'begin', sampleRate: 44_100 })
  const length = (begin as { length: number }).length
  const chunks = replies.filter((r) => 'kind' in r && r.kind === 'chunk') as Extract<
    RenderReply,
    { kind: 'chunk' }
  >[]
  // the first chunk is a second long, then they grow, in time order and exact
  expect(chunks[0]!.from).toBe(0)
  expect(chunks[0]!.left.length).toBe(44_100)
  expect(chunks.length).toBeGreaterThan(4)
  const left = new Float32Array(length)
  let at = 0
  for (const chunk of chunks) {
    expect(chunk.from).toBe(at)
    expect(chunk.exact).toBe(true)
    left.set(chunk.left, chunk.from)
    at += chunk.left.length
  }
  expect(at).toBe(length)
  expect(replies.at(-1)).toMatchObject({ id: 1, kind: 'done' })
  const full = new MusicRenderer().update(doc).left
  // equal to the bit (a plain loop: deep equality over millions of samples is slow)
  expect(full.length).toBe(length)
  expect(left.every((x, i) => x === full[i])).toBe(true)

  // a one-bar edit then patches the finished render at once
  const edited = applyMusicOps(doc, [{ op: 'set_note', section: 'a', bar: 3, note: 1, pitch: 72 }])
  if ('failure' in edited) throw new Error(edited.failure.error)
  replies.length = 0
  receive(new MessageEvent('message', { data: { id: 2, doc: edited.doc } }))
  await vi.runAllTimersAsync()
  expect(replies).toHaveLength(1)
  expect(replies[0]).toMatchObject({ id: 2, kind: 'full', rendered: 1, full: false })

  // a render that wants sound at 30 s first renders from there, then everything exactly
  replies.length = 0
  const moved = applyMusicOps(edited.doc, [{ op: 'set_global', bpm: 61 }])
  if ('failure' in moved) throw new Error(moved.failure.error)
  receive(new MessageEvent('message', { data: { id: 3, doc: moved.doc, from: 30 } }))
  await vi.runAllTimersAsync()
  const later = replies.filter((r) => 'kind' in r && r.kind === 'chunk') as typeof chunks
  expect(later[0]).toMatchObject({ from: 30 * 44_100, exact: false })
  expect(later.find((c) => c.exact)!.from).toBe(0)
  expect(replies.at(-1)).toMatchObject({ id: 3, kind: 'done' })
}, 120_000)
