// SPDX-License-Identifier: Apache-2.0
// The preview's render and player (docs/spec/music-library.md, Library view › Preview).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { parseMusicFile, serializeText, type MusicDoc } from '@gladoffice/music-core'
import { dataFilesFor, registerData } from '@gladoffice/music-core/data'
import { MusicRenderer } from '@gladoffice/music-core/engine'
import { SoundOutputError } from '@gladoffice/platform/sound-output'
import type { LibraryCatalog } from '../src/catalog'
import {
  AHEAD_SECONDS,
  FIRST_CHUNK_SECONDS,
  LONGEST_CHUNK_SECONDS,
  previewService,
  type PreviewReply,
  type PreviewRequest,
} from '../src/preview-render'
import { PREVIEW_SAMPLE_RATE, PreviewPlayer, type Connect } from '../src/preview.svelte'

const root = join(import.meta.dirname, '..', 'library')
const catalog = JSON.parse(readFileSync(join(root, 'catalog.json'), 'utf8')) as LibraryCatalog
const models = join(import.meta.dirname, '..', '..', 'music-core', 'models')
/** the data files a piece's presets need, as the preview Worker loads them */
const loadData = async (doc: MusicDoc) => {
  for (const file of dataFilesFor(doc)) registerData(file, readFileSync(join(models, file)))
}
const piece = (id: string) => parseMusicFile(readFileSync(join(root, 'pieces', `${id}.gladmusic`)))
// the shortest piece of several chunks, to render whole in a test
const shortPiece = catalog.pieces
  .filter((p) => !p.collection && p.seconds >= 15)
  .sort((a, b) => a.seconds - b.seconds)[0]!

const SAMPLE_RATE = new MusicRenderer().sampleRate
type Chunk = Extract<PreviewReply, { kind: 'chunk' }>
/** a clock on which a minute passes between readings: the render never rests */
const racing = () => {
  let ms = 0
  return () => (ms += 60_000)
}
const seconds = (replies: PreviewReply[], id: number) =>
  replies.reduce((n, r) => (r.id === id && r.kind === 'chunk' ? n + r.left.length : n), 0) /
  SAMPLE_RATE

