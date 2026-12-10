// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from 'vitest'
import { decodeFrame } from '../src/native-compute'
import { decodeAnswer, nativeSheetsWorker } from '../src/native-sheets'
import { encodeCall, endSheetsEngines, pageSheetsEngines } from '../src/native-sheets-engines'

interface Call {
  engine: string
  command: string
  args: unknown[]
  keep?: number
}

/** A frame as Rust's `encode_frame` writes it. */
function frame(meta: unknown, payload: Uint8Array = new Uint8Array()): Uint8Array {
  const json = new TextEncoder().encode(JSON.stringify(meta))
  const out = new Uint8Array(4 + json.length + payload.length)
  new DataView(out.buffer).setUint32(0, json.length, true)
  out.set(json, 4)
  out.set(payload, 4 + json.length)
  return out
}

/** The native side: records each call with its byte arrays resolved. */
function nativeLink(answer: (call: Call, payload: Uint8Array) => Uint8Array, available = true) {
  const calls: Array<Call & { bytes: Uint8Array[] }> = []
  return {
    calls,
    available: vi.fn(async () => available),
    call: vi.fn(async (request: Uint8Array) => {
      const { meta, bytes } = decodeFrame(request)
      const call = meta as Call
      const found: Uint8Array[] = []
      JSON.stringify(call, (_key, value: unknown) => {
        const at = (value as { $bytes?: [number, number] } | null)?.$bytes
        if (at) found.push(bytes.slice(at[0], at[0] + at[1]))
        return value
      })
      calls.push({ ...call, bytes: found })
      return answer(call, bytes)
    }),
  }
}

/** A WASM worker stand-in that answers every request with `{ wasm: command }`. */
function fakeWorker() {
  const posted: Array<{ id: number; command: string; args: unknown[] }> = []
  const transfers: unknown[] = []
  const target = new EventTarget()
  const worker = Object.assign(target, {
    posted,
    transfers,
    terminate: vi.fn(),
    postMessage(request: { id: number; command: string; args: unknown[] }, transfer?: unknown) {
      posted.push(request)
      transfers.push(transfer)
      if (request.command === 'release') return
      const result =
        request.command === 'openText'
          ? { metadata: { sessionId: 'w1' }, bytes: new Uint8Array([9]) }
          : { wasm: request.command }
      queueMicrotask(() =>
        target.dispatchEvent(
          new MessageEvent('message', { data: { id: request.id, ok: true, result } }),
        ),
      )
    },
  })
  return worker
}

function client(worker: Worker) {
  const responses: unknown[] = []
  worker.addEventListener('message', (event) => responses.push((event as MessageEvent).data))
  const next = async (count: number) => {
    await vi.waitFor(() => expect(responses.length).toBeGreaterThanOrEqual(count))
    return responses[count - 1] as { id: number; ok: boolean; result?: unknown; fatal?: boolean }
  }
  return { responses, next }
}

const ok = (result: unknown, payload?: Uint8Array) => frame({ ok: true, result }, payload)

afterEach(() => vi.restoreAllMocks())

