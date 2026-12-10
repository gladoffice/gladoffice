// SPDX-License-Identifier: Apache-2.0
// Native compute in the desktop app (docs/spec/native-compute.md): native code where it is
// faster, the WASM path on any native failure. A browser and the mobile app never get here.
import { readLocalPref } from './local-pref'
import { internals, invoke, isTauri, isTauriFrame, isTauriMobile } from './tauri'

/** What `native_caps` answers (apps/desktop/native/core/src/native/mod.rs). */
export interface NativeCaps {
  version: 1
  /** `unorm8`: runs take and give 8-bit pixels (native-compute.md, ONNX Runtime, Commands) */
  onnx: { providers: string[]; unorm8?: boolean } | null
  sheets: boolean
  libreoffice: { path: string; version: string } | null
  /** Absent from an app older than native OCR. */
  ocr?: { version: string; library: 'bundled' | 'system'; langs: string[] } | null
  /** formats the app encodes natively ("avif"); absent in an app before it */
  imageEncode?: string[]
  /** The PDFium build that draws PDF pages; absent in an app older than it. */
  pdfRender?: { pdfium: string } | null
  /** Trace image's curve tracer (native-compute.md, Trace image) */
  trace?: boolean
  /** the MP3 encoder (native-compute.md, MP3 encoding) */
  mp3?: boolean
}

/** Set to "1", every feature runs its WASM path (native-compute.md, Opt-out). */
export const NATIVE_OFF_KEY = 'gladoffice.native.off'

const META_HEADER = 'x-native-meta'

let probe: Promise<NativeCaps | null> | undefined

async function askApp(): Promise<NativeCaps | null> {
  if (readLocalPref(NATIVE_OFF_KEY) === '1') return null
  if (!(isTauri() || isTauriFrame()) || isTauriMobile()) return null
  try {
    const caps = await invoke<NativeCaps | null>('native_caps')
    // a later, incompatible shape counts as none
    return caps?.version === 1 ? caps : null
  } catch {
    return null // an app too old to have the command
  }
}

/** What the desktop app offers natively; null anywhere else, when off, or on failure. */
export function nativeCaps(): Promise<NativeCaps | null> {
  return (probe ??= askApp())
}

/** A native command with a raw body; the metadata travels as JSON in a header. */
export async function invokeNative(
  command: string,
  bytes: Uint8Array,
  meta?: unknown,
): Promise<Uint8Array> {
  const headers =
    meta === undefined ? undefined : { [META_HEADER]: encodeURIComponent(JSON.stringify(meta)) }
  // every native command answers bytes; an editor frame's ArrayBuffer comes from the top
  // window's realm, so no `instanceof` here
  return new Uint8Array(await invoke<ArrayBuffer>(command, bytes, headers))
}

/** Listens to an event a native command emits while it runs (a page's progress). */
export async function onNativeEvent(
  event: string,
  listener: (payload: unknown) => void,
): Promise<void> {
  const handler = internals()!.transformCallback((e) =>
    listener((e as { payload: unknown }).payload),
  )
  await invoke('plugin:event|listen', { event, target: { kind: 'Any' }, handler })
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