describe('preview render', () => {
  it("the preview's chunks join into the full render sample for sample", async () => {
    const doc = piece(shortPiece.id)
    const replies: PreviewReply[] = []
    await previewService(
      loadData,
      (reply) => replies.push(reply),
      racing(),
    )({
      type: 'play',
      id: 1,
      key: 'a',
      doc,
    })
    expect(replies[0]).toMatchObject({ kind: 'begin', sampleRate: SAMPLE_RATE })
    expect(replies.at(-1)).toEqual({ id: 1, kind: 'done' })
    const whole = new MusicRenderer().update(doc)
    const chunks = replies.filter((r): r is Chunk => r.kind === 'chunk')
    let at = 0
    for (const chunk of chunks) {
      expect(chunk.from).toBe(at)
      for (let i = 0; i < chunk.left.length; i++) {
        if (chunk.left[i] !== whole.left[at + i] || chunk.right[i] !== whole.right[at + i])
          throw new Error(`sample ${at + i} differs`)
      }
      at += chunk.left.length
    }
    expect(at).toBe(whole.left.length)
  })

  it("the preview's first chunk is one second and the next ones double up to eight", async () => {
    const doc = piece(shortPiece.id)
    const sizes: number[] = []
    await previewService(
      loadData,
      (reply) => {
        if (reply.kind === 'chunk') sizes.push(reply.left.length / SAMPLE_RATE)
      },
      racing(),
    )({ type: 'play', id: 1, key: 'a', doc })
    expect(FIRST_CHUNK_SECONDS).toBe(1)
    expect(LONGEST_CHUNK_SECONDS).toBe(8)
    expect(sizes.slice(0, 5)).toEqual([1, 2, 4, 8, 8])
    // the audio context runs at the render's rate, so the chunks join on its samples
    expect(PREVIEW_SAMPLE_RATE).toBe(SAMPLE_RATE)
  })

  it('switching pieces reuses the preview worker and drops the old render', async () => {
    const first = piece(shortPiece.id)
    const second = piece(catalog.pieces[0]!.id)
    const replies: PreviewReply[] = []
    // no time passes: the render rests once it is far enough ahead of the sound
    const handle = previewService(
      loadData,
      (reply) => replies.push(reply),
      () => 1000,
    )
    const playing = handle({ type: 'play', id: 1, key: 'a', doc: first })
    await vi.waitFor(() => expect(seconds(replies, 1)).toBe(1 + 2 + 4 + 8))
    expect(AHEAD_SECONDS).toBe(12)
    await new Promise((resolve) => setTimeout(resolve, 300))
    expect(seconds(replies, 1)).toBe(15)
    // the switch is taken up at once, and the first piece sends nothing more
    const dropped = replies.length
    const switched = handle({ type: 'play', id: 2, key: 'b', doc: second })
    await vi.waitFor(() => expect(seconds(replies, 2)).toBeGreaterThan(0), { timeout: 5000 })
    await Promise.all([playing, switched, handle({ type: 'stop', id: 3 })])
    expect(replies.slice(dropped).every((r) => r.id === 2)).toBe(true)
    expect(replies.some((r) => r.kind === 'done')).toBe(false)

    // the player opens one channel (Worker) for both pieces
    const post = vi.fn<(request: PreviewRequest) => void>()
    const connect = vi.fn<Connect>(() => ({ post, dispose: vi.fn() }))
    const player = new PreviewPlayer(connect)
    player.toggle('a', async () => serializeText(first))
    await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(1))
    player.toggle('b', async () => serializeText(second))
    await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(3))
    expect(connect).toHaveBeenCalledTimes(1)
    expect(post.mock.calls.map(([request]) => request.type)).toEqual(['play', 'stop', 'play'])
    player.dispose()
  })

  it('a prepared piece plays from the render begun while pointing at it', async () => {
    const doc = piece(shortPiece.id)
    const replies: PreviewReply[] = []
    const handle = previewService(loadData, (reply) => replies.push(reply), racing())
    const progressive = vi.spyOn(MusicRenderer.prototype, 'progressive')
    await handle({ type: 'prepare', key: 'a', doc })
    expect(progressive).toHaveBeenCalledTimes(1)
    // nothing is sent until it plays
    expect(replies).toEqual([])
    await handle({ type: 'play', id: 1, key: 'a', doc })
    expect(progressive).toHaveBeenCalledTimes(1)
    const whole = new MusicRenderer().update(doc)
    const chunks = replies.filter((r): r is Chunk => r.kind === 'chunk')
    expect(chunks[0]!.left.length).toBe(FIRST_CHUNK_SECONDS * SAMPLE_RATE)
    expect(chunks.reduce((n, c) => n + c.left.length, 0)).toBe(whole.left.length)
    expect(chunks[1]!.left[0]).toBe(whole.left[chunks[1]!.from])
    // a second play renders afresh
    await handle({ type: 'play', id: 2, key: 'a', doc })
    expect(progressive).toHaveBeenCalledTimes(2)
    progressive.mockRestore()
  })
})

/** An audio context whose clock the test sets, recording when each source starts. */
class FakeContext {
  currentTime = 0
  sampleRate = SAMPLE_RATE
  destination = {}
  starts: { at: number; seconds: number; source: FakeSource }[] = []
  resume = async () => {}
  close = async () => {}
  createBuffer(_channels: number, length: number, sampleRate: number) {
    return { duration: length / sampleRate, copyToChannel() {} }
  }
  createBufferSource() {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const context = this
    const source: FakeSource = {
      buffer: null,
      onended: null,
      connect() {},
      disconnect() {},
      stop() {},
      start(at: number) {
        context.starts.push({ at, seconds: source.buffer!.duration, source })
      },
    }
    return source
  }
}
interface FakeSource {
  buffer: { duration: number } | null
  onended: (() => void) | null
  connect(): void
  disconnect(): void
  stop(): void
  start(at: number): void
}