describe('native sheets engine (docs/spec/native-compute.md, Sheets)', () => {
  it('a call crosses as one frame with its byte arrays after the JSON', () => {
    const encoded = encodeCall({ args: [new Uint8Array([1, 2]), 'x', [new Uint8Array([3])]] })
    const { meta, bytes } = decodeFrame(encoded)
    expect(meta).toEqual({ args: [{ $bytes: [0, 2] }, 'x', [{ $bytes: [2, 1] }]] })
    expect([...bytes]).toEqual([1, 2, 3])
  })

  it('an answer gets its bytes, shared texts and shared runs back', () => {
    const answer = decodeAnswer(
      frame(
        {
          ok: true,
          result: {
            bytes: { $bytes: [1, 2] },
            cells: [{ value: { $text: 0 }, rich: { $rich: 0 } }, { value: { $text: 0 } }],
          },
          texts: ['long'],
          rich: [[{ text: 'a' }]],
        },
        new Uint8Array([0, 5, 6]),
      ),
    )
    const result = answer.result as { bytes: Uint8Array; cells: Array<{ value: unknown }> }
    expect([...result.bytes]).toEqual([5, 6])
    expect(result.bytes.buffer.byteLength).toBe(2) // its own buffer, as a worker's is
    expect(result.cells[1]!.value).toBe('long')
    expect(result.cells[0]).toEqual({ value: 'long', rich: [{ text: 'a' }] })
  })

  it('without the native engine every request goes to the WASM worker', async () => {
    const wasm = fakeWorker()
    const link = nativeLink(() => ok(null), false)
    const worker = nativeSheetsWorker(() => wasm as unknown as Worker, link)
    const { next } = client(worker)
    const request = { id: 1, command: 'open', args: [{ held: 1, bytes: new Uint8Array([1]) }] }
    const transfer = [request.args[0]!.bytes.buffer]
    worker.postMessage(request, transfer)
    expect(await next(1)).toEqual({ id: 1, ok: true, result: { wasm: 'open' } })
    // the request and the caller's transfers reach the worker as they are
    expect(wasm.posted[0]).toBe(request)
    expect(wasm.transfers[0]).toBe(transfer)
    expect(link.call).not.toHaveBeenCalled()
  })

  it('the engine runs natively and starts no worker; a held archive crosses once', async () => {
    const factory = vi.fn(() => fakeWorker() as unknown as Worker)
    const link = nativeLink((call) => ok({ sessionId: 'n1', command: call.command }))
    const worker = nativeSheetsWorker(factory, link)
    const { next } = client(worker)
    const bytes = new Uint8Array([1, 2, 3])
    worker.postMessage({ id: 1, command: 'open', args: [{ held: 4, bytes }, 'a.xlsx'] })
    worker.postMessage({ id: 2, command: 'archiveManifest', args: [{ held: 4 }, false] })
    worker.postMessage({ id: 3, command: 'readRange', args: ['n1', 'sheet-1', {}] })
    expect((await next(3)).result).toEqual({ sessionId: 'n1', command: 'readRange' })
    expect(factory).not.toHaveBeenCalled()
    expect(link.calls.map((call) => call.command)).toEqual(['open', 'archiveManifest', 'readRange'])
    expect(link.calls[0]!.bytes).toEqual([bytes])
    expect(link.calls[1]!.args[0]).toEqual({ held: 4 })
    expect(new Set(link.calls.map((call) => call.engine)).size).toBe(1)
  })

  it('a native open that cannot run falls back to WASM, and that session stays there', async () => {
    const wasm = fakeWorker()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const link = nativeLink((call) => {
      if (call.command === 'open') throw new Error('The spreadsheet engine did not start')
      return ok({ native: call.command })
    })
    const worker = nativeSheetsWorker(() => wasm as unknown as Worker, link)
    const { next } = client(worker)
    const bytes = new Uint8Array([7])
    worker.postMessage({ id: 1, command: 'open', args: [{ held: 1, bytes }] })
    expect((await next(1)).result).toEqual({ wasm: 'open' })
    expect(wasm.posted[0]!.args[0]).toEqual({ held: 1, bytes })
  })

  it('a file the native engine refuses is answered once, not opened again in WASM', async () => {
    const wasm = fakeWorker()
    const link = nativeLink((call) =>
      call.command === 'open'
        ? frame({ ok: false, message: 'not a workbook', fatal: false })
        : ok({ native: call.command }),
    )
    let started = 0
    const worker = nativeSheetsWorker(() => (started++, wasm as unknown as Worker), link)
    const { next } = client(worker)
    worker.postMessage({ id: 1, command: 'open', args: [{ held: 1, bytes: new Uint8Array([7]) }] })
    expect(await next(1)).toMatchObject({ id: 1, ok: false, fatal: false })
    expect(started).toBe(0)
    // and its archive was not taken as held: the next call sends the bytes again
    worker.postMessage({ id: 2, command: 'archiveManifest', args: [{ held: 1 }] })
    await next(2)
    expect(link.calls[1]!.args[0]).toMatchObject({ held: 1, bytes: { $bytes: [0, 1] } })
  })

  it('a host task runs in the worker, with a held archive the worker has not seen', async () => {
    const wasm = fakeWorker()
    const link = nativeLink(() => ok({ sessionId: 'n1' }))
    const worker = nativeSheetsWorker(() => wasm as unknown as Worker, link)
    const { next } = client(worker)
    const bytes = new Uint8Array([1, 2])
    worker.postMessage({ id: 1, command: 'open', args: [{ held: 2, bytes }] })
    worker.postMessage({ id: 2, command: 'planSave', args: [{ held: 2 }, 'x'] })
    expect((await next(2)).result).toEqual({ wasm: 'planSave' })
    expect(wasm.posted[0]!.args[0]).toEqual({ held: 2, bytes })
    // a session a task opened in the worker is read there
    worker.postMessage({ id: 3, command: 'openText', args: [] })
    await next(3)
    worker.postMessage({ id: 4, command: 'readRange', args: ['w1', 'sheet-1', {}] })
    expect((await next(4)).result).toEqual({ wasm: 'readRange' })
    expect(link.calls.map((call) => call.command)).toEqual(['open'])
  })

  it('a failed call on a native session is fatal: the editor reopens', async () => {
    const link = nativeLink((call) => {
      if (call.command === 'readRange') throw new Error('gone')
      return ok({ sessionId: 'n1' })
    })
    const worker = nativeSheetsWorker(() => fakeWorker() as unknown as Worker, link)
    const { next } = client(worker)
    worker.postMessage({ id: 1, command: 'readRange', args: ['n1', 's', {}] })
    expect(await next(1)).toMatchObject({ id: 1, ok: false, fatal: true })
  })

  it('a kept result is held natively, and terminate disposes the native engine', async () => {
    const link = nativeLink(() => ok({ $bytes: [0, 1] }, new Uint8Array([5])))
    const worker = nativeSheetsWorker(() => fakeWorker() as unknown as Worker, link)
    const { next } = client(worker)
    worker.postMessage({ id: 1, command: 'saveArchive', args: [new Uint8Array([1]), {}], keep: 9 })
    expect([...((await next(1)).result as Uint8Array)]).toEqual([5])
    expect(link.calls[0]!.keep).toBe(9)
    worker.postMessage({ id: 2, command: 'release', args: [9] })
    await vi.waitFor(() => expect(link.calls).toHaveLength(2))
    worker.terminate()
    await vi.waitFor(() =>
      expect(link.calls.map((call) => call.command)).toEqual(['saveArchive', 'release', 'dispose']),
    )
  })

  it('the page lists its native engines, so a removed frame’s can be ended from outside', async () => {
    pageSheetsEngines().clear()
    const link = nativeLink(() => ok(null))
    const worker = nativeSheetsWorker(() => fakeWorker() as unknown as Worker, link)
    const { next } = client(worker)
    worker.postMessage({ id: 1, command: 'prewarm', args: [] })
    await next(1)
    const engine = link.calls[0]!.engine
    const engines = pageSheetsEngines()
    expect(engines.has(engine)).toBe(true)
    // the shell ends them when the frame goes without its own terminate
    const ended: string[] = []
    await endSheetsEngines(engines, async (frame) => {
      const call = decodeFrame(frame).meta as Call
      ended.push(`${call.command} ${call.engine}`)
    })
    expect(ended).toEqual([`dispose ${engine}`])
    expect(engines.size).toBe(0)
  })

  it('one failed request answers itself and the next still runs', async () => {
    const link = nativeLink(() => ok(null), false)
    let starts = 0
    const worker = nativeSheetsWorker(() => {
      if (starts++ === 0) throw new Error('no worker')
      return fakeWorker() as unknown as Worker
    }, link)
    const { next } = client(worker)
    worker.postMessage({ id: 1, command: 'open', args: [] })
    worker.postMessage({ id: 2, command: 'open', args: [] })
    expect(await next(1)).toMatchObject({ id: 1, ok: false, fatal: false })
    expect(await next(2)).toMatchObject({ id: 2, ok: true })
  })
})
