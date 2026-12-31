// SPDX-License-Identifier: Apache-2.0
// The one-click cut-out's worker protocol (docs/spec/editors.md, Remove Background).
import { describe, expect, it, vi } from 'vitest'
import { COLORIZE_SIZE, mergeChroma } from '../src/colorize'
import { LARGER_CUTOUT_FILE } from '../src/folder'
import { LARGER_SIZE, MODEL_SIZE } from '../src/mask'
import {
  COLORIZE_MODEL_FILE,
  type ColorizeRequest,
  cutoutHandler,
  type CutReply,
  type CutRequest,
  type Runtime,
} from '../src/protocol'

const request = (id: number): CutRequest => ({
  type: 'cut',
  id,
  folder: 'https://example.test/cutout/abc/',
  ort: 'https://example.test/ort/def/',
  width: 4,
  height: 2,
  data: new Uint8ClampedArray(4 * 2 * 4).fill(200),
})

/** a stub model: the subject is the right half of its input */
const stub: Runtime = {
  backend: 'stub',
  async run(input, size) {
    expect(input).toHaveLength(3 * size * size)
    return Array.from({ length: size * size }, (_, i) => (i % size >= size / 2 ? 1 : 0))
  },
}

describe('cut-out worker protocol', () => {
  it('reports the download, then answers with a mask the size of the picture', async () => {
    const replies: CutReply[] = []
    const open = vi.fn(
      async (
        _folders: { folder: string; ort: string },
        progress: (loaded: number, total: number) => void,
      ) => {
        progress(5, 10)
        progress(10, 10)
        return stub
      },
    )
    const handle = cutoutHandler(open, (reply) => replies.push(reply))
    await handle(request(1))
    await handle(request(2))
    // the runtime opens once and is kept
    expect(open).toHaveBeenCalledTimes(1)
    expect(open.mock.calls[0]![0]).toEqual({
      folder: 'https://example.test/cutout/abc/',
      ort: 'https://example.test/ort/def/',
    })
    expect(replies.slice(0, 2)).toEqual([
      { type: 'progress', id: 1, loaded: 5, total: 10 },
      { type: 'progress', id: 1, loaded: 10, total: 10 },
    ])
    const mask = replies[2]!
    expect(mask.type).toBe('mask')
    if (mask.type !== 'mask') return
    expect(mask.backend).toBe('stub')
    expect([...mask.mask]).toEqual([0, 0, 255, 255, 0, 0, 255, 255])
    expect(replies[3]).toMatchObject({ type: 'mask', id: 2 })
  })

  it('a cut-out by the larger model opens its file and runs at its size', async () => {
    const sizes: number[] = []
    const files: string[] = []
    const replies: CutReply[] = []
    const handle = cutoutHandler(
      async (_folders, _progress, file) => {
        files.push(file)
        return {
          backend: 'stub',
          run: async (_input, size) => (sizes.push(size), new Float32Array(size * size).fill(1)),
        }
      },
      (reply) => replies.push(reply),
    )
    await handle({ ...request(1), larger: true })
    expect(files).toEqual([LARGER_CUTOUT_FILE])
    expect(sizes).toEqual([LARGER_SIZE])
    expect(replies[0]).toMatchObject({ type: 'mask', mask: new Uint8ClampedArray(8).fill(255) })
  })

  it('reports a failure and opens again on the next request', async () => {
    const replies: CutReply[] = []
    const open = vi.fn().mockRejectedValueOnce(new Error('no runtime')).mockResolvedValue(stub)
    const handle = cutoutHandler(open, (reply) => replies.push(reply))
    await handle(request(1))
    expect(replies).toEqual([{ type: 'error', id: 1, message: 'no runtime' }])
    await handle(request(2))
    expect(open).toHaveBeenCalledTimes(2)
    expect(replies[1]).toMatchObject({ type: 'mask', id: 2 })
  })

  it('feeds the model at its input size', async () => {
    const run = vi.fn(stub.run)
    await cutoutHandler(
      async () => ({ ...stub, run }),
      () => {},
    )(request(1))
    expect(run.mock.calls[0]![1]).toBe(MODEL_SIZE)
  })

  it('the worker runs the colorize model by its own file and answers its a*b*', async () => {
    const replies: CutReply[] = []
    const files: string[] = []
    const run = vi.fn(async (input: Float32Array, size: number) => {
      expect(input).toHaveLength(3 * size * size)
      return new Float32Array(2 * size * size).fill(7)
    })
    const handle = cutoutHandler(
      async (_folders, _progress, model) => {
        files.push(model)
        return { backend: 'stub', run }
      },
      (reply) => replies.push(reply),
    )
    await handle(colorizeRequest(1))
    expect(files).toEqual([COLORIZE_MODEL_FILE])
    expect(run.mock.calls[0]![1]).toBe(COLORIZE_SIZE)
    const reply = replies[0]!
    expect(reply).toMatchObject({ type: 'colorized', id: 1, backend: 'stub' })
    if (reply.type === 'colorized') expect(reply.ab).toHaveLength(2 * COLORIZE_SIZE ** 2)
  })

  it('colorize takes only the 512 input and releases its session after the run', async () => {
    const release = vi.fn(async () => {})
    const run = vi.fn(
      async (_input: Float32Array, size: number) => new Float32Array(2 * size * size),
    )
    const open = vi.fn(async () => ({ backend: 'stub', run, release }))
    const handle = cutoutHandler(open, () => {})
    await handle(colorizeRequest(1))
    expect(run.mock.calls[0]![0]).toHaveLength(3 * COLORIZE_SIZE ** 2)
    await vi.waitFor(() => expect(release).toHaveBeenCalledTimes(1))
    // the next Colorize opens the model again
    await handle(colorizeRequest(2))
    expect(open).toHaveBeenCalledTimes(2)
  })

  it('a colorize cancelled while its model loads does not run, and releases its session', async () => {
    const replies: CutReply[] = []
    const run = vi.fn(async () => new Float32Array(2 * COLORIZE_SIZE ** 2))
    const release = vi.fn(async () => {})
    let loaded = () => {}
    const handle = cutoutHandler(
      () =>
        new Promise<Runtime>(
          (resolve) => (loaded = () => resolve({ backend: 'stub', run, release })),
        ),
      (reply) => replies.push(reply),
    )
    const done = handle(colorizeRequest(1))
    await vi.waitFor(() => expect(typeof loaded).toBe('function'))
    await handle({ type: 'cancel', id: 1 })
    loaded()
    await done
    expect(run).not.toHaveBeenCalled()
    await vi.waitFor(() => expect(release).toHaveBeenCalledTimes(1))
  })

  it('the worker merges the colour at the strength and answers the RGBA', async () => {
    const replies: CutReply[] = []
    const open = vi.fn()
    const handle = cutoutHandler(open, (reply) => replies.push(reply))
    const data = new Uint8ClampedArray(4 * 2 * 4).fill(128)
    const ab = new Float32Array(2 * COLORIZE_SIZE ** 2).fill(30)
    await handle({ ...request(3), type: 'merge', data, ab, strength: 0.5 })
    expect(open).not.toHaveBeenCalled()
    const reply = replies[0]!
    expect(reply.type).toBe('merged')
    if (reply.type !== 'merged') return
    expect(reply.data).toEqual(mergeChroma({ width: 4, height: 2, data }, ab, 0.5))
    expect(reply.data[0]).toBeGreaterThan(reply.data[2]!)
  })
})

const colorizeRequest = (id: number): ColorizeRequest => ({
  type: 'colorize',
  id,
  folder: 'https://example.test/cutout/abc/',
  ort: 'https://example.test/ort/def/',
  input: new Float32Array(3 * COLORIZE_SIZE ** 2).fill(0.5),
})
