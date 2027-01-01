// SPDX-License-Identifier: Apache-2.0
// Native compute in the desktop app and the npm CLI (docs/spec/native-compute.md): native code
// where it is faster, the WASM path on any native failure. A browser and the mobile app never
// get here.
import { readLocalPref } from './local-pref'
import { electron, type ElectronDesktop } from './desktop'
import { appIpc } from './desktop-window'

/** What `native_caps` answers (apps/desktop/native/core/src/native/mod.rs). */
export interface NativeCaps {
  version: 1
  /**
   * `unorm8`: runs take and give 8-bit pixels; `keep`: a session keeps outputs for later runs
   * (native-compute.md, ONNX Runtime, Commands)
   */
  onnx: { providers: string[]; unorm8?: boolean; keep?: boolean } | null
  sheets: boolean
  libreoffice: { path: string; version: string } | null
  /** Absent from an app older than native OCR. */
  ocr?: { version: string; library: 'bundled' | 'system'; langs: string[] } | null
  /** formats the app encodes natively ("avif"); absent in an app before it */
  imageEncode?: string[]
  /** Trace image's curve tracer (native-compute.md, Trace image) */
  trace?: boolean
  /** the MP3 encoder (native-compute.md, MP3 encoding) */
  mp3?: boolean
}

/** Set to "1", every feature runs its WASM path (native-compute.md, Opt-out). */
export const NATIVE_OFF_KEY = 'gladoffice.native.off'

let probe: Promise<NativeCaps | null> | undefined

/** Native compute outside the desktop app: the npm CLI's addon (native-compute.md, The command line). */
export interface NativeHost {
  caps(): Promise<NativeCaps | null>
  invoke(command: string, bytes: Uint8Array, meta: unknown): Promise<Uint8Array>
}

let host: NativeHost | null = null

/** Answers `nativeCaps` and `invokeNative` from `next` instead of the desktop app. */
export function setNativeHost(next: NativeHost | null): void {
  host = next
  probe = undefined
}

// Electron: the compute port (docs/spec/desktop-electron.md, The compute process)
type PortMessage =
  | { id: number; bytes?: ArrayBuffer; value?: unknown; error?: unknown }
  | { event: string; payload: unknown }
let port: Promise<MessagePort> | undefined
let lastCall = 0
const calls = new Map<number, { resolve(value: unknown): void; reject(error: unknown): void }>()
const progress = new Map<string, Set<(payload: unknown) => void>>()

function computePort(app: ElectronDesktop): Promise<MessagePort> {
  const opening = (port ??= new Promise<MessagePort>((resolve, reject) => {
    // the preload posts it to the window holding the app (the top one for an editor frame)
    const target = appIpc()!.window as unknown as Window
    const request = crypto.randomUUID()
    const take = (event: MessageEvent) => {
      const data = event.data as { gladofficeComputePort?: unknown } | null
      if (data?.gladofficeComputePort !== request || !event.ports[0]) return
      target.removeEventListener('message', take)
      const opened = event.ports[0]
      opened.onmessage = ({ data }: MessageEvent<PortMessage>) => {
        if ('event' in data)
          return progress.get(data.event)?.forEach((heard) => heard(data.payload))
        const call = calls.get(data.id)
        calls.delete(data.id)
        if ('error' in data) call?.reject(data.error)
        else call?.resolve('bytes' in data ? data.bytes : data.value)
      }
      // the compute process ended: its calls fail to the WASM path, the next call asks anew
      opened.addEventListener('close', () => {
        if (port === opening) port = undefined
        for (const call of calls.values()) call.reject('The compute process ended.')
        calls.clear()
      })
      resolve(opened)
    }
    target.addEventListener('message', take)
    app.computePort(request).catch((error: unknown) => {
      target.removeEventListener('message', take)
      if (port === opening) port = undefined
      reject(error)
    })
  }))
  return opening
}

/** The one way a native call reaches the compute process, so a later path for large bytes
 * changes only this. No buffer is transferred: Electron 45 then delivers the message as null. */
async function onPort(
  app: ElectronDesktop,
  command: string,
  meta: unknown,
  bytes?: Uint8Array,
): Promise<unknown> {
  const opened = await computePort(app)
  const id = ++lastCall
  return new Promise((resolve, reject) => {
    calls.set(id, { resolve, reject })
    opened.postMessage({ id, command, meta, bytes })
  })
}

