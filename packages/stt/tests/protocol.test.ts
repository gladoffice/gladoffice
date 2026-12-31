// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest'
import { sttHandler, type OpenStt, type SttReply } from '../src/protocol'

const run = vi.hoisted(() =>
  vi.fn(async (_opened: unknown, _request: unknown, _options: { signal: AbortSignal }) => ({
    language: 'en',
    duration: 1000,
    segments: [],
  })),
)
vi.mock('../src/transcribe', () => ({ transcribeOpened: run }))

const folders = { folder: 'https://x/cutout/a/', site: 'https://x/', ort: 'https://x/ort/b/' }
const request = { audio: new Float32Array(16000) }
const noSmaller = async () => {
  throw new Error('only the larger model has a smaller one')
}

describe('protocol', () => {
  it('opens a model once, reports the download and answers the transcript', async () => {
    const replies: SttReply[] = []
    const open = vi.fn<OpenStt>(async (_model, _folders, progress) => {
      progress(5, 10)
      return {} as never
    })
    const handle = sttHandler(open, (r) => replies.push(r), noSmaller)
    await handle({ type: 'transcribe', id: 1, request, ...folders })
    await handle({ type: 'transcribe', id: 2, request, ...folders })
    expect(open).toHaveBeenCalledTimes(1)
    expect(replies[0]).toEqual({
      type: 'progress',
      id: 1,
      progress: { stage: 'download', loaded: 5, total: 10 },
    })
    expect(replies.filter((r) => r.type === 'result').map((r) => r.id)).toEqual([1, 2])
  })

  it('a cancelled first download answers AbortError and the next request opens again', async () => {
    const replies: SttReply[] = []
    let calls = 0
    const open: OpenStt = (_m, _f, _p, signal) =>
      calls++ === 0
        ? new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)))
        : Promise.resolve({} as never)
    const handle = sttHandler(open, (r) => replies.push(r), noSmaller)
    const first = handle({ type: 'transcribe', id: 1, request, ...folders })
    await Promise.resolve()
    await handle({ type: 'cancel', id: 1 })
    await first
    await handle({ type: 'transcribe', id: 2, request, ...folders })
    expect(replies).toContainEqual({ type: 'error', id: 1, message: 'AbortError' })
    expect(replies.at(-1)).toMatchObject({ type: 'result', id: 2 })
  })

  it('a larger model that fails gives the recording to a smaller one, which the transcript names', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const replies: SttReply[] = []
    const close = vi.fn(async () => {})
    const open = vi.fn<OpenStt>(
      async (model) => (model === 'turbo' ? { native: { provider: 'cpu', close } } : {}) as never,
    )
    const large = { ...request, model: 'turbo' as const }
    const handle = sttHandler(
      open,
      (r) => replies.push(r),
      async () => 'small',
    )
    await handle({ type: 'transcribe', id: 1, request: large, ...folders })
    expect(replies.at(-1)).toEqual({
      type: 'result',
      id: 1,
      transcript: { language: 'en', duration: 1000, segments: [] },
    })
    run.mockRejectedValueOnce(new Error('The value fresh_k is not kept.'))
    await handle({ type: 'transcribe', id: 2, request: large, ...folders })
    expect(replies.at(-1)).toMatchObject({
      type: 'result',
      id: 2,
      transcript: { instead: 'small' },
    })
    expect(open.mock.calls.map(([model]) => model)).toEqual(['turbo', 'small'])
    expect(close).toHaveBeenCalledOnce()

    // one that cannot be opened (offline, no memory) too
    open.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    await handle({ type: 'transcribe', id: 3, request: large, ...folders })
    expect(replies.at(-1)).toMatchObject({
      type: 'result',
      id: 3,
      transcript: { instead: 'small' },
    })

    // and one this computer has no memory for is not opened
    open.mockClear()
    await handle({ type: 'transcribe', id: 5, request: large, unfit: true, ...folders })
    expect(replies.at(-1)).toMatchObject({ transcript: { instead: 'small' } })
    expect(open).not.toHaveBeenCalled()

    // Cancel is not a failure
    run.mockImplementationOnce(async (_opened, _request, { signal }) => {
      await handle({ type: 'cancel', id: 4 })
      throw signal.reason
    })
    await handle({ type: 'transcribe', id: 4, request: large, ...folders })
    expect(replies.at(-1)).toEqual({ type: 'error', id: 4, message: 'AbortError' })
    warn.mockRestore()
  })

  it('a larger model that fails with no smaller one on the device is an error, and nothing downloads', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const replies: SttReply[] = []
    const open = vi.fn<OpenStt>(async () => {
      throw new Error('out of memory')
    })
    const handle = sttHandler(
      open,
      (r) => replies.push(r),
      async () => undefined,
    )
    const large = { ...request, model: 'turbo' as const }
    await handle({ type: 'transcribe', id: 1, request: large, ...folders })
    expect(replies).toEqual([{ type: 'error', id: 1, message: 'out of memory' }])
    expect(open).toHaveBeenCalledOnce()
    warn.mockRestore()
  })

  it('a small model that fails is an error', async () => {
    const replies: SttReply[] = []
    const handle = sttHandler(
      async () => ({}) as never,
      (r) => replies.push(r),
      noSmaller,
    )
    run.mockRejectedValueOnce(new Error('out of memory'))
    await handle({ type: 'transcribe', id: 1, request, ...folders })
    expect(replies.at(-1)).toEqual({ type: 'error', id: 1, message: 'out of memory' })
  })

  it('a runtime that failed is opened again for the next request, not after a Cancel', async () => {
    const open = vi.fn<OpenStt>(async () => ({}) as never)
    const handle = sttHandler(open, () => {}, noSmaller)
    run.mockRejectedValueOnce(new Error('memory access out of bounds'))
    await handle({ type: 'transcribe', id: 1, request, ...folders })
    await handle({ type: 'transcribe', id: 2, request, ...folders })
    expect(open).toHaveBeenCalledTimes(2)
    run.mockImplementationOnce(async (_opened, _request, { signal }) => {
      await handle({ type: 'cancel', id: 3 })
      throw signal.reason
    })
    await handle({ type: 'transcribe', id: 3, request, ...folders })
    await handle({ type: 'transcribe', id: 4, request, ...folders })
    expect(open).toHaveBeenCalledTimes(2)
  })

  it('a model that failed to open is opened again for the next request', async () => {
    const replies: SttReply[] = []
    let calls = 0
    const open: OpenStt = async () => {
      if (calls++ === 0) throw new Error('protobuf parsing failed')
      return {} as never
    }
    const handle = sttHandler(open, (r) => replies.push(r), noSmaller)
    await handle({ type: 'transcribe', id: 1, request, ...folders })
    expect(replies.at(-1)).toEqual({ type: 'error', id: 1, message: 'protobuf parsing failed' })
    await handle({ type: 'transcribe', id: 2, request, ...folders })
    expect(replies.at(-1)).toMatchObject({ type: 'result', id: 2 })
  })
})
