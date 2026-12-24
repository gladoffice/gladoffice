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

describe('protocol', () => {
  it('opens a model once, reports the download and answers the transcript', async () => {
    const replies: SttReply[] = []
    const open = vi.fn<OpenStt>(async (_model, _folders, progress) => {
      progress(5, 10)
      return {} as never
    })
    const handle = sttHandler(open, (r) => replies.push(r))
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
    const handle = sttHandler(open, (r) => replies.push(r))
    const first = handle({ type: 'transcribe', id: 1, request, ...folders })
    await Promise.resolve()
    await handle({ type: 'cancel', id: 1 })
    await first
    await handle({ type: 'transcribe', id: 2, request, ...folders })
    expect(replies).toContainEqual({ type: 'error', id: 1, message: 'AbortError' })
    expect(replies.at(-1)).toMatchObject({ type: 'result', id: 2 })
  })

  it('a native run that fails gives the recording to the page’s runtime, for later requests too', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const replies: SttReply[] = []
    const close = vi.fn(async () => {})
    const tried: boolean[] = []
    const open: OpenStt = async (_m, _f, _p, _s, native) => {
      tried.push(native)
      return (native ? { native: { provider: 'cpu', close } } : {}) as never
    }
    const handle = sttHandler(open, (r) => replies.push(r), true)
    run.mockRejectedValueOnce(new Error('The value fresh_k is not kept.'))
    await handle({ type: 'transcribe', id: 1, request, ...folders })
    await handle({ type: 'transcribe', id: 2, request: { ...request, model: 'small' }, ...folders })
    expect(replies.map((r) => [r.type, r.id])).toEqual([
      ['result', 1],
      ['result', 2],
    ])
    expect(tried).toEqual([true, false, false])
    expect(close).toHaveBeenCalledOnce()
    expect(warn).toHaveBeenCalledOnce()

    // a failure on the page's runtime is the answer, and Cancel is not a failure
    run.mockRejectedValueOnce(new Error('out of memory'))
    await handle({ type: 'transcribe', id: 3, request, ...folders })
    expect(replies.at(-1)).toEqual({ type: 'error', id: 3, message: 'out of memory' })
    tried.length = 0
    const other = sttHandler(open, (r) => replies.push(r), true)
    run.mockImplementationOnce(async (_opened, _request, { signal }) => {
      await other({ type: 'cancel', id: 4 })
      throw signal.reason
    })
    await other({ type: 'transcribe', id: 4, request, ...folders })
    expect(replies.at(-1)).toEqual({ type: 'error', id: 4, message: 'AbortError' })
    expect(tried).toEqual([true])
    warn.mockRestore()
  })

  it('the desktop app’s runtime is not tried unless it is turned on', async () => {
    const open = vi.fn<OpenStt>(async () => ({}) as never)
    await sttHandler(open, () => {})({ type: 'transcribe', id: 1, request, ...folders })
    expect(open.mock.calls[0]![4]).toBe(false)
  })

  it('a runtime that failed is opened again for the next request, not after a Cancel', async () => {
    const open = vi.fn<OpenStt>(async () => ({}) as never)
    const handle = sttHandler(open, () => {})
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
    const handle = sttHandler(open, (r) => replies.push(r))
    await handle({ type: 'transcribe', id: 1, request, ...folders })
    expect(replies.at(-1)).toEqual({ type: 'error', id: 1, message: 'protobuf parsing failed' })
    await handle({ type: 'transcribe', id: 2, request, ...folders })
    expect(replies.at(-1)).toMatchObject({ type: 'result', id: 2 })
  })
})
