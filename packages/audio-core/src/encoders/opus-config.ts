// SPDX-License-Identifier: Apache-2.0
/**
 * The Opus encoder's settings, apart from the encoder so that an editor can ask whether it
 * offers Ogg Opus without downloading the encoder (docs/spec/quality.md, Budgets).
 */
const BASE = { codec: 'opus', sampleRate: 48000, numberOfChannels: 2, bitrate: 160000 } as const

/**
 * the encoder settings this browser takes: the `ogg` bitstream format (its OpusHead gives the
 * exact pre-skip) where it has it, else the plain `opus` one (Chromium refuses `ogg`)
 */
export async function opusEncoderConfig(): Promise<AudioEncoderConfig | undefined> {
  if (typeof AudioEncoder === 'undefined' || typeof AudioData === 'undefined') return undefined
  for (const format of ['ogg', 'opus'] as const) {
    const config = { ...BASE, opus: { format, frameDuration: 20000 } }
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
