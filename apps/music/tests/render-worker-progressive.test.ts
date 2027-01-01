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

  // a one-bar edit then renders only what it changes of the render the page has
  const edit = (from: MusicDoc, ...ops: unknown[]) => {
    const result = applyMusicOps(from, ops)
    if ('failure' in result) throw new Error(result.failure.error)
    return result.doc
  }
  const edited = edit(doc, { op: 'setNote', section: 'a', bar: 3, note: 1, pitch: 72 })
  /** The last reply's parts put into the first render equal a fresh render of `after`. */
  const patches = (after: MusicDoc) => {
    const reply = replies[0] as Extract<RenderReply, { kind: 'patch' }>
    expect(reply.kind).toBe('patch')
    const mended = left.slice()
    for (const part of reply.parts) mended.set(part.left, part.from)
    const fresh = new MusicRenderer().update(after).left
    return mended.every((x, i) => Math.abs(x - fresh[i]!) < 10 ** (-90 / 20))
  }
  replies.length = 0
  receive(new MessageEvent('message', { data: { id: 2, doc: edited, have: 1 } }))
  await vi.runAllTimersAsync()
  expect(replies).toHaveLength(1)
  expect(replies[0]).toMatchObject({ id: 2, kind: 'patch', rendered: 1 })
  expect(patches(edited)).toBe(true)
  // the page was past that reply when it came: the next one counts from what the page has
  replies.length = 0
  const both = edit(edited, { op: 'setNote', section: 'a', bar: 10, note: 1, pitch: 74 })
  receive(new MessageEvent('message', { data: { id: 3, doc: both, have: 1 } }))
  await vi.runAllTimersAsync()
  expect(replies).toHaveLength(1)
  expect(patches(both)).toBe(true)
  // an edit of many bars comes in steps, so what sounded before is not held for all of them
  replies.length = 0
  const wide = edit(
    doc,
    ...[2, 3, 4, 5, 6].map((bar) => ({
      op: 'setNote',
      section: 'a',
      bar,
      note: 1,
      pitch: 50 + bar,
    })),
  )
  receive(new MessageEvent('message', { data: { id: 3, doc: wide, have: 1 } }))
  await vi.runAllTimersAsync()
  expect(patches(wide)).toBe(true)
  const { parts } = replies[0] as Extract<RenderReply, { kind: 'patch' }>
  // (the first has its warm-up besides)
  expect(Math.max(...parts.map((part) => part.left.length))).toBeLessThanOrEqual(8 * 44_100)
  // a page that has no finished render gets everything
  replies.length = 0
  receive(new MessageEvent('message', { data: { id: 4, doc: both } }))
  await vi.runAllTimersAsync()
  expect(replies[0]).toMatchObject({ id: 4, kind: 'begin', long: false })

  // a render that wants sound at 30 s first renders from there, then everything exactly
  replies.length = 0
  const moved = edit(both, { op: 'setGlobal', bpm: 61 })
  receive(new MessageEvent('message', { data: { id: 5, doc: moved, from: 30, have: 4 } }))
  await vi.runAllTimersAsync()
  const later = replies.filter((r) => 'kind' in r && r.kind === 'chunk') as typeof chunks
  expect(later[0]).toMatchObject({ from: 30 * 44_100, exact: false })
  expect(later.find((c) => c.exact)!.from).toBe(0)
  expect(replies.at(-1)).toMatchObject({ id: 5, kind: 'done' })

  // a piece over ten minutes, from 500 s: every sample is rendered once
  replies.length = 0
  const hour = structuredClone(doc)
  hour.sections[0]!.bars = Array.from({ length: 160 }, (_, b) =>
    structuredClone(doc.sections[0]!.bars[b % 12]!),
  )
  receive(new MessageEvent('message', { data: { id: 6, doc: hour, from: 500 } }))
  await vi.runAllTimersAsync()
  expect(replies[0]).toMatchObject({ id: 6, kind: 'begin', long: true })
  const once = replies.filter((r) => 'kind' in r && r.kind === 'chunk') as typeof chunks
  expect(once[0]).toMatchObject({ from: 500 * 44_100, exact: true })
  expect(once.reduce((sum, c) => sum + c.left.length, 0)).toBe(
    (replies[0] as { length: number }).length,
  )
  expect(replies.at(-1)).toMatchObject({ id: 6, kind: 'done' })

  // a short piece's first second does not wait for the rest
  replies.length = 0
  const brief = structuredClone(doc)
  brief.sections[0]!.bars.length = 3
  receive(new MessageEvent('message', { data: { id: 7, doc: brief } }))
  await vi.runAllTimersAsync()
  expect((replies[1] as (typeof chunks)[number]).left.length).toBe(44_100)

  // seeks while it renders: what the page has for good is neither rendered nor sent again
  for (const [id, score, place] of [
    [8, moved, 40],
    [9, hour, 300],
  ] as const) {
    replies.length = 0
    receive(new MessageEvent('message', { data: { id, doc: score } }))
    const sent = () => replies.filter((r) => 'kind' in r && r.kind === 'chunk') as typeof chunks
    await vi.waitFor(() => expect(sent().length).toBeGreaterThan(3), { interval: 1 })
    receive(new MessageEvent('message', { data: { type: 'seek', id, from: place } }))
    await vi.runAllTimersAsync()
    expect(sent().some((c) => c.from === place * 44_100)).toBe(true)
    const exact = sent().filter((c) => c.exact)
    expect(exact.reduce((sum, c) => sum + c.left.length, 0)).toBe(
      (replies[0] as { length: number }).length,
    )
    expect(replies.at(-1)).toMatchObject({ id, kind: 'done' })
  }
}, 120_000)