/** A player on a fake context and a channel the test answers. */
function harness() {
  const context = new FakeContext()
  vi.stubGlobal('AudioContext', function () {
    return context
  })
  const posts: PreviewRequest[] = []
  let receive: (reply: PreviewReply) => void = () => {}
  const player = new PreviewPlayer((r) => {
    receive = r
    return { post: (request) => posts.push(request), dispose() {} }
  })
  const playId = () => (posts.filter((p) => p.type === 'play').at(-1) as { id: number }).id
  const chunk = (from: number, seconds: number) =>
    receive({
      id: playId(),
      kind: 'chunk',
      from: from * SAMPLE_RATE,
      left: new Float32Array(seconds * SAMPLE_RATE),
      right: new Float32Array(seconds * SAMPLE_RATE),
    })
  return { context, posts, player, playId, chunk, reply: (r: PreviewReply) => receive(r) }
}

describe('preview player', () => {
  it('the preview plays the first chunk at once and the next ones back to back', async () => {
    const { context, posts, player, playId, chunk, reply } = harness()
    player.toggle('a', async () => serializeText(piece(shortPiece.id)))
    expect(player.status).toBe('loading')
    await vi.waitFor(() => expect(posts.some((p) => p.type === 'play')).toBe(true))
    reply({ id: playId(), kind: 'begin', length: 7 * SAMPLE_RATE, sampleRate: SAMPLE_RATE })
    context.currentTime = 0.2
    chunk(0, 1)
    expect(player.status).toBe('playing')
    const zero = context.starts[0]!.at
    // on a sample of the context's clock, a little ahead
    expect(zero).toBeGreaterThan(0.2)
    expect(zero).toBeLessThan(0.25)
    expect(Math.abs(zero * SAMPLE_RATE - Math.round(zero * SAMPLE_RATE))).toBeLessThan(1e-6)
    context.currentTime = 0.6
    chunk(1, 2)
    context.currentTime = 1.5
    chunk(3, 4)
    expect(context.starts.map((s) => s.at - zero)).toEqual([0, 1, 3])
    reply({ id: playId(), kind: 'done' })
    expect(player.status).toBe('playing')
    for (const { source } of context.starts) source.onended?.()
    expect(player.status).toBe('idle')
    expect(player.current).toBeNull()
    vi.unstubAllGlobals()
  })

  it('a late chunk waits and the preview goes on from where it stopped', async () => {
    const { context, posts, player, chunk } = harness()
    player.toggle('a', async () => serializeText(piece(shortPiece.id)))
    await vi.waitFor(() => expect(posts.some((p) => p.type === 'play')).toBe(true))
    chunk(0, 1)
    const zero = context.starts[0]!.at
    // the second chunk comes half a second after the first one ran out
    context.currentTime = zero + 1.5
    chunk(1, 2)
    const late = context.starts[1]!.at
    expect(late).toBeGreaterThan(context.currentTime)
    expect(late).toBeLessThan(context.currentTime + 0.05)
    // and the next one joins on it
    context.currentTime = late + 0.5
    chunk(3, 4)
    expect(context.starts[2]!.at - late).toBeCloseTo(2, 9)
    player.stop()
    expect(player.status).toBe('idle')
    vi.unstubAllGlobals()
  })

  it('a preview without a sound output stops after 5 s and says so', async () => {
    const { context, posts, player, chunk } = harness()
    // Firefox without an output device: resume() never settles and the clock stands still
    context.resume = () => new Promise<void>(() => {})
    vi.useFakeTimers()
    try {
      player.toggle('a', async () => serializeText(piece(shortPiece.id)))
      await vi.waitFor(() => expect(posts.some((p) => p.type === 'play')).toBe(true))
      chunk(0, 1)
      expect(player.status).toBe('playing')
      await vi.advanceTimersByTimeAsync(5000)
      expect(player.error).toBeInstanceOf(SoundOutputError)
      expect([player.status, player.current]).toEqual(['idle', 'a'])
      // a piece stopped meanwhile says nothing
      player.toggle('a', async () => serializeText(piece(shortPiece.id)))
      player.stop()
      await vi.advanceTimersByTimeAsync(5000)
      expect(player.error).toBeNull()
    } finally {
      vi.useRealTimers()
      vi.unstubAllGlobals()
    }
  })

  it('pointing at ▶ prepares the piece without sound and the click reuses it', async () => {
    const { context, posts, player } = harness()
    const text = serializeText(piece(shortPiece.id))
    const load = vi.fn(async () => text)
    player.prepare('a', load)
    player.prepare('a', load)
    await vi.waitFor(() => expect(posts.map((p) => p.type)).toEqual(['prepare']))
    expect(player.status).toBe('idle')
    expect(context.starts).toEqual([])
    const again = vi.fn(async () => text)
    player.toggle('a', again)
    await vi.waitFor(() => expect(posts.at(-1)?.type).toBe('play'))
    expect(load).toHaveBeenCalledTimes(1)
    expect(again).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })
})

