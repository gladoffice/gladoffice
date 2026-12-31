// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest'
import { ComputeServer, type ComputePort } from './compute'
import { ComputeHost, type ComputeChild } from './compute-host'

class FakeChild implements ComputeChild {
  posted: { message: unknown; transfer?: unknown[] }[] = []
  killed = false
  private exit?: (code: number) => void
  postMessage(message: unknown, transfer?: unknown[]) {
    this.posted.push({ message, transfer })
  }
  once(_event: 'exit', listener: (code: number) => void) {
    this.exit = listener
    return this
  }
  kill() {
    this.killed = true
    this.exit?.(0)
    return true
  }
  crash() {
    this.exit?.(139)
  }
}

function host() {
  const children: FakeChild[] = []
  let made = 0
  const compute = new ComputeHost(
    () => {
      const child = new FakeChild()
      children.push(child)
      return child
    },
    () => {
      made += 1
      return { port1: `child-end-${made}`, port2: `page-end-${made}` }
    },
  )
  return { compute, children }
}

describe('ComputeHost (main process)', () => {
  it('the compute process starts on the first port and each request gets its own port', () => {
    const { compute, children } = host()
    expect(children).toHaveLength(0)
    expect(compute.port()).toBe('page-end-1')
    expect(compute.port()).toBe('page-end-2')
    expect(children).toHaveLength(1)
    expect(children[0]!.posted).toEqual([
      { message: { type: 'port' }, transfer: ['child-end-1'] },
      { message: { type: 'port' }, transfer: ['child-end-2'] },
    ])
  })

  it('a crash fails nothing in the main process, and the next port starts a new process', () => {
    const { compute, children } = host()
    compute.port()
    children[0]!.crash()
    expect(compute.port()).toBe('page-end-2')
    expect(children).toHaveLength(2)
    expect(children[1]!.posted[0]!.transfer).toEqual(['child-end-2'])
  })

  it('after three crashes no port is given', () => {
    const { compute, children } = host()
    for (let crash = 0; crash < 3; crash += 1) {
      compute.port()
      children.at(-1)!.crash()
    }
    expect(() => compute.port()).toThrow(/stopped/)
    expect(children).toHaveLength(3)
  })

  it('quitting is no crash', () => {
    const { compute, children } = host()
    for (let quit = 0; quit < 3; quit += 1) {
      compute.port()
      compute.stop()
    }
    expect(children.every((child) => child.killed)).toBe(true)
    expect(compute.port()).toBe('page-end-4')
  })

  it('a page reload is passed on to the compute process', () => {
    const { compute, children } = host()
    compute.pageLoading() // no process yet: nothing to end, none started
    expect(children).toHaveLength(0)
    compute.port()
    compute.pageLoading()
    expect(children[0]!.posted.at(-1)).toEqual({
      message: { type: 'page-loading' },
      transfer: undefined,
    })
  })
})

class FakePort implements ComputePort {
  sent: unknown[] = []
  private listeners: { message?: (event: { data: unknown }) => void; close?: () => void } = {}
  postMessage(message: unknown) {
    this.sent.push(message)
  }
  on(event: 'message' | 'close', listener: (event: { data: unknown }) => void) {
    this.listeners[event] = listener as never
    return this
  }
  start() {}
  receive(data: unknown) {
    this.listeners.message!({ data })
  }
  close() {
    this.listeners.close!()
  }
}

const settle = () => new Promise((done) => setTimeout(done, 0))

function server(addon: Record<string, unknown>) {
  const compute = new ComputeServer(addon)
  const port = new FakePort()
  compute.add(port)
  return { compute, port }
}

