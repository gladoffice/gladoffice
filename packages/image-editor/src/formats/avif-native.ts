// SPDX-License-Identifier: Apache-2.0
// AVIF out in the desktop app: the app's multithreaded encoder when it offers one, else the
// WASM encoder (docs/spec/native-compute.md, Image encoding). Called on the page, where the
// app's IPC is; the WASM path stays in the format workers.
import { invokeNative, nativeCaps, withNativeFallback } from '@gladoffice/platform/native-compute'
import type { Pixels } from '../pixels'

/** AVIF bytes of `p` at `quality` (the WASM encoder's 0–100 scale); `wasm` encodes it there */
export async function encodeAvif(
  p: Pixels,
  quality: number,
  wasm: () => Promise<Uint8Array>,
): Promise<Uint8Array> {
  if (!(await nativeCaps())?.imageEncode?.includes('avif')) return wasm()
  const { width, height, data } = p
  const rgba = new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
  return withNativeFallback(
    () => invokeNative('native_image_encode', rgba, { width, height, format: 'avif', quality }),
    wasm,
    'AVIF encoding',
  )
}
