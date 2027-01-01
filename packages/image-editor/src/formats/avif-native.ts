// SPDX-License-Identifier: Apache-2.0
// AVIF out through native code when there is some: the desktop app's multithreaded encoder
// (called on the page, where the app's IPC is; the WASM path stays in the format workers), or
// the npm CLI's addon, else the WASM encoder (docs/spec/native-compute.md, Image encoding and
// The command line).
import { invokeNative, nativeCaps, withNativeFallback } from '@gladoffice/platform/native-compute'
import type { Pixels } from '../pixels'
import { isGraphic } from './graphic'

// the native encoder's own limits (MAX_SIDE and MAX_PIXELS in native/image_encode.rs): past
// them it refuses, so such a picture goes to WASM without a round trip and its warning
const MAX_SIDE = 16_384
const MAX_PIXELS = 64 << 20

// rav1e has no palette or block copy, so a screenshot or graphic comes out about 1.6 times the
// web encoder's size. Over MAX_GRAPHIC pixels (1920 × 1080 is under it) it stays native all the
// same, as one WASM thread would keep the user waiting (native-compute.md, Graphics go to the web encoder)
const MAX_GRAPHIC = 2 << 20

/** AVIF bytes of `p` at `quality` (the WASM encoder's 0–100 scale); `wasm` encodes it there */
export async function encodeAvif(
  p: Pixels,
  quality: number,
  wasm: () => Promise<Uint8Array>,
): Promise<Uint8Array> {
  const { width, height, data } = p
  if (width > MAX_SIDE || height > MAX_SIDE || width * height > MAX_PIXELS) return wasm()
  if (!(await nativeCaps())?.imageEncode?.includes('avif')) return wasm()
  const rgba = new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
  const native = () =>
    withNativeFallback(
      () => invokeNative('native_image_encode', rgba, { width, height, format: 'avif', quality }),
      wasm,
      'AVIF encoding',
    )
  // a missing or failing WASM encoder: a larger file is better than none
  return width * height <= MAX_GRAPHIC && isGraphic(p) ? wasm().catch(native) : native()
}
