// SPDX-License-Identifier: Apache-2.0
/**
 * Whether one export can write AAC (docs/spec/video.md, 4 › The bundled AAC encoder): the
 * browser's encoder when it takes the export's configuration, else the bundled one, whose code
 * (`aac-fallback.ts`, the `.wasm`) is loaded only then. Imports nothing, so a caller that
 * never needs the bundled encoder never fetches it.
 */

/**
 * The bitrate of every AAC the app writes, bit/s: the M4A export asks it outright, and the
 * video export and the Video viewer's conversion use Mediabunny's high quality, which is this
 * bitrate for AAC (`tests/aac-choice.test.ts`). The bundled encoder is probed at it.
 */
export const AAC_BITRATE = 192_000

/** whether the browser's own encoder writes AAC-LC at this rate, channel count and bitrate */
export async function nativeAac(
  sampleRate: number,
  numberOfChannels: number,
  bitrate = AAC_BITRATE,
): Promise<boolean> {
  if (typeof AudioEncoder === 'undefined') return false
  try {
    const support = await AudioEncoder.isConfigSupported({
      codec: 'mp4a.40.2',
      sampleRate,
      numberOfChannels,
      bitrate,
    })
    return support.supported === true
  } catch {
    return false
  }
}

/**
 * `native`: whether the browser's encoder takes the export's configuration; `load`: imports
 * `aac-fallback.ts` (the caller's `import()`, so its bundle keeps the module lazy). A probe
 * that throws counts as a no; a load that fails (offline before the code was ever fetched)
 * answers no, so the caller falls back as when the browser has no AAC encoder.
 */
export async function aacWritable(
  native: () => Promise<boolean>,
  load: () => Promise<{ registerAacFallback(options: { bitrate: number }): Promise<boolean> }>,
): Promise<boolean> {
  if (await native().catch(() => false)) return true
  try {
    return await (await load()).registerAacFallback({ bitrate: AAC_BITRATE })
  } catch {
    return false
  }
}
