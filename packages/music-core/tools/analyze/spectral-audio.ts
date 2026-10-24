// SPDX-License-Identifier: Apache-2.0
/** Direct reading of our mono PCM corpus WAVs, avoiding an ffmpeg process per trial. */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { CORPUS, SR, type CorpusNote } from './audio'

export function spectralAudio(instrument: string, note: CorpusNote): Float64Array {
  const bytes = readFileSync(join(CORPUS, instrument, note.file))
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let bits = 0
  for (let at = 12; at + 8 <= bytes.length;) {
    const chunk = bytes.toString('ascii', at, at + 4)
    const size = view.getUint32(at + 4, true)
    at += 8
    if (chunk === 'fmt ') {
      if (
        view.getUint16(at, true) !== 1 ||
        view.getUint16(at + 2, true) !== 1 ||
        view.getUint32(at + 4, true) !== SR
      )
        throw new Error('spectral analysis requires a mono 44.1 kHz PCM corpus WAV')
      bits = view.getUint16(at + 14, true)
    } else if (chunk === 'data') {
      if (bits !== 16 && bits !== 24)
        throw new Error('spectral analysis requires 16- or 24-bit PCM')
      const stride = bits / 8
      return Float64Array.from({ length: Math.floor(size / stride) }, (_, i) => {
        const sample = at + i * stride
        if (bits === 16) return view.getInt16(sample, true) / 32768
        const value = bytes[sample]! | (bytes[sample + 1]! << 8) | (bytes[sample + 2]! << 16)
        return ((value << 8) >> 8) / 8388608
      })
    }
    at += size + (size & 1)
  }
  throw new Error(`no PCM data in ${note.file}`)
}
