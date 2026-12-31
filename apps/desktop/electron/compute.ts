// SPDX-License-Identifier: Apache-2.0
// The compute process (docs/spec/desktop-electron.md, The compute process): an Electron utility
// process that loads the addon and runs its native_* functions for the pages' ports, so a
// crash in a C library ends this process, not the app.

import { totalmem } from 'node:os'

/** The parts of Electron's `MessagePortMain` used here. */
export interface ComputePort {
  postMessage(message: unknown): void
  on(event: 'message', listener: (event: { data: unknown }) => void): unknown
  on(event: 'close', listener: () => void): unknown
  start(): void
}

type Addon = Record<string, unknown>
type Id = number | string

const COMMAND = /^native_[a-z0-9_]+$/

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

/**
 * Memory (GB) a program can still take. macOS counts as free only what nothing ever used, a few
 * hundred MB on a healthy Mac, so there it is half of what is installed.
 */
const freeMemory = () =>
  (process.platform === 'darwin' ? totalmem() / 2 : process.availableMemory()) / 2 ** 30

function bytesOf(value: unknown): Uint8Array | undefined | null {
  if (value === undefined) return undefined
  if (value instanceof ArrayBuffer) return new Uint8Array(value)
  if (ArrayBuffer.isView(value))
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
  return null
}

/** An ArrayBuffer of exactly the answer's bytes: a Node Buffer may view a larger pool. */
function exactBuffer(view: ArrayBufferView): ArrayBuffer {
  const { buffer, byteOffset, byteLength } = view
  if (buffer instanceof ArrayBuffer && byteOffset === 0 && byteLength === buffer.byteLength)
    return buffer
  return new Uint8Array(buffer, byteOffset, byteLength).slice().buffer
}

export class ComputeServer {
  private readonly ports = new Set<ComputePort>()

  constructor(private readonly addon: Addon) {}

  add(port: ComputePort): void {
    // ids of the calls this port still waits on; a cancel or a close forgets them
    const waiting = new Set<Id>()
    this.ports.add(port)
    port.on('message', ({ data }) => this.receive(port, waiting, data))
    port.on('close', () => {
      this.ports.delete(port)
      waiting.clear()
    })
    port.start()
  }

  /** The addon's `emit`: progress for whichever page's job it names. */
  emit = (event: unknown): void => {
    for (const port of this.ports) port.postMessage(event)
  }

  pageLoading(): void {
    ;(this.addon.computePageLoading as () => void)()
  }

  private receive(port: ComputePort, waiting: Set<Id>, data: unknown): void {
    if (typeof data !== 'object' || data === null) return
    const call = data as {
      id?: unknown
      cancel?: unknown
      command?: unknown
      meta?: unknown
      bytes?: unknown
    }
    if (isId(call.cancel)) {
      if (waiting.delete(call.cancel)) port.postMessage({ id: call.cancel, error: 'Cancelled.' })
      return
    }
    if (!isId(call.id)) return
    const id = call.id
    waiting.add(id)
    void this.run(call.command, call.meta, call.bytes)
      .catch((error: unknown) => ({ error: message(error) }))
      .then((reply) => {
        if (!waiting.delete(id)) return
        try {
          port.postMessage({ id, ...reply })
        } catch (error) {
          // an answer that cannot be sent must still end the page's wait
          port.postMessage({ id, error: message(error) })
        }
      })
  }

  private async run(command: unknown, meta: unknown, rawBytes: unknown) {
    if (command === 'native_memory') return { value: freeMemory() }
    const run = typeof command === 'string' ? this.addon[command] : undefined
    // the debug addon's panic probe is for its own test, never a page's
    if (
      !COMMAND.test(String(command)) ||
      command === 'native_test_panic' ||
      typeof run !== 'function'
    )
      throw new Error(`Unknown native command: ${String(command)}`)
    const bytes = bytesOf(rawBytes)
    if (bytes === null) throw new Error('The call’s bytes are not bytes.')
    const answer: unknown =
      command === 'native_echo'
        ? await run(bytes ?? new Uint8Array())
        : // one window, so one page's sheets engines: a page never names another's
          await run(command === 'native_sheets_call' ? { page: 'main' } : (meta ?? null), bytes)
    return ArrayBuffer.isView(answer) ? { bytes: exactBuffer(answer) } : { value: answer ?? null }
  }
}

function isId(value: unknown): value is Id {
  return typeof value === 'number' || typeof value === 'string'
}

/** What the main process passes as the process's last argument. */
export interface ComputeStart {
  addon: string
  folders: Record<string, unknown>
}

if (process.parentPort) {
  const start = JSON.parse(process.argv.at(-1)!) as ComputeStart
  const module = { exports: {} as Addon }
  // dlopen, as require() takes only a `.node` name
  process.dlopen(module, start.addon)
  const server = new ComputeServer(module.exports)
  ;(module.exports.startCompute as (folders: unknown, emit: (event: unknown) => void) => void)(
    start.folders,
    server.emit,
  )
  process.parentPort.on('message', ({ data, ports }) => {
    const type = (data as { type?: unknown } | null)?.type
    if (type === 'port' && ports[0]) server.add(ports[0])
    else if (type === 'page-loading') server.pageLoading()
  })
}
