// SPDX-License-Identifier: Apache-2.0
/** WAV export (docs/spec/music.md): RIFF/WAVE PCM, 16- or 24-bit, little-endian. */

export function encodeWav(
  channels: Float32Array[],
  sampleRate: number,
  bits: 16 | 24 = 16,
): Uint8Array {
  const count = channels.length
  const frames = channels[0]?.length ?? 0
  const bytes = bits / 8
  const dataSize = frames * count * bytes
  const out = new Uint8Array(44 + dataSize)
  const view = new DataView(out.buffer)
  const text = (at: number, value: string) => {
    for (let i = 0; i < value.length; i++) out[at + i] = value.charCodeAt(i)
  }
  text(0, 'RIFF')
  view.setUint32(4, 36 + dataSize, true)
  text(8, 'WAVE')
  text(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, count, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * count * bytes, true)
  view.setUint16(32, count * bytes, true)
  view.setUint16(34, bits, true)
  text(36, 'data')
  view.setUint32(40, dataSize, true)
  const max = bits === 16 ? 32767 : 8388607
  let at = 44
  for (let i = 0; i < frames; i++)
    for (let c = 0; c < count; c++) {
      const x = Math.max(-1, Math.min(1, channels[c]![i]!))
      const value = Math.round(x * max)
      if (bits === 16) view.setInt16(at, value, true)
      else {
        out[at] = value & 0xff
        out[at + 1] = (value >> 8) & 0xff
        out[at + 2] = (value >> 16) & 0xff
      }
      at += bytes
    }
  return out
}
