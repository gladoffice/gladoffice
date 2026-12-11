// SPDX-License-Identifier: Apache-2.0
// Native compute in the desktop app (docs/spec/native-compute.md), over a fake Electron
// preload whose compute port answers each call.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type Serve = (command: string, meta: unknown, bytes?: Uint8Array) => Promise<unknown>

const CAPS = { version: 1, onnx: { providers: ['cpu'] }, sheets: false, libreoffice: null }

let serve: ReturnType<typeof vi.fn<Serve>>
const store = new Map<string, string>()
const ports: MessagePort[] = []

function inApp(answer: Serve = async () => CAPS) {
  serve = vi.fn<Serve>(answer)
  const windowEvents = new EventTarget()
  vi.stubGlobal('addEventListener', windowEvents.addEventListener.bind(windowEvents))
  vi.stubGlobal('removeEventListener', windowEvents.removeEventListener.bind(windowEvents))
  ;(globalThis as Record<string, unknown>).gladofficeDesktop = {
    invoke: async () => null,
    on: () => () => undefined,
    // the preload posts the port to the window holding the app
    async computePort(request: string) {
      const { port1, port2 } = new MessageChannel()
      ports.push(port1)
      port1.onmessage = ({ data }: MessageEvent) => {
        const { id, command, meta, bytes } = data as {
          id: number
          command: string
          meta: unknown
          bytes?: Uint8Array
        }
        serve(command, meta, bytes).then(
          (value) =>
            port1.postMessage(value instanceof ArrayBuffer ? { id, bytes: value } : { id, value }),
          (error: unknown) => port1.postMessage({ id, error }),
        )
      }
      windowEvents.dispatchEvent(
        new MessageEvent('message', { data: { gladofficeComputePort: request }, ports: [port2] }),
      )
    },
  }
}

// a fresh module per test: the probe is cached once per page
const load = () => import('../src/native-compute')

beforeEach(() => {
  vi.resetModules()
  store.clear()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
  })
})