describe('ComputeServer (compute process)', () => {
  it('a call answers its bytes as an ArrayBuffer of exactly their length', async () => {
    const native_trace_run = vi.fn(async (_meta: unknown, body: Uint8Array) =>
      // Node's Buffer may be a view into a larger pooled buffer
      Buffer.from(body).subarray(1, 3),
    )
    const { port } = server({ native_trace_run })
    const bytes = Uint8Array.of(1, 2, 3, 4)
    port.receive({ id: 7, command: 'native_trace_run', meta: { a: 1 }, bytes: bytes.buffer })
    await settle()
    expect(native_trace_run).toHaveBeenCalledWith({ a: 1 }, new Uint8Array([1, 2, 3, 4]))
    const [answer] = port.sent as { id: number; bytes: ArrayBuffer }[]
    expect(answer!.id).toBe(7)
    expect(answer!.bytes).toBeInstanceOf(ArrayBuffer)
    expect([...new Uint8Array(answer!.bytes)]).toEqual([2, 3])
  })

  it('takes a view as the bytes, and native_echo its body alone', async () => {
    const native_echo = vi.fn(async (body: Uint8Array) => Buffer.from(body))
    const { port } = server({ native_echo })
    const whole = Uint8Array.of(9, 8, 7, 6)
    port.receive({ id: 1, command: 'native_echo', bytes: whole.subarray(1, 3) })
    await settle()
    expect(native_echo).toHaveBeenCalledWith(new Uint8Array([8, 7]))
    expect([...new Uint8Array((port.sent[0] as { bytes: ArrayBuffer }).bytes)]).toEqual([8, 7])
  })

  it('an answer that is not bytes travels as a value', async () => {
    const { port } = server({
      native_caps: async () => ({ version: 1, sheets: true }),
      native_ocr_release: async () => undefined,
    })
    port.receive({ id: 1, command: 'native_caps' })
    port.receive({ id: 2, command: 'native_ocr_release', meta: { langs: ['eng'] } })
    await settle()
    expect(port.sent).toEqual([
      { id: 1, value: { version: 1, sheets: true } },
      { id: 2, value: null },
    ])
  })

  it('says how much memory is free, without the addon', async () => {
    const { port } = server({})
    port.receive({ id: 1, command: 'native_memory' })
    await settle()
    expect((port.sent[0] as { value: number }).value).toBeGreaterThan(0)
  })

  it('an unknown command, a test command and a malformed call are refused', async () => {
    const native_test_panic = vi.fn()
    const { port } = server({ native_test_panic, read_file: vi.fn(), native_trace_run: 1 })
    port.receive({ id: 1, command: 'read_file' })
    port.receive({ id: 2, command: 'native_test_panic' })
    port.receive({ id: 3, command: 'native_trace_run' })
    port.receive({ id: 4, command: 'native_nothing' })
    port.receive({ id: 5, command: 'native_mp3_encode', bytes: 'not bytes' })
    port.receive('nonsense')
    port.receive({ command: 'native_caps' })
    await settle()
    expect(native_test_panic).not.toHaveBeenCalled()
    expect(port.sent.map((answer) => (answer as { id: number }).id)).toEqual([1, 2, 3, 4, 5])
    for (const answer of port.sent) expect(answer).toHaveProperty('error')
  })

  it('a rejected native call answers its error', async () => {
    const { port } = server({
      native_ocr_recognize: async () => {
        throw new Error('The native code stopped on an internal error.')
      },
    })
    port.receive({ id: 4, command: 'native_ocr_recognize', bytes: new ArrayBuffer(1) })
    await settle()
    expect(port.sent).toEqual([{ id: 4, error: 'The native code stopped on an internal error.' }])
  })

  it('a cancelled call answers at once and its late answer is dropped', async () => {
    let finish!: (bytes: Buffer) => void
    const { port } = server({
      native_onnx_run: () => new Promise<Buffer>((done) => (finish = done)),
    })
    port.receive({ id: 3, command: 'native_onnx_run', bytes: new ArrayBuffer(8) })
    port.receive({ cancel: 3 })
    port.receive({ cancel: 99 }) // a call that is not running: nothing to answer
    expect(port.sent).toEqual([{ id: 3, error: 'Cancelled.' }])
    finish(Buffer.alloc(1 << 20))
    await settle()
    expect(port.sent).toHaveLength(1)
  })

  it('progress goes to every open port and stops at a closed one', async () => {
    const { compute, port } = server({})
    const other = new FakePort()
    compute.add(other)
    compute.emit({ event: 'native-ocr-progress', payload: { job: 1, progress: 5 } })
    other.close()
    compute.emit({ event: 'native-ocr-progress', payload: { job: 1, progress: 10 } })
    expect(port.sent).toHaveLength(2)
    expect(other.sent).toEqual([{ event: 'native-ocr-progress', payload: { job: 1, progress: 5 } }])
  })

  it('a port that closes mid-call gets no answer', async () => {
    let finish!: (bytes: Buffer) => void
    const { port } = server({
      native_mp3_encode: () => new Promise<Buffer>((done) => (finish = done)),
    })
    port.receive({ id: 1, command: 'native_mp3_encode', bytes: new ArrayBuffer(4) })
    port.close()
    finish(Buffer.alloc(4))
    await settle()
    expect(port.sent).toEqual([])
  })

  it('the sheets engines are always the main page’s', async () => {
    const native_sheets_call = vi.fn(async () => Buffer.alloc(0))
    const { port } = server({ native_sheets_call })
    port.receive({
      id: 1,
      command: 'native_sheets_call',
      meta: { page: 'other' },
      bytes: new ArrayBuffer(2),
    })
    await settle()
    expect(native_sheets_call).toHaveBeenCalledWith({ page: 'main' }, new Uint8Array(2))
  })

  it('a page reload ends its sheets engines', () => {
    const computePageLoading = vi.fn()
    const { compute } = server({ computePageLoading })
    compute.pageLoading()
    expect(computePageLoading).toHaveBeenCalledOnce()
  })
})
