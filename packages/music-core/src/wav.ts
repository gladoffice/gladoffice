// SPDX-License-Identifier: Apache-2.0
/**
 * WAV export (docs/spec/music.md): RIFF/WAVE PCM, 16- or 24-bit, little-endian. `info`
 * adds a `LIST/INFO` chunk after the data (four-letter ids such as `ISFT`, `ICMT`; ASCII
 * values), as the sound effects use to say what they are (docs/spec/sound-effects.md).
 */

/** a LIST/INFO chunk: `LIST`, its size, `INFO`, then each id, size and NUL-ended text, even */
function infoChunk(info: Record<string, string>): Uint8Array {
  const parts = Object.entries(info).map(([id, value]) => {
    const size = value.length + 1
    const chunk = new Uint8Array(8 + size + (size % 2))
    const view = new DataView(chunk.buffer)
    for (let i = 0; i < 4; i++) chunk[i] = id.charCodeAt(i)
    view.setUint32(4, size, true)
    for (let i = 0; i < value.length; i++) chunk[8 + i] = value.charCodeAt(i) & 0x7f
    return chunk
  })
  const body = parts.reduce((n, p) => n + p.length, 4)
  const out = new Uint8Array(8 + body)
  const view = new DataView(out.buffer)
  out.set([76, 73, 83, 84], 0) // LIST
  view.setUint32(4, body, true)
  out.set([73, 78, 70, 79], 8) // INFO
  let at = 12
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}

export function encodeWav(
  channels: Float32Array[],
  sampleRate: number,
  bits: 16 | 24 = 16,
  info?: Record<string, string>,
): Uint8Array {
  const count = channels.length
  const frames = channels[0]?.length ?? 0
  const bytes = bits / 8
  const dataSize = frames * count * bytes
  // the data chunk is padded to an even length before the next chunk
  const list = info ? infoChunk(info) : null
  const pad = list ? dataSize % 2 : 0
  const out = new Uint8Array(44 + dataSize + pad + (list?.length ?? 0))
  const view = new DataView(out.buffer)
  const text = (at: number, value: string) => {
    for (let i = 0; i < value.length; i++) out[at + i] = value.charCodeAt(i)
  }
  text(0, 'RIFF')
  view.setUint32(4, out.length - 8, true)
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
  if (list) out.set(list, 44 + dataSize + pad)
  return out
}

/** the `LIST/INFO` entries of a WAV file (empty when it has none or is not a WAV) */
export function wavInfo(bytes: Uint8Array): Record<string, string> {
  const out: Record<string, string> = {}
  const tag = (at: number) => String.fromCharCode(...bytes.subarray(at, at + 4))
  if (bytes.length < 12 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE') return out
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  for (let at = 12; at + 8 <= bytes.length;) {
    const size = view.getUint32(at + 4, true)
    if (tag(at) === 'LIST' && at + 12 <= bytes.length && tag(at + 8) === 'INFO') {
      const end = Math.min(bytes.length, at + 8 + size)
      for (let p = at + 12; p + 8 <= end;) {
        const n = view.getUint32(p + 4, true)
        const raw = bytes.subarray(p + 8, Math.min(end, p + 8 + n))
        const nul = raw.indexOf(0)
        out[tag(p)] = String.fromCharCode(...(nul < 0 ? raw : raw.subarray(0, nul)))
        p += 8 + n + (n % 2)
      }
    }
    at += 8 + size + (size % 2)
  }
  return out
}
