// SPDX-License-Identifier: Apache-2.0
/**
 * Scores the analysed recipes against their reference recordings (score.ts) and, with an
 * output folder, writes each render beside its reference as WAV for listening.
 *
 *   bun scripts/sfx-models/compare.ts <refs folder> [out folder]
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { SFX_FILE_RATE, renderSfx, type SfxId } from '../../src/sfx'
import { encodeWav } from '../../src/wav'
import { distance } from './score'

const IDS: SfxId[] = ['applause', 'camera', 'cash-register', 'hammer', 'page-turn']

/** a 16-bit mono WAV's samples */
function read(path: string): Float64Array {
  const b = readFileSync(path)
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
  let at = 12
  while (String.fromCharCode(...b.subarray(at, at + 4)) !== 'data')
    at += 8 + v.getUint32(at + 4, true)
  return Float64Array.from(
    { length: v.getUint32(at + 4, true) / 2 },
    (_, i) => v.getInt16(at + 8 + 2 * i, true) / 32767,
  )
}

const [refs, out] = process.argv.slice(2)
if (!refs) throw new Error('usage: bun scripts/sfx-models/compare.ts <refs> [out]')
for (const id of IDS) {
  const reference = read(join(refs, `${id}.wav`))
  const ours = renderSfx(id, SFX_FILE_RATE)
  const d = distance(ours, reference, SFX_FILE_RATE)
  console.log(
    `${id}: envelope ${d.envelope.toFixed(2)} dB, mfcc ${d.mfcc.toFixed(2)}, texture ${d.texture.toFixed(2)} dB`,
  )
  if (out) writeFileSync(join(out, `${id}-ours.wav`), encodeWav([ours], SFX_FILE_RATE))
}