describe('a library piece renders whole for background music', () => {
  it('equals the full render and does not stop a play', async () => {
    const doc = piece(shortPiece.id)
    const player = new PreviewPlayer((receive) => {
      const handle = previewService(loadData, receive, racing())
      return { post: (r: PreviewRequest) => void handle(r), dispose() {} }
    })
    const rendered = await player.render(doc)
    const whole = new MusicRenderer().update(doc)
    expect(rendered.sampleRate).toBe(SAMPLE_RATE)
    expect(rendered.left.length).toBe(whole.left.length)
    expect(rendered.right[1000]).toBe(whole.right[1000])
    player.dispose()
  })

  it('renders a library piece only as far as it is asked', async () => {
    const doc = piece(shortPiece.id)
    const player = new PreviewPlayer((receive) => {
      const handle = previewService(loadData, receive, racing())
      return { post: (r: PreviewRequest) => void handle(r), dispose() {} }
    })
    const progress: number[] = []
    const rendered = await player.render(doc, (done) => progress.push(done), 3)
    const whole = new MusicRenderer().update(doc)
    // the first 3 s of the full render, to the sample
    expect(rendered.left.length).toBe(3 * SAMPLE_RATE)
    expect(rendered.left[2 * SAMPLE_RATE]).toBe(whole.left[2 * SAMPLE_RATE])
    expect(rendered.right[100]).toBe(whole.right[100])
    expect(progress.at(-1)).toBe(1)
    player.dispose()
  })

  it('a whole render hands each chunk on as it renders', async () => {
    const doc = piece(shortPiece.id)
    const player = new PreviewPlayer((receive) => {
      const handle = previewService(loadData, receive, racing())
      return { post: (r: PreviewRequest) => void handle(r), dispose() {} }
    })
    const chunks: { from: number; size: number; length: number; rate: number }[] = []
    const left = new Float32Array(4 * SAMPLE_RATE)
    const rendered = await player.render(doc, undefined, 4, (c) => {
      chunks.push({ from: c.from, size: c.left.length, length: c.length, rate: c.sampleRate })
      left.set(c.left, c.from)
    })
    // a first chunk of 1 s, then twice as long, back to back to the end
    expect(chunks.map((c) => c.size / SAMPLE_RATE)).toEqual([FIRST_CHUNK_SECONDS, 2, 1])
    expect(chunks.map((c) => c.from)).toEqual([0, SAMPLE_RATE, 3 * SAMPLE_RATE])
    expect(chunks.every((c) => c.length === 4 * SAMPLE_RATE && c.rate === SAMPLE_RATE)).toBe(true)
    // the chunks together are the render, sample for sample
    expect(left).toEqual(rendered.left)
    player.dispose()
  })

  it('a whole render reports rising progress', async () => {
    const doc = piece(shortPiece.id)
    const player = new PreviewPlayer((receive) => {
      const handle = previewService(loadData, receive, racing())
      return { post: (r: PreviewRequest) => void handle(r), dispose() {} }
    })
    const progress: number[] = []
    const rendered = await player.render(doc, (done) => progress.push(done))
    // a piece of 15 s or more takes two chunks of 8 s at least
    expect(progress.length).toBeGreaterThan(1)
    expect(progress.every((p, i) => p > (progress[i - 1] ?? 0) && p <= 1)).toBe(true)
    expect(progress.at(-1)).toBe(1)
    // the samples equal the full render: the test above compares them
    expect(rendered.left.length).toBeGreaterThan(15 * SAMPLE_RATE)
    player.dispose()
  }, 180_000)
})
