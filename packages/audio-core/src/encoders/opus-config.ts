// SPDX-License-Identifier: Apache-2.0
/**
 * The Opus encoder's settings, apart from the encoder so that an editor can ask whether it
 * offers Ogg Opus without downloading the encoder (docs/spec/quality.md, Budgets).
 */
/** the bitrate when none is chosen, bit/s */
const OPUS_BITRATE = 160000
const BASE = { codec: 'opus', sampleRate: 48000, numberOfChannels: 2 } as const

/**
 * the encoder settings this browser takes: the `ogg` bitstream format (its OpusHead gives the
 * exact pre-skip) where it has it, else the plain `opus` one (Chromium refuses `ogg`)
 */
export async function opusEncoderConfig(
  bitrate = OPUS_BITRATE,
): Promise<AudioEncoderConfig | undefined> {
  if (typeof AudioEncoder === 'undefined' || typeof AudioData === 'undefined') return undefined
  for (const format of ['ogg', 'opus'] as const) {
    const config = { ...BASE, bitrate, opus: { format, frameDuration: 20000 } }
    try {
      if ((await AudioEncoder.isConfigSupported(config)).supported) return config
    } catch {
      // this format is refused: try the next
    }
  }
  return undefined
}

/** whether this browser encodes Ogg Opus: the one check Save As and the encoder share */
export async function supportsOpus(): Promise<boolean> {
  return (await opusEncoderConfig()) !== undefined
}