async function askApp(): Promise<NativeCaps | null> {
  if (readLocalPref(NATIVE_OFF_KEY) === '1') return null
  const app = electron()
  if (!app) return null
  try {
    const caps = (await onPort(app, 'native_caps', null)) as NativeCaps | null
    // a later, incompatible shape counts as none
    return caps?.version === 1 ? caps : null
  } catch {
    return null // an app too old to have the command
  }
}

/** What the host (the CLI's addon) or the desktop app offers natively; null anywhere else, when off, or on failure. */
export function nativeCaps(): Promise<NativeCaps | null> {
  return (probe ??= host ? host.caps().catch(() => null) : askApp())
}

/** The desktop app's computer: memory (GB) a program can still take, now; null where nothing says. */
export async function freeMemoryGb(): Promise<number | null> {
  const app = electron()
  if (!app) return null
  try {
    return (await onPort(app, 'native_memory', null)) as number
  } catch {
    return null // an app too old to have the command
  }
}

/** A native command with its bytes and metadata: to the host when one is set, else on the compute port. */
export async function invokeNative(
  command: string,
  bytes: Uint8Array,
  meta?: unknown,
): Promise<Uint8Array> {
  if (host) return host.invoke(command, bytes, meta ?? null)
  const app = electron()
  if (!app) throw new Error('Native compute runs only in the desktop app.')
  // every native command answers bytes; an editor frame's ArrayBuffer comes from the top
  // window's realm, so no `instanceof` here
  return new Uint8Array((await onPort(app, command, meta ?? null, bytes)) as ArrayBuffer)
}

/** Listens to an event a native command emits while it runs (a page's progress). */
export async function onNativeEvent(
  event: string,
  listener: (payload: unknown) => void,
): Promise<void> {
  const app = electron()
  if (!app) throw new Error('Native compute runs only in the desktop app.')
  if (!progress.has(event)) progress.set(event, new Set())
  progress.get(event)!.add(listener)
  await computePort(app)
}

/** A frame: the JSON's length (u32, little-endian), the JSON, then the payload (a view). */
export function decodeFrame(frame: Uint8Array): { meta: unknown; bytes: Uint8Array } {
  if (frame.byteLength < 4) throw new Error('The native frame is too short.')
  const length = new DataView(frame.buffer, frame.byteOffset, 4).getUint32(0, true)
  const end = 4 + length
  if (end > frame.byteLength) throw new Error('The native frame’s metadata runs past its end.')
  // fatal, as Rust's reader: broken UTF-8 is an error, so the fallback runs
  const text = new TextDecoder('utf-8', { fatal: true }).decode(frame.subarray(4, end))
  const meta: unknown = JSON.parse(text)
  return { meta, bytes: frame.subarray(end) }
}

const isBytes = (value: unknown): value is Uint8Array => ArrayBuffer.isView(value)

/** A call as the native frame: its JSON with byte arrays as `{$bytes: [offset, length]}`. */
export function encodeCall(meta: object): Uint8Array {
  const blobs: Uint8Array[] = []
  let offset = 0
  const json = JSON.stringify(meta, (_key, value: unknown) => {
    if (!isBytes(value)) return value
    blobs.push(value)
    offset += value.byteLength
    return { $bytes: [offset - value.byteLength, value.byteLength] }
  })
  const head = new TextEncoder().encode(json)
  const out = new Uint8Array(4 + head.byteLength + offset)
  new DataView(out.buffer).setUint32(0, head.byteLength, true)
  out.set(head, 4)
  let at = 4 + head.byteLength
  for (const blob of blobs) {
    out.set(blob, at)
    at += blob.byteLength
  }
  return out
}

const warned = new Set<string>()

/** Runs `native`; on any failure warns once per label and runs `wasm` instead. */
export async function withNativeFallback<T>(
  native: () => Promise<T>,
  wasm: () => Promise<T>,
  label: string,
): Promise<T> {
  try {
    return await native()
  } catch (error) {
    if (!warned.has(label)) {
      warned.add(label)
      console.warn(`GladOffice: native ${label} failed, using the WASM path`, error)
    }
    return wasm()
  }
}
