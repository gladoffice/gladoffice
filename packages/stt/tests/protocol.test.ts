// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest'
import { sttHandler, type OpenStt, type SttReply } from '../src/protocol'

vi.mock('../src/transcribe', () => ({
  transcribeOpened: async () => ({ language: 'en', duration: 1000, segments: [] }),
}))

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
