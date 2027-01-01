// SPDX-License-Identifier: Apache-2.0
// AVIF out through native code when there is some: the desktop app's multithreaded encoder
// (called on the page, where the app's IPC is; the WASM path stays in the format workers), or
// the npm CLI's addon, else the WASM encoder (docs/spec/native-compute.md, Image encoding and
// The command line).
import { invokeNative, nativeCaps, withNativeFallback } from '@gladoffice/platform/native-compute'
import type { Pixels } from '../pixels'

// the native encoder's own limits (MAX_SIDE and MAX_PIXELS in native/image_encode.rs): past
// them it refuses, so such a picture goes to WASM without a round trip and its warning
const MAX_SIDE = 16_384
const MAX_PIXELS = 64 << 20

// rav1e has no palette or block copy, so a screenshot or graphic comes out about 1.6 times the
// web encoder's size. Over MAX_GRAPHIC pixels (1920 × 1080 is under it) it stays native all the
// same, as one WASM thread would keep the user waiting (native-compute.md, Graphics go to the web encoder)
const SMOOTH_SHARE = 0.7
const MAX_GRAPHIC = 2 << 20

/** Most pixels are like their left neighbour: a graphic, a screenshot or a photo on a plain ground. */
function isGraphic({ width, height, data }: Pixels): boolean {
  const rows = Math.ceil(height / 256)
  let smooth = 0
  let compared = 0
  for (let y = 0; y < height; y += rows) {
    const end = (y + 1) * width * 4
    for (let i = y * width * 4 + 4; i < end; i += 4) {
      compared++
      if (
        (data[i + 3] === 0 && data[i - 1] === 0) ||
        (Math.abs(data[i]! - data[i - 4]!) <= 1 &&
          Math.abs(data[i + 1]! - data[i - 3]!) <= 1 &&
          Math.abs(data[i + 2]! - data[i - 2]!) <= 1)
      )
        smooth++
    }
  }
  return smooth > compared * SMOOTH_SHARE
}

/** AVIF bytes of `p` at `quality` (the WASM encoder's 0–100 scale); `wasm` encodes it there */
export async function encodeAvif(
  p: Pixels,
  quality: number,
  wasm: () => Promise<Uint8Array>,
): Promise<Uint8Array> {
  const { width, height, data } = p
  if (width > MAX_SIDE || height > MAX_SIDE || width * height > MAX_PIXELS) return wasm()
  if (!(await nativeCaps())?.imageEncode?.includes('avif')) return wasm()
  if (width * height <= MAX_GRAPHIC && isGraphic(p)) return wasm()
  const rgba = new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
  return withNativeFallback(
    () => invokeNative('native_image_encode', rgba, { width, height, format: 'avif', quality }),
    wasm,
    'AVIF encoding',
  )
}
