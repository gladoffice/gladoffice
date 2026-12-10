// SPDX-License-Identifier: Apache-2.0
// Temporary shim, DELETE AT THE MERGE with feat/native-bridge (b0c58bc807): the names and
// behaviour of `@gladoffice/platform/native-compute` (docs/spec/native-compute.md); then
// `index.ts` imports the platform's and this package depends on @gladoffice/platform.

interface NativeCaps {
  version: number
  onnx: { providers: string[] } | null
  sheets: boolean
  libreoffice: { path: string; version: string } | null
}

interface TauriInternals {
  invoke<T>(
    command: string,
    args?: unknown,
    options?: { headers?: Record<string, string> },
  ): Promise<T>
}
type TauriWindow = { __TAURI_INTERNALS__?: TauriInternals; __GLADOFFICE_MOBILE__?: unknown }

function app(): TauriWindow | undefined {
  const own = globalThis as TauriWindow
  if (own.__TAURI_INTERNALS__) return own
  try {
    const top = (globalThis as { top?: TauriWindow | null }).top
    return top?.__TAURI_INTERNALS__ ? top : undefined
  } catch {
    return undefined // a frame of another origin
  }
}

let caps: Promise<NativeCaps | null> | undefined

export function nativeCaps(): Promise<NativeCaps | null> {
  return (caps ??= (async () => {
    const tauri = app()
    if (!tauri || tauri.__GLADOFFICE_MOBILE__) return null
    try {
      if (globalThis.localStorage?.getItem('gladoffice.native.off') === '1') return null
    } catch {
      // storage blocked: native stays on
    }
    try {
      const answer = await tauri.__TAURI_INTERNALS__!.invoke<NativeCaps>('native_caps')
      return answer?.version === 1 ? answer : null
    } catch {
      return null // an app without the command
    }
  })())
}

export async function invokeNative(
  cmd: string,
  bytes: Uint8Array,
  meta?: unknown,
): Promise<Uint8Array> {
  const tauri = app()
  if (!tauri) throw new Error('No desktop app.')
  const options =
    meta === undefined
      ? undefined
      : { headers: { 'x-native-meta': encodeURIComponent(JSON.stringify(meta)) } }
  const answer = await tauri.__TAURI_INTERNALS__!.invoke<ArrayBuffer>(cmd, bytes, options)
  return new Uint8Array(answer)
}

const warned = new Set<string>()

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
      console.warn(`Native ${label} failed; using the WebAssembly path.`, error)
    }
    return wasm()
  }
}