afterEach(() => {
  delete (globalThis as Record<string, unknown>).gladofficeDesktop
  delete (globalThis as Record<string, unknown>).__TAURI_INTERNALS__
  for (const port of ports.splice(0)) port.close()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function frame(meta: unknown, payload: number[]): Uint8Array {
  const json = new TextEncoder().encode(JSON.stringify(meta))
  const out = new Uint8Array(4 + json.length + payload.length)
  new DataView(out.buffer).setUint32(0, json.length, true)
  out.set(json, 4)
  out.set(payload, 4 + json.length)
  return out
}

describe('native compute bridge (docs/spec/native-compute.md)', () => {
  it('nativeCaps is null in a browser', async () => {
    const { nativeCaps } = await load()
    expect(await nativeCaps()).toBeNull()
  })

  it('nativeCaps asks the app once per page', async () => {
    inApp()
    const { nativeCaps } = await load()
    expect(await nativeCaps()).toEqual(CAPS)
    expect(await nativeCaps()).toEqual(CAPS)
    expect(serve).toHaveBeenCalledTimes(1)
    expect(serve.mock.calls[0]![0]).toBe('native_caps')
  })

  it('nativeCaps is null when the probe fails or answers an unknown version', async () => {
    inApp(async () => {
      throw new Error('Command native_caps not found')
    })
    expect(await (await load()).nativeCaps()).toBeNull()
    vi.resetModules()
    inApp(async () => ({ ...CAPS, version: 2 }))
    expect(await (await load()).nativeCaps()).toBeNull()
    vi.resetModules()
    inApp(async () => null)
    expect(await (await load()).nativeCaps()).toBeNull()
  })

  it('nativeCaps is null in the mobile app', async () => {
    const invoke = vi.fn(async () => CAPS)
    ;(globalThis as Record<string, unknown>).__TAURI_INTERNALS__ = { invoke }
    ;(globalThis as Record<string, unknown>).__GLADOFFICE_MOBILE__ = 'android'
    try {
      expect(await (await load()).nativeCaps()).toBeNull()
      expect(invoke).not.toHaveBeenCalled()
    } finally {
      delete (globalThis as Record<string, unknown>).__GLADOFFICE_MOBILE__
    }
  })

  it('the opt-out key makes nativeCaps null without asking the app', async () => {
    inApp()
    store.set('gladoffice.native.off', '1')
    const { nativeCaps, NATIVE_OFF_KEY } = await load()
    expect(NATIVE_OFF_KEY).toBe('gladoffice.native.off')
    expect(await nativeCaps()).toBeNull()
    expect(serve).not.toHaveBeenCalled()
  })

  it('invokeNative sends the bytes and the metadata on the compute port', async () => {
    inApp(async () => new Uint8Array([9, 8, 7]).buffer)
    const { invokeNative } = await load()
    const bytes = new Uint8Array([1, 2, 3])
    const meta = { shape: [1, 3], name: 'ü %' }
    expect(await invokeNative('native_echo', bytes, meta)).toEqual(new Uint8Array([9, 8, 7]))
    const [command, sentMeta, body] = serve.mock.calls[0]!
    expect(command).toBe('native_echo')
    expect(body).toEqual(bytes)
    expect(sentMeta).toEqual(meta)
  })

  it('invokeNative sends null metadata without any, and is refused outside the desktop app', async () => {
    inApp(async () => new ArrayBuffer(0))
    await (await load()).invokeNative('native_echo', new Uint8Array(1))
    expect(serve.mock.calls[0]![1]).toBeNull()
    delete (globalThis as Record<string, unknown>).gladofficeDesktop
    await expect((await load()).invokeNative('native_echo', new Uint8Array(1))).rejects.toThrow()
  })

  it('decodeFrame reads the metadata and a view of the payload', async () => {
    const { decodeFrame } = await load()
    const bytes = frame({ shape: [2], name: 'ü' }, [5, 6, 7])
    const { meta, bytes: payload } = decodeFrame(bytes)
    expect(meta).toEqual({ shape: [2], name: 'ü' })
    expect(payload).toEqual(new Uint8Array([5, 6, 7]))
    expect(payload.buffer).toBe(bytes.buffer)
    expect(decodeFrame(frame(null, [])).bytes.byteLength).toBe(0)
  })

  it('decodeFrame reads a frame that starts inside a larger buffer', async () => {
    const { decodeFrame } = await load()
    const inner = frame({ a: 1 }, [4])
    const outer = new Uint8Array(inner.length + 3)
    outer.set(inner, 3)
    expect(decodeFrame(outer.subarray(3))).toEqual({ meta: { a: 1 }, bytes: new Uint8Array([4]) })
  })

  it('decodeFrame refuses a broken frame', async () => {
    const { decodeFrame } = await load()
    expect(() => decodeFrame(new Uint8Array([1, 0, 0]))).toThrow()
    expect(() => decodeFrame(new Uint8Array([9, 0, 0, 0, 123]))).toThrow()
    expect(() => decodeFrame(new Uint8Array([1, 0, 0, 0, 123]))).toThrow()
    expect(() => decodeFrame(new Uint8Array([3, 0, 0, 0, 0x22, 0xff, 0x22]))).toThrow()
  })

  it('withNativeFallback runs native, and the WASM path on any failure, warning once per label', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const { withNativeFallback } = await load()
    const wasm = vi.fn(async () => 'wasm')
    expect(await withNativeFallback(async () => 'native', wasm, 'onnx')).toBe('native')
    expect(wasm).not.toHaveBeenCalled()
    const failing = async () => {
      throw new Error('no provider')
    }
    expect(await withNativeFallback(failing, wasm, 'onnx')).toBe('wasm')
    expect(await withNativeFallback(failing, wasm, 'onnx')).toBe('wasm')
    const throwing = () => {
      throw new Error('sync')
    }
    expect(await withNativeFallback(throwing, wasm, 'sheets')).toBe('wasm')
    expect(warn).toHaveBeenCalledTimes(2)
    expect(String(warn.mock.calls[0]![0])).toContain('onnx')
    expect(String(warn.mock.calls[1]![0])).toContain('sheets')
  })

  it('withNativeFallback passes the WASM path’s own failure on', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const { withNativeFallback } = await load()
    const error = new Error('wasm failed')
    await expect(
      withNativeFallback(
        async () => {
          throw new Error('native failed')
        },
        async () => {
          throw error
        },
        'x',
      ),
    ).rejects.toBe(error)
  })
})
